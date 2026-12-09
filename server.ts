import express from 'express';
import dotenv from 'dotenv';
import { z } from 'zod';
import { GoogleGenAI, type GenerateContentParameters } from '@google/genai';
import { SAMPLE_PACKAGES } from './src/data/samplePackages.ts';
import { INITIAL_RULES_DATASET } from './src/data/rulesData.ts';
import {
  ActivityEvent,
  DynamicRulesDataset,
  GazetteNotification,
  GroundingSource,
  Gs1FieldComparison,
  Gs1ParsedMetadata,
  Gs1RegisteredSpec,
  Gs1ValidationResult,
  ImageTelemetry,
  InspectionRecord,
  PenaltyScheduleItem,
  ProhibitedIngredientRule,
  RuleReference,
  ScanQualityStatus,
  ScanSourceMode,
  ScanValidationSummary,
} from './src/types/metrology.ts';
import {
  ALLOWED_CATEGORIES,
  GeminiScanExtractionSchema,
  computeDeterministicComplianceResult,
  evaluateDeclarationDeterministically,
  evaluateIngredientsDeterministically,
  getGs1Country,
  inferCategoryFromOcrText,
  isConsumableIngredientCategory,
  isSafeExternalHttpUrl,
  validateEan13,
} from './src/utils/scanEngine.ts';
import { parseLegalMetrologyText } from './src/utils/declarationValidator.ts';
import {
  evaluateImageQuality,
  inspectImageBufferTelemetry,
  type OpticalQualityInput,
} from './src/utils/imageTelemetry.ts';
import {
  ConveyorSyncPayloadSchema,
  PersistenceStore,
  UpdateInspectionSchema,
  createPersistenceStore,
} from './src/server/persistence.ts';
import {
  StoredAuthAccount,
  buildDefaultAccounts,
  createAuthMiddleware,
  signJwt,
  verifyPassword,
} from './src/server/auth.ts';
import { MailerService, NodemailerService } from './src/server/mailer.ts';
import { Gs1RegistryProvider, HttpGs1RegistryProvider } from './src/server/gs1Provider.ts';
import {
  GstVerificationProvider,
  HttpGstVerificationProvider,
  evaluateGstForInspection,
} from './src/server/gstProvider.ts';
import {
  extractLocalOcrTextFromBuffer,
  type LocalOcrExtractorFn,
} from './src/server/ocrFallback.ts';
import {
  ActuatorDispatchRequestSchema,
  HttpPlcBridgeService,
  PlcBridgeService,
} from './src/server/plcBridge.ts';

dotenv.config();

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

export type GeminiGenerateContentArgs = GenerateContentParameters;

export interface GeminiClientLike {
  models: {
    generateContent: (args: GenerateContentParameters) => Promise<{
      text?: string | null;
      candidates?: Array<{
        groundingMetadata?: {
          groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
        };
      }>;
    }>;
  };
}

export interface ServerDependencies {
  aiClient?: GeminiClientLike | null;
  geminiModel?: string;
  scanTimeoutMs?: number;
  max429Retries?: number;
  retryBaseDelayMs?: number;
  persistenceStore?: PersistenceStore;
  databaseUrl?: string;
  jwtSecret?: string | null;
  authAccounts?: StoredAuthAccount[];
  mailerService?: MailerService;
  gs1Provider?: Gs1RegistryProvider;
  gstProvider?: GstVerificationProvider;
  ocrExtractor?: LocalOcrExtractorFn;
  plcBridgeService?: PlcBridgeService;
}

function cloneDataset(dataset: DynamicRulesDataset): DynamicRulesDataset {
  return JSON.parse(JSON.stringify(dataset));
}

function buildSeededActivities(records: InspectionRecord[]): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  records.forEach((insp) => {
    events.push({
      id: `ACT-SCAN-${insp.id}`,
      type: 'SCAN',
      timestamp: insp.inspectionDate,
      inspectionId: insp.id,
      productName: insp.productName,
      brandName: insp.brandName,
      actor: insp.inspectorName,
      title: 'Commodity Label Scanned',
      description:
        insp.violationsCount > 0
          ? `${insp.violationsCount} statutory violation${insp.violationsCount === 1 ? '' : 's'} detected in ${insp.jurisdiction}`
          : `Passed all 8 LMPCR declarations in ${insp.jurisdiction}`,
      verdict: insp.verdict,
      complianceScore: insp.complianceScore,
      fineInr: insp.potentialFineInr,
    });

    if (insp.noticeDetails?.issuedDate) {
      events.push({
        id: `ACT-NOT-${insp.id}`,
        type: 'NOTICE_ISSUED',
        timestamp: insp.noticeDetails.issuedDate,
        inspectionId: insp.id,
        productName: insp.productName,
        brandName: insp.brandName,
        actor: insp.noticeDetails.officerDesignation || insp.inspectorName,
        title: `Statutory Notice ${insp.noticeDetails.noticeNumber} Dispatched`,
        description: `Compliance status updated to NOTICE ISSUED for ${insp.noticeDetails.recipientName}`,
        previousStatus: 'PENDING_REVIEW',
        newStatus: insp.enforcementStatus,
        fineInr: insp.potentialFineInr,
      });
    }
  });

  return events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

// Helper to convert base64 data url to raw base64 and mime
function parseImageData(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match && match[2].trim().length > 0) {
    return {
      mimeType: match[1],
      data: match[2],
    };
  }
  return null;
}

const DEFAULT_GEMINI_VISION_MODEL = 'gemini-3.5-flash-lite';
const ACTIVE_GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

function isGeminiRateLimitError(err: any): boolean {
  const status = err?.status || err?.statusCode || err?.code;
  const msg = String(err?.message || err || '');
  return status === 429 || /RESOURCE_EXHAUSTED|rate limit|quota/i.test(msg);
}

function isGeminiNotFoundError(err: any): boolean {
  const status = err?.status || err?.statusCode || err?.code;
  const msg = String(err?.message || err || '');
  return status === 404 || /NOT_FOUND|model.*not found/i.test(msg);
}

function isGeminiTimeoutError(err: any): boolean {
  const msg = String(err?.message || err || '');
  return /timeout|timed out|abort/i.test(msg);
}

function extractRetryAfterMs(err: any): number {
  if (typeof err?.retryAfterMs === 'number' && err.retryAfterMs > 0) {
    return err.retryAfterMs;
  }
  const headerVal = err?.headers?.['retry-after'] || err?.response?.headers?.['retry-after'];
  const parsedSec = headerVal ? Number(headerVal) : NaN;
  if (Number.isFinite(parsedSec) && parsedSec > 0) {
    return Math.round(parsedSec * 1000);
  }
  return 15000;
}

function formatGeminiFailureReason(err: any, modelName: string): string {
  const msg = String(err?.message || err || 'Unknown AI provider error');
  const status = err?.status || err?.statusCode || err?.code;
  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED|unauthorized|forbidden/i.test(msg)
  ) {
    return `Gemini API key is invalid or lacks permission for model "${modelName}". Verify GEMINI_API_KEY and GEMINI_MODEL in server environment.`;
  }
  if (isGeminiNotFoundError(err)) {
    return `Configured GEMINI_MODEL ("${modelName}") was not found or is unavailable for this API key.`;
  }
  if (isGeminiRateLimitError(err)) {
    return `Gemini API rate limit (429) exceeded for model "${modelName}".`;
  }
  if (isGeminiTimeoutError(err)) {
    return `Gemini analysis timed out before returning extracted declarations for model "${modelName}".`;
  }
  return `Gemini vision analysis failed (${modelName}): ${msg}`;
}

function resolveGeminiModel(raw?: string): { model: string; warning: string | null } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { model: DEFAULT_GEMINI_VISION_MODEL, warning: null };
  }
  const looksLikeSecret =
    /^(AQ\.|AIza|sk-|napi_|ghp_|Bearer\s)/i.test(trimmed) || trimmed.length > 64 || /\s/.test(trimmed);
  if (looksLikeSecret || !/^[a-z0-9][a-z0-9._-]{2,63}$/i.test(trimmed)) {
    return {
      model: DEFAULT_GEMINI_VISION_MODEL,
      warning:
        `Configured GEMINI_MODEL value is not a valid model ID (it appears to be an API key or malformed string). Falling back to "${DEFAULT_GEMINI_VISION_MODEL}".`,
    };
  }
  const normalizedId = trimmed.replace(/^models\//i, '');
  if (/^gemini-(?:1\.5|2\.0|2\.5)-/i.test(normalizedId)) {
    return {
      model: DEFAULT_GEMINI_VISION_MODEL,
      warning:
        `Configured GEMINI_MODEL ("${normalizedId}") is retired/unavailable for new keys. Automatically upgrading to "${DEFAULT_GEMINI_VISION_MODEL}".`,
    };
  }
  return { model: normalizedId, warning: null };
}

export const CustomRulesetOverrideSchema = z
  .object({
    version: z.string().optional(),
    rules: z.array(z.any()).optional(),
    penaltySchedule: z.array(z.any()).optional(),
    prohibitedIngredients: z.array(z.any()).optional(),
    gazetteNotifications: z.array(z.any()).optional(),
    groundingSources: z.array(z.any()).optional(),
  })
  .passthrough()
  .optional();

export function resolveEffectiveRulesDataset(
  activeDataset: DynamicRulesDataset,
  customRuleset?: unknown
): DynamicRulesDataset {
  if (!customRuleset || typeof customRuleset !== 'object') {
    return activeDataset;
  }
  const candidate = customRuleset as Partial<DynamicRulesDataset>;
  return {
    ...activeDataset,
    ...candidate,
    rules:
      Array.isArray(candidate.rules) && candidate.rules.length > 0
        ? candidate.rules
        : activeDataset.rules,
    penaltySchedule:
      Array.isArray(candidate.penaltySchedule) && candidate.penaltySchedule.length > 0
        ? candidate.penaltySchedule
        : activeDataset.penaltySchedule,
    prohibitedIngredients:
      Array.isArray(candidate.prohibitedIngredients) && candidate.prohibitedIngredients.length > 0
        ? candidate.prohibitedIngredients
        : activeDataset.prohibitedIngredients,
    gazetteNotifications:
      Array.isArray(candidate.gazetteNotifications) && candidate.gazetteNotifications.length > 0
        ? candidate.gazetteNotifications
        : activeDataset.gazetteNotifications,
    groundingSources:
      Array.isArray(candidate.groundingSources) && candidate.groundingSources.length > 0
        ? candidate.groundingSources
        : activeDataset.groundingSources,
  };
}

export function createApp(deps: ServerDependencies = {}) {
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  const { model: geminiModel, warning: geminiModelWarning } = resolveGeminiModel(
    deps.geminiModel ?? process.env.GEMINI_MODEL
  );
  const scanTimeoutMs = deps.scanTimeoutMs ?? 60000;

  // Live active regulatory dataset (updates in real time via Gazette sync or statutory amendment)
  let activeRulesDataset: DynamicRulesDataset = cloneDataset(INITIAL_RULES_DATASET);

  // Baseline seeded inspections (used when persistence store has not been seeded yet)
  const seededInspections: InspectionRecord[] = SAMPLE_PACKAGES.map((s) => ({
    ...s.mockInspection,
    rulesVersionApplied: s.mockInspection.rulesVersionApplied || activeRulesDataset.version,
    rulesSyncedAtApplied: s.mockInspection.rulesSyncedAtApplied || activeRulesDataset.lastSyncedAt,
  }));
  const seededActivities: ActivityEvent[] = buildSeededActivities(seededInspections);

  let inspections: InspectionRecord[] = [...seededInspections];
  let activities: ActivityEvent[] = [...seededActivities];

  const store: PersistenceStore =
    deps.persistenceStore ??
    createPersistenceStore(
      deps.databaseUrl ?? process.env.DATABASE_URL,
      process.env.NEON_API_KEY
    );

  let storeInitPromise: Promise<void> | null = null;
  let storeInitFailedMessage: string | null = null;
  const ensureStoreReady = async () => {
    if (!storeInitPromise) {
      storeInitPromise = (async () => {
        try {
          await store.init(seededInspections, seededActivities, activeRulesDataset);
          const [loadedInsp, loadedAct, loadedRules] = await Promise.all([
            store.loadInspections(),
            store.loadActivities(),
            store.loadRulesDataset(),
          ]);
          if (loadedInsp.length > 0) inspections = loadedInsp;
          if (loadedAct.length > 0) activities = loadedAct;
          if (loadedRules) activeRulesDataset = loadedRules;
          storeInitFailedMessage = null;
        } catch (err: any) {
          storeInitPromise = null;
          storeInitFailedMessage = err?.message || 'Persistence cold-start initialization failed';
          console.error('Store initialization degraded to in-memory seed:', storeInitFailedMessage);
        }
      })();
    }
    return storeInitPromise;
  };

  app.use('/api', async (_req, _res, next) => {
    try {
      await ensureStoreReady();
      next();
    } catch (err) {
      next(err);
    }
  });

  // Initialize GoogleGenAI SDK on server unless injected (for testing)
  let aiClient: GeminiClientLike | null = null;
  if (deps.aiClient !== undefined) {
    aiClient = deps.aiClient;
  } else {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) {
      try {
        aiClient = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });
      } catch (err) {
        console.error('Failed to initialize GoogleGenAI:', err);
      }
    }
  }

  const jwtSecret =
    deps.jwtSecret !== undefined
      ? deps.jwtSecret?.trim() || null
      : process.env.JWT_SECRET?.trim() || null;
  const authAccounts = deps.authAccounts ?? buildDefaultAccounts(process.env.AUTH_USERS_JSON);
  const { attachOptionalAuth, requireAuth, requireRole } = createAuthMiddleware(() => jwtSecret);
  const mailerService: MailerService = deps.mailerService ?? new NodemailerService();
  const gs1Provider: Gs1RegistryProvider = deps.gs1Provider ?? new HttpGs1RegistryProvider();
  const gstProvider: GstVerificationProvider = deps.gstProvider ?? new HttpGstVerificationProvider();
  const ocrExtractor: LocalOcrExtractorFn =
    deps.ocrExtractor ?? ((buf, mime) => extractLocalOcrTextFromBuffer(buf, mime));
  const plcBridgeService: PlcBridgeService = deps.plcBridgeService ?? new HttpPlcBridgeService();
  const max429Retries = deps.max429Retries ?? 2;
  const retryBaseDelayMs =
    deps.retryBaseDelayMs ?? (process.env.VITEST ? 10 : 600);

  app.get('/api/system/status', (_req, res) => {
    const dbStatus = store.getStatus();
    res.json({
      database: dbStatus,
      gemini: {
        configured: Boolean(aiClient),
        model: geminiModel,
        ...(geminiModelWarning ? { warning: geminiModelWarning } : {}),
      },
      auth: {
        configured: Boolean(jwtSecret),
      },
      smtp: {
        configured: mailerService.isConfigured(),
      },
      gs1: gs1Provider.getConfigSummary?.() ?? {
        configured: gs1Provider.isConfigured(),
        ready: gs1Provider.isConfigured(),
      },
      gst: gstProvider.getConfigSummary?.() ?? {
        configured: gstProvider.isConfigured(),
        ready: gstProvider.isConfigured(),
      },
      plcBridge: plcBridgeService.getConfigSummary(),
      appUrlConfigured: Boolean(process.env.APP_URL?.trim()),
    });
  });

  // ==================== AUTHENTICATION & SESSION ROUTES ====================

  app.get('/api/auth/me', attachOptionalAuth, (req, res) => {
    res.json({
      authConfigured: Boolean(jwtSecret),
      authenticated: Boolean(req.authUser),
      user: req.authUser || null,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    if (!jwtSecret) {
      return res.status(503).json({
        error: 'JWT_SECRET is not configured on the server.',
      });
    }
    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const account = authAccounts.find(
      (a) => a.email.toLowerCase() === email.trim().toLowerCase()
    );
    if (!account || !verifyPassword(password, account.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const user = {
      id: account.id,
      email: account.email,
      name: account.name,
      role: account.role,
      designation: account.designation,
    };
    const token = signJwt(user, jwtSecret);
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.cookie('lm_session', token, {
      httpOnly: true,
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
      maxAge: 8 * 60 * 60 * 1000,
      path: '/',
    });
    return res.json({ user, token });
  });

  app.post('/api/auth/logout', (req, res) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.clearCookie('lm_session', {
      path: '/',
      sameSite: isHttps ? 'none' : 'lax',
      secure: isHttps,
    });
    res.json({ success: true });
  });

  function buildDynamicScanSystemPrompt(dataset: DynamicRulesDataset = activeRulesDataset): string {
    const rulesText = dataset.rules
      .map(
        (r, idx) =>
          `${idx + 1}. ${r.code} — ${r.title} [Effective: ${r.effectiveDate} | Ref: ${r.amendmentReference}]: ${r.description}\n   Mandatory checks: ${r.mandatoryRequirements.join(' ; ')}`
      )
      .join('\n');

    const fontScheduleText = dataset.fontSizeTable
      .map(
        (f) =>
          `- ${f.netQuantityRange} (PDP ${f.pdpAreaRange}): Printed min ${f.minPrintedHeightMm}mm / Moulded min ${f.minMouldedHeightMm}mm`
      )
      .join('\n');

    return `You are an optical label OCR and structured extraction engine for packaged commodity inspections under the Legal Metrology (Packaged Commodities) Rules, 2011 (India).
Active Ruleset Reference: ${dataset.version}.

RULES REFERENCE:
${rulesText}

FONT HEIGHT SCHEDULE (RULE 7 & SCHEDULE II):
${fontScheduleText}

CRITICAL EXTRACTION RULES:
- Inspect the ACTUAL object visible in the current image frame first (for example: a notebook, textbook, stationery item, electronics accessory, household bottle, packaged snack pouch, or unidentified object).
- Extract ONLY text and values actually visible on the current image.
- NEVER fabricate or guess missing barcodes, batch numbers, addresses, ingredients, or product names from memory or common food templates (never assume Maggi, noodles, tea, biscuits, or food packaging unless that exact product is visibly in the image).
- Choose "category" strictly matching the visible item from ${JSON.stringify(ALLOWED_CATEGORIES)}: use "Stationery & Books" for notebooks/registers/books/diaries/pens, "Unidentified" if the object is empty/obscured/too blurry to identify, and "Food & Beverage" ONLY for actual edible/drinkable items.
- For "declaredIngredients": ONLY extract ingredients when the visible item is a Food/Beverage, Cosmetic, or Pharmaceutical product AND an actual ingredients list is printed in the image. For ALL non-food products (e.g., notebooks, stationery, electronics, household hardware, unidentified objects), ALWAYS return "declaredIngredients": [].
- If a declaration is absent, illegible, or occluded in the image, set "isDetected": false and "extractedText": null.
- Populate "rawText" with the verbatim multi-line OCR transcript of all text visible on the item/package (even partially occluded or curved lines such as MRP, Net Wt, Mfg/Best Before, Batch, FSSAI, Customer Care, Ingredients, notebook cover text, or dimensions), or null if no readable text is visible.
- Return "confidence" as an integer 0-100 representing visual OCR extraction confidence.
- Do NOT compute legal verdicts or penalty fines; return raw extracted declarations and optional advisory "aiSuggestions".

Return ONLY a valid JSON object matching this exact schema:
{
  "productName": "string",
  "brandName": "string or null",
  "category": ${JSON.stringify(ALLOWED_CATEGORIES)},
  "batchNumber": "string or null",
  "barcode": "string or null",
  "confidence": number (0 to 100),
  "rawText": "string or null",
  "declaredIngredients": ["string"],
  "aiSuggestions": ["string"],
  "inspectorSummary": "string or null",
  "declarations": [
    {
      "id": "dec-1",
      "ruleCode": "Rule 6(1)(a)",
      "ruleTitle": "string",
      "requiredByLaw": "string",
      "extractedText": "string or null",
      "isDetected": boolean,
      "fontSizeMmEstimated": number or null,
      "minFontSizeRequiredMm": number or null,
      "legibilityScore": number (0 to 100),
      "boundingBox": { "top": number, "left": number, "width": number, "height": number } or null
    }
  ]
}`;
  }

// ==================== REAL-TIME REGULATORY RULES API ====================

app.get('/api/rules', (req, res) => {
  res.json({ rulesDataset: activeRulesDataset });
});

// Live Government Gazette & Regulatory Sync using Gemini + Google Search Grounding
app.post('/api/rules/sync', requireAuth, requireRole('inspector', 'controller'), async (req, res) => {
  if (!aiClient) {
    return res.status(503).json({
      error:
        'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to use live Google Search grounding for Government of India Legal Metrology & FSSAI updates.',
    });
  }

  try {
    const today = new Date().toISOString().slice(0, 10);
    const existingCodes = activeRulesDataset.rules.map((r) => r.code).join(', ');
    const prompt = `Search official Indian government portals (Department of Consumer Affairs consumeraffairs.nic.in, Legal Metrology Division, Gazette of India egazette.gov.in, Press Information Bureau pib.gov.in, and FSSAI fssai.gov.in) as of ${today} for the LATEST enacted amendments and notifications governing packaged commodities in India:
1. Legal Metrology (Packaged Commodities) Rules, 2011 amendments (including Unit Sale Price Rule 6(1)(da), Rule 5 omission, Electronics QR code rules, GST/MRP revised sticker circulars, E-Commerce Rule 6(10)).
2. Jan Vishwas (Amendment of Provisions) Act, 2023 penalty/compounding revisions for the Legal Metrology Act, 2009 (Sections 18, 25, 27, 36).
3. FSSAI (Labelling and Display) Regulations & recent banned food additive/claim directives (e.g., Rhodamine B, 100% fruit juice claims, FOP/nutrition updates).

Return strictly a valid JSON object (wrapped inside a \`\`\`json code block) with NO speculative changes—only verified government notifications:
{
  "syncSummary": "Concise summary of verified latest Indian regulatory status as of ${today}",
  "latestGazettes": [
    {
      "gazetteNumber": "string (exact G.S.R. / Act / FSSAI Ref)",
      "title": "string",
      "authority": "string",
      "publishedDate": "YYYY-MM-DD",
      "effectiveDate": "YYYY-MM-DD",
      "summary": "string",
      "affectedRules": ["Rule codes matching: ${existingCodes}"]
    }
  ],
  "ruleUpdates": [
    {
      "code": "Must match one of: ${existingCodes}",
      "amendmentReference": "Latest verified Gazette / Circular reference",
      "effectiveDate": "YYYY-MM-DD",
      "descriptionNote": "Updated legal nuance or clarification if amended"
    }
  ],
  "newOrUpdatedIngredientRules": [
    {
      "name": "string",
      "keywords": ["lowercase keywords"],
      "category": "BANNED_SUBSTANCE" | "RESTRICTED_ADDITIVE" | "DECEPTIVE_ADULTERANT",
      "whyIllegal": "string",
      "statutoryViolation": "string",
      "fineInr": number,
      "severity": "CRITICAL" | "HIGH" | "MODERATE",
      "remediationSuggestion": "string",
      "amendmentReference": "string"
    }
  ]
}`;

    const response = await aiClient.models.generateContent({
      model: geminiModel,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const rawText = (response.text || '').trim();
    if (!rawText) {
      return res.status(502).json({
        error: 'Live government search returned an empty response. Please try again.',
      });
    }

    // Extract Grounding Sources directly from Google Search metadata
    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const groundingSources: GroundingSource[] = [];
    const seenUris = new Set<string>();
    for (const chunk of chunks) {
      const uri = chunk.web?.uri;
      const title = chunk.web?.title;
      if (uri && !seenUris.has(uri)) {
        seenUris.add(uri);
        groundingSources.push({
          title: title || uri,
          uri,
        });
      }
    }

    // Parse JSON payload from response
    let parsedSync: any = null;
    try {
      const jsonMatch = rawText.match(/```json\s*([\s\S]*?)```/i);
      const jsonCandidate = jsonMatch ? jsonMatch[1].trim() : rawText;
      parsedSync = JSON.parse(jsonCandidate);
    } catch (parseErr) {
      console.warn('Could not parse structured JSON from grounded sync; recording summary note:', parseErr);
    }

    const nowIso = new Date().toISOString();
    let appliedChangesCount = 0;

    if (parsedSync) {
      // Merge newly discovered gazette notifications
      if (Array.isArray(parsedSync.latestGazettes)) {
        for (const gaz of parsedSync.latestGazettes) {
          if (!gaz?.title || !gaz?.gazetteNumber) continue;
          const exists = activeRulesDataset.gazetteNotifications.some(
            (g) => g.gazetteNumber.toLowerCase() === String(gaz.gazetteNumber).toLowerCase()
          );
          if (!exists) {
            const newGaz: GazetteNotification = {
              id: `GAZ-LIVE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              gazetteNumber: gaz.gazetteNumber,
              title: gaz.title,
              authority: gaz.authority || 'Department of Consumer Affairs / FSSAI',
              publishedDate: gaz.publishedDate || today,
              effectiveDate: gaz.effectiveDate || today,
              summary: gaz.summary || '',
              affectedRules: Array.isArray(gaz.affectedRules) ? gaz.affectedRules : [],
              sourceUrl: groundingSources[0]?.uri,
            };
            activeRulesDataset.gazetteNotifications.unshift(newGaz);
            appliedChangesCount++;
          }
        }
      }

      // Apply verified updates to matching rules
      if (Array.isArray(parsedSync.ruleUpdates)) {
        for (const upd of parsedSync.ruleUpdates) {
          const targetRule = activeRulesDataset.rules.find(
            (r) => r.code.toLowerCase() === String(upd.code || '').toLowerCase()
          );
          if (targetRule) {
            if (upd.amendmentReference) {
              targetRule.amendmentReference = upd.amendmentReference;
            }
            if (upd.effectiveDate) {
              targetRule.effectiveDate = upd.effectiveDate;
            }
            if (upd.descriptionNote && !targetRule.description.includes(upd.descriptionNote)) {
              targetRule.description = `${targetRule.description} [Synced Note: ${upd.descriptionNote}]`;
            }
            targetRule.lastUpdated = nowIso;
            if (groundingSources[0]?.uri) {
              targetRule.sourceUrl = groundingSources[0].uri;
            }
            appliedChangesCount++;
          }
        }
      }

      // Add newly detected banned ingredient directives if any
      if (Array.isArray(parsedSync.newOrUpdatedIngredientRules)) {
        for (const ing of parsedSync.newOrUpdatedIngredientRules) {
          if (!ing?.name || !Array.isArray(ing?.keywords) || ing.keywords.length === 0) continue;
          const existingIng = activeRulesDataset.prohibitedIngredients.find((existing) =>
            existing.keywords.some((k) =>
              ing.keywords.map((x: string) => x.toLowerCase()).includes(k.toLowerCase())
            )
          );
          if (!existingIng) {
            const newIng: ProhibitedIngredientRule = {
              id: `ING-LIVE-${Date.now()}-${Math.floor(Math.random() * 100)}`,
              name: ing.name,
              keywords: ing.keywords.map((k: string) => k.toLowerCase().trim()).filter(Boolean),
              category: ing.category || 'BANNED_SUBSTANCE',
              whyIllegal: ing.whyIllegal || 'Prohibited under latest Indian regulatory directive.',
              statutoryViolation: ing.statutoryViolation || 'Section 36(2) Legal Metrology Act & FSSAI Regulations',
              fineInr: typeof ing.fineInr === 'number' && ing.fineInr > 0 ? ing.fineInr : 50000,
              severity: ing.severity || 'HIGH',
              remediationSuggestion:
                ing.remediationSuggestion || 'Replace with approved natural or statutory alternative.',
              amendmentReference: ing.amendmentReference || `Live Gazette Sync ${today}`,
              active: true,
            };
            activeRulesDataset.prohibitedIngredients.unshift(newIng);
            appliedChangesCount++;
          }
        }
      }
    }

    if (groundingSources.length > 0) {
      activeRulesDataset.groundingSources = groundingSources;
    }

    const timeCode = nowIso.slice(11, 19).replace(/:/g, '');
    activeRulesDataset.version = `LMPCR-2011.LIVE.${today.replace(/-/g, '')}-${timeCode.slice(0, 4)}`;
    activeRulesDataset.lastSyncedAt = nowIso;
    activeRulesDataset.syncStatus = 'SYNCHRONIZED';
    activeRulesDataset.syncAuthorityNote =
      parsedSync?.syncSummary ||
      `Live regulatory verification completed against official Government of India sources (${groundingSources.length} sources cited).`;

    const syncActivity: ActivityEvent = {
      id: `ACT-RULES-${Date.now()}`,
      type: 'RULES_UPDATED',
      timestamp: nowIso,
      inspectionId: activeRulesDataset.version,
      productName: `Regulatory Ruleset ${activeRulesDataset.version}`,
      brandName: 'Dept. of Consumer Affairs & FSSAI Live Sync',
      actor: 'Automated Gazette Grounding Engine',
      title: 'Statutory Rules Dataset Synchronized in Real Time',
      description: `${activeRulesDataset.syncAuthorityNote} (${appliedChangesCount} updates verified, ${groundingSources.length} official web sources cited)`,
    };
    activities.unshift(syncActivity);
    await store.saveRulesDataset(activeRulesDataset);
    await store.saveActivity(syncActivity);

    return res.json({
      success: true,
      appliedChangesCount,
      rulesDataset: activeRulesDataset,
      activity: syncActivity,
    });
  } catch (err: any) {
    console.error('API /api/rules/sync error:', err);
    return res.status(502).json({
      error:
        err?.message ||
        'Failed to synchronize with live Government Gazette search grounding service.',
    });
  }
});

// Live Administrative / Legislative Amendment Endpoint (Immediate Real-Time Rule Propagation)
app.put('/api/rules/rule', requireAuth, requireRole('controller'), async (req, res) => {
  try {
    const {
      targetType, // 'rule' | 'penalty' | 'ingredient' | 'gazette'
      payload,
      officerName,
    } = req.body;

    const nowIso = new Date().toISOString();
    let changeDescription = '';

    if (targetType === 'rule' && payload?.code) {
      const idx = activeRulesDataset.rules.findIndex((r) => r.code === payload.code);
      if (idx === -1) {
        return res.status(404).json({ error: `Rule ${payload.code} not found.` });
      }
      const updatedRule: RuleReference = {
        ...activeRulesDataset.rules[idx],
        ...payload,
        lastUpdated: nowIso,
        isAmendedRecently: true,
      };
      activeRulesDataset.rules[idx] = updatedRule;
      changeDescription = `Amended ${updatedRule.code} (${updatedRule.amendmentReference})`;
    } else if (targetType === 'penalty' && payload?.offenceCode) {
      const idx = activeRulesDataset.penaltySchedule.findIndex(
        (p) => p.offenceCode === payload.offenceCode
      );
      if (idx === -1) {
        return res.status(404).json({ error: `Penalty schedule ${payload.offenceCode} not found.` });
      }
      const updatedPenalty: PenaltyScheduleItem = {
        ...activeRulesDataset.penaltySchedule[idx],
        ...payload,
      };
      activeRulesDataset.penaltySchedule[idx] = updatedPenalty;
      changeDescription = `Updated penalty slab ${updatedPenalty.offenceCode}: 1st Offence ₹${updatedPenalty.firstOffenceFineInr.toLocaleString('en-IN')}`;
    } else if (targetType === 'ingredient' && payload) {
      if (payload.id) {
        const idx = activeRulesDataset.prohibitedIngredients.findIndex((i) => i.id === payload.id);
        if (idx >= 0) {
          activeRulesDataset.prohibitedIngredients[idx] = {
            ...activeRulesDataset.prohibitedIngredients[idx],
            ...payload,
          };
          changeDescription = `Updated prohibited ingredient rule: ${activeRulesDataset.prohibitedIngredients[idx].name} (Fine ₹${activeRulesDataset.prohibitedIngredients[idx].fineInr.toLocaleString('en-IN')})`;
        } else {
          return res.status(404).json({ error: `Ingredient rule ${payload.id} not found.` });
        }
      } else {
        const keywords = Array.isArray(payload.keywords)
          ? payload.keywords
          : String(payload.keywords || payload.name || '')
              .split(',')
              .map((s: string) => s.trim().toLowerCase())
              .filter(Boolean);
        if (!payload.name || keywords.length === 0) {
          return res.status(400).json({ error: 'Ingredient rule name and keywords are required.' });
        }
        const newRule: ProhibitedIngredientRule = {
          id: `ING-AMEND-${Date.now()}`,
          name: payload.name,
          keywords,
          requiredContextKeywords: payload.requiredContextKeywords || undefined,
          requiredCategoryMatch: payload.requiredCategoryMatch || undefined,
          category: payload.category || 'BANNED_SUBSTANCE',
          whyIllegal:
            payload.whyIllegal || 'Banned under newly notified Government of India amendment.',
          statutoryViolation:
            payload.statutoryViolation ||
            'Section 36(2) Legal Metrology Act, 2009 & FSSAI Notification',
          fineInr: Number(payload.fineInr) || 50000,
          severity: payload.severity || 'CRITICAL',
          remediationSuggestion:
            payload.remediationSuggestion ||
            'Remove prohibited substance and substitute with approved food/cosmetic grade alternative.',
          amendmentReference: payload.amendmentReference || `Gazette Amendment ${nowIso.slice(0, 10)}`,
          active: true,
        };
        activeRulesDataset.prohibitedIngredients.unshift(newRule);
        changeDescription = `Enacted new prohibited substance rule: ${newRule.name} (Fine ₹${newRule.fineInr.toLocaleString('en-IN')})`;
      }
    } else if (targetType === 'gazette' && payload?.title) {
      const gaz: GazetteNotification = {
        id: `GAZ-AMEND-${Date.now()}`,
        gazetteNumber: payload.gazetteNumber || `G.S.R. LIVE-${Date.now().toString().slice(-4)}`,
        title: payload.title,
        authority: payload.authority || 'Department of Consumer Affairs, Govt. of India',
        publishedDate: payload.publishedDate || nowIso.slice(0, 10),
        effectiveDate: payload.effectiveDate || nowIso.slice(0, 10),
        summary: payload.summary || '',
        affectedRules: Array.isArray(payload.affectedRules) ? payload.affectedRules : [],
      };
      activeRulesDataset.gazetteNotifications.unshift(gaz);
      changeDescription = `Published Gazette Notification ${gaz.gazetteNumber}: ${gaz.title}`;
    } else {
      return res.status(400).json({ error: 'Invalid rule amendment payload.' });
    }

    const versionSeq = nowIso.slice(11, 19).replace(/:/g, '');
    activeRulesDataset.version = `LMPCR-2011.AMEND.${nowIso.slice(0, 10).replace(/-/g, '')}-${versionSeq.slice(0, 4)}`;
    activeRulesDataset.lastSyncedAt = nowIso;
    activeRulesDataset.syncStatus = 'MANUAL_AMENDMENT';
    activeRulesDataset.syncAuthorityNote = `Live regulatory amendment enacted in real time: ${changeDescription}`;

    const activity: ActivityEvent = {
      id: `ACT-RULES-${Date.now()}`,
      type: 'RULES_UPDATED',
      timestamp: nowIso,
      inspectionId: activeRulesDataset.version,
      productName: `Ruleset ${activeRulesDataset.version}`,
      brandName: 'Statutory Amendment Engine',
      actor: officerName || 'Controller of Legal Metrology',
      title: 'Live Government Rule Amendment Enacted',
      description: changeDescription,
    };
    activities.unshift(activity);
    await store.saveRulesDataset(activeRulesDataset);
    await store.saveActivity(activity);

    return res.json({
      success: true,
      rulesDataset: activeRulesDataset,
      activity,
    });
  } catch (err: any) {
    console.error('API /api/rules/rule error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to apply rule amendment.' });
  }
});

// Reset rules dataset to verified baseline
app.post('/api/rules/reset', requireAuth, requireRole('controller'), async (req, res) => {
  activeRulesDataset = cloneDataset(INITIAL_RULES_DATASET);
  const nowIso = new Date().toISOString();
  const activity: ActivityEvent = {
    id: `ACT-RULES-RST-${Date.now()}`,
    type: 'RULES_UPDATED',
    timestamp: nowIso,
    inspectionId: activeRulesDataset.version,
    productName: `Ruleset ${activeRulesDataset.version}`,
    brandName: 'Statutory Baseline Restored',
    actor: 'System Regulatory Administrator',
    title: 'Rules Dataset Restored to Verified 2026 Baseline',
    description: activeRulesDataset.syncAuthorityNote,
  };
  activities.unshift(activity);
  await store.saveRulesDataset(activeRulesDataset);
  await store.saveActivity(activity);
  res.json({ success: true, rulesDataset: activeRulesDataset, activity });
});

// ==================== SCAN & COMPLIANCE ANALYSIS ENDPOINT ====================

function buildValidationSummary(deterministicResult: {
  verdict: InspectionRecord['verdict'];
  complianceScore: number | null;
  packagingScore: number | null;
  declarations: InspectionRecord['declarations'];
  missingRequiredRules: string[];
  violationsCount: number;
  warningsCount: number;
}): ScanValidationSummary {
  const verifiedFieldsCount = deterministicResult.declarations.filter((d) => d.isDetected).length;
  return {
    verdict: deterministicResult.verdict,
    complianceScore: deterministicResult.complianceScore,
    packagingScore: deterministicResult.packagingScore,
    verifiedFieldsCount,
    missingFieldsCount: deterministicResult.missingRequiredRules.length,
    missingRequiredRules: deterministicResult.missingRequiredRules,
    violationsCount: deterministicResult.violationsCount,
    warningsCount: deterministicResult.warningsCount,
  };
}

async function generateFallbackInspection(params: {
  productNameHint?: string;
  categoryHint?: string;
  locationHint?: string;
  imageUrl?: string;
  imageRef?: string;
  failureReason: string;
  imageTelemetry: ImageTelemetry;
  opticalMetrics?: OpticalQualityInput | null;
  ocrText?: string | null;
  clientBarcode?: string | null;
  frameFingerprint?: string | null;
  visionStatus: InspectionRecord['visionStatus'];
  retryAfterMs?: number | null;
  gstProvider: GstVerificationProvider;
  rulesDataset?: DynamicRulesDataset;
}): Promise<{
  inspection: InspectionRecord;
  sourceMode: ScanSourceMode;
  qualityStatus: ScanQualityStatus;
  qualityHints: string[];
  fallbackReason: string;
  visionStatus: InspectionRecord['visionStatus'];
  retryAfterMs: number | null;
  rawText: string | null;
  frameFingerprint: string | null;
  imageTelemetry: ImageTelemetry;
  validationResult: ScanValidationSummary;
}> {
  const {
    productNameHint,
    categoryHint,
    locationHint,
    imageUrl,
    imageRef,
    failureReason,
    imageTelemetry,
    opticalMetrics,
    ocrText,
    clientBarcode,
    frameFingerprint,
    visionStatus,
    retryAfterMs = null,
    gstProvider,
  } = params;

  const effectiveRules = params.rulesDataset || activeRulesDataset;

  const nowIso = new Date().toISOString();
  const cleanOcrText = typeof ocrText === 'string' ? ocrText.trim() : '';
  const hasUsableOcrText = cleanOcrText.replace(/\s+/g, '').length >= 15;

  const parsed = parseLegalMetrologyText(hasUsableOcrText ? cleanOcrText : '', {
    productNameHint,
    categoryHint,
  });

  const sourceMode: ScanSourceMode = hasUsableOcrText ? 'ocr-fallback' : 'heuristic-fallback';
  const productName =
    productNameHint && productNameHint.trim()
      ? productNameHint.trim()
      : parsed.productName || 'Unidentified Item';
  const category =
    parsed.category &&
    parsed.category !== 'Unidentified' &&
    parsed.category !== 'General Merchandise'
      ? parsed.category
      : ALLOWED_CATEGORIES.includes(categoryHint as any)
      ? (categoryHint as (typeof ALLOWED_CATEGORIES)[number])
      : parsed.category;

  const evaluatedDeclarations = parsed.declarations.map((d, idx) =>
    evaluateDeclarationDeterministically(d, idx)
  );
  const detectedCount = evaluatedDeclarations.filter((d) => d.isDetected).length;
  const annotatedDeclarations =
    detectedCount >= 2
      ? evaluatedDeclarations.map((d) =>
          d.status === 'NOT_VERIFIABLE'
            ? {
                ...d,
                violationReason: `${d.ruleTitle} was not visible on this scanned pack face (likely stamped on reverse, side flap, or crimped seal — capture other faces before flagging omission).`,
              }
            : d
        )
      : evaluatedDeclarations;

  const ingredientAnalysis = evaluateIngredientsDeterministically(
    parsed.declaredIngredients,
    productName,
    category,
    effectiveRules,
    {
      rawText: hasUsableOcrText ? cleanOcrText : null,
      fssaiLicense: parsed.parsedFields.fssaiLicense,
    }
  );
  const deterministicResult = computeDeterministicComplianceResult({
    declarations: annotatedDeclarations,
    ingredientAnalysis,
    rulesDataset: effectiveRules,
  });

  const estimatedConfidence =
    sourceMode === 'ocr-fallback'
      ? Math.min(84, Math.max(25, 25 + detectedCount * 10))
      : 0;

  const { qualityStatus, qualityHints } = evaluateImageQuality({
    telemetry: imageTelemetry,
    opticalMetrics,
    rawText: hasUsableOcrText ? cleanOcrText : null,
    detectedFieldsCount: detectedCount,
    confidence: estimatedConfidence,
    fallbackReason: failureReason,
  });

  const finalQualityHints = [...qualityHints];
  if (visionStatus === 'RATE_LIMITED_VISION') {
    const retrySec = Math.max(1, Math.ceil((retryAfterMs || 15000) / 1000));
    finalQualityHints.unshift(
      `RATE_LIMITED_VISION: Vision API quota limit (HTTP 429) hit after exponential backoff retries. Retry in ~${retrySec}s or review local OCR/barcode findings below.`
    );
  }
  if (parsed.parsedFields.netQuantity && parsed.parsedFields.netQuantityEquivalent) {
    finalQualityHints.push(
      `Net Quantity verified: ${parsed.parsedFields.netQuantity} (${parsed.parsedFields.netQuantityEquivalent}).`
    );
  }

  const validationResult = buildValidationSummary(deterministicResult);

  const suggestions = [
    ...finalQualityHints,
    ...parsed.parsedFields.ocrNormalizations.map((n) => `OCR Normalization: ${n}`),
  ];
  if (suggestions.length === 0) {
    suggestions.push(
      'Vision extraction fell back to deterministic checks. Verify missing or blurry fields manually.'
    );
  }

  const extractedBarcode =
    parsed.barcode || (clientBarcode && clientBarcode.trim() ? clientBarcode.trim() : null);
  const gs1Info = extractedBarcode ? getGs1Country(extractedBarcode) : null;
  const isEanValid =
    extractedBarcode && extractedBarcode.length === 13 ? validateEan13(extractedBarcode) : false;

  const resolvedBrand =
    parsed.brandName !== 'Unidentified Brand'
      ? parsed.brandName
      : productName.split(' ')[0] || 'Unidentified Brand';

  const gstAnalysis = await evaluateGstForInspection({
    rawText: hasUsableOcrText ? cleanOcrText : null,
    gstinInput: parsed.parsedFields.gstin,
    brandName: resolvedBrand,
    manufacturerText: parsed.parsedFields.manufacturer,
    fssaiLicense: parsed.parsedFields.fssaiLicense,
    provider: gstProvider,
  });

  const inspection: InspectionRecord = {
    id: `INSP-FB-${Math.floor(1000 + Math.random() * 9000)}`,
    inspectionDate: nowIso,
    inspectorId: 'LMO-DL-ND-03',
    inspectorName: 'Anand Verma, Inspector Legal Metrology',
    jurisdiction: locationHint || 'Field Enforcement Verification',
    productName,
    brandName: resolvedBrand,
    category,
    batchNumber: parsed.batchNumber || undefined,
    barcode: extractedBarcode || undefined,
    barcodeDetails:
      extractedBarcode && gs1Info
        ? {
            code: extractedBarcode,
            format:
              extractedBarcode.length === 13
                ? 'EAN-13'
                : extractedBarcode.length === 12
                ? 'UPC-A'
                : 'CODE-128',
            isValidChecksum: isEanValid,
            gs1Country: gs1Info.country,
            isGs1India: gs1Info.isIndia,
            mismatchWithLabelBrand: false,
            rawConfidence: estimatedConfidence,
          }
        : undefined,
    imageUrl: imageUrl || '',
    imageRef: imageRef || imageUrl || '',
    declarations: deterministicResult.declarations,
    ingredientAnalysis,
    gstAnalysis,
    fssaiLicense: parsed.parsedFields.fssaiLicense,
    fssaiValid: parsed.parsedFields.fssaiValid,
    detectedAllergens: parsed.parsedFields.detectedAllergens,
    nutritionHighlights: parsed.parsedFields.nutritionHighlights,
    visionStatus,
    retryAfterMs,
    complianceScore: deterministicResult.complianceScore,
    packagingScore: deterministicResult.packagingScore,
    verdict: deterministicResult.verdict,
    enforcementStatus: 'PENDING_REVIEW',
    violationsCount: deterministicResult.violationsCount,
    warningsCount: deterministicResult.warningsCount,
    potentialFineInr: deterministicResult.potentialFineInr,
    applicableSections: deterministicResult.applicableSections,
    aiSuggestions: suggestions,
    missingRequiredRules: deterministicResult.missingRequiredRules,
    source: 'FALLBACK_HEURISTIC',
    sourceMode,
    qualityStatus,
    qualityHints: finalQualityHints,
    fallbackReason: failureReason,
    rawText: hasUsableOcrText ? cleanOcrText : null,
    frameFingerprint: frameFingerprint || null,
    imageTelemetry,
    validationResult,
    modelName: sourceMode === 'ocr-fallback' ? 'deterministic-ocr-parser' : 'heuristic-fallback',
    analysedAt: nowIso,
    confidence: estimatedConfidence,
    rulesVersionApplied: effectiveRules.version,
    rulesSyncedAtApplied: effectiveRules.lastSyncedAt,
    appliedGazetteCitations: effectiveRules.gazetteNotifications
      .slice(0, 2)
      .map((g) => g.gazetteNumber),
    statutoryAuditSummary:
      deterministicResult.verdict === 'INCOMPLETE'
        ? `Incomplete / Not Verifiable (${sourceMode}, quality=${qualityStatus}) under ${effectiveRules.version}. Reason: ${failureReason}. Extracted ${detectedCount} declaration(s); ${deterministicResult.missingRequiredRules.length} panel field(s) not visible on scanned face.`
        : `Evaluated via OCR Fallback (${effectiveRules.version}). Reason: ${failureReason}. Packaging Score: ${deterministicResult.packagingScore}/100.`,
    inspectorNotes: `[${visionStatus || sourceMode.toUpperCase()} · ${qualityStatus.toUpperCase()}]: ${failureReason}. ${
      hasUsableOcrText
        ? `Parsed ${detectedCount} declaration(s) from OCR text; ${deterministicResult.missingRequiredRules.length} field(s) not visible on this scanned pack face (inspect reverse/side flap if present elsewhere).`
        : 'No readable OCR text available from image; mandatory Rule 6 declarations marked NOT_VERIFIABLE rather than fabricating values.'
    }`,
  };

  return {
    inspection,
    sourceMode,
    qualityStatus,
    qualityHints: finalQualityHints,
    fallbackReason: failureReason,
    visionStatus,
    retryAfterMs,
    rawText: hasUsableOcrText ? cleanOcrText : null,
    frameFingerprint: frameFingerprint || null,
    imageTelemetry,
    validationResult,
  };
}

app.post('/api/scan', async (req, res) => {
  try {
    const {
      image,
      productNameHint,
      categoryHint,
      locationHint,
      ocrText,
      clientBarcode,
      opticalMetrics,
      frameFingerprint,
      customRuleset,
    } = req.body || {};

    const effectiveRules = resolveEffectiveRulesDataset(activeRulesDataset, customRuleset);

    if (!image || typeof image !== 'string') {
      return res.status(422).json({
        status: 'ANALYSIS_FAILED',
        reason: 'Image data is required to perform a packaging inspection.',
      });
    }

    let parsedImage = parseImageData(image);
    const imageRef = parsedImage ? `upload://inline-image (${parsedImage.mimeType})` : image;

    if (!parsedImage) {
      if (!/^https?:\/\//i.test(image)) {
        return res.status(422).json({
          status: 'ANALYSIS_FAILED',
          reason: 'Image must be a valid base64 data URI or an http/https image URL.',
        });
      }

      const ssrfCheck = isSafeExternalHttpUrl(image);
      if (!ssrfCheck.safe) {
        return res.status(422).json({
          status: 'ANALYSIS_FAILED',
          reason: ssrfCheck.reason || 'Image URL is not permitted.',
        });
      }

      try {
        const imgResp = await fetch(image, { signal: AbortSignal.timeout(10000) });
        if (!imgResp.ok) {
          return res.status(422).json({
            status: 'ANALYSIS_FAILED',
            reason: `Unable to fetch image URL (HTTP ${imgResp.status}).`,
          });
        }
        const contentType = (imgResp.headers.get('content-type') || '').split(';')[0].trim();
        if (!contentType.startsWith('image/')) {
          return res.status(422).json({
            status: 'ANALYSIS_FAILED',
            reason: `URL did not return an image (content-type: ${contentType || 'unknown'}).`,
          });
        }
        const arrayBuffer = await imgResp.arrayBuffer();
        if (arrayBuffer.byteLength === 0) {
          return res.status(422).json({
            status: 'ANALYSIS_FAILED',
            reason: 'Fetched image payload was empty.',
          });
        }
        parsedImage = {
          mimeType: contentType,
          data: Buffer.from(arrayBuffer).toString('base64'),
        };
      } catch (err: any) {
        return res.status(422).json({
          status: 'ANALYSIS_FAILED',
          reason: `Could not fetch image URL: ${err?.message || 'Network error'}.`,
        });
      }
    }

    const imageBuffer = Buffer.from(parsedImage.data, 'base64');
    const imageTelemetry = inspectImageBufferTelemetry(imageBuffer, parsedImage.mimeType);
    const parsedOpticalMetrics: OpticalQualityInput | null =
      opticalMetrics && typeof opticalMetrics === 'object' ? opticalMetrics : null;
    const cleanClientBarcode =
      typeof clientBarcode === 'string' && clientBarcode.trim() ? clientBarcode.trim() : null;

    const persistAndRespondFallback = async (
      failureReason: string,
      fallbackNotice: string,
      visionStatus: InspectionRecord['visionStatus'],
      retryAfterMs: number | null = null
    ) => {
      let effectiveOcrText = typeof ocrText === 'string' ? ocrText.trim() : '';
      let localOcrNote: string | null = null;

      if (effectiveOcrText.replace(/\s+/g, '').length < 15) {
        const localOcr = await ocrExtractor(imageBuffer, parsedImage!.mimeType);
        if (localOcr.text && localOcr.text.replace(/\s+/g, '').length >= 15) {
          effectiveOcrText = localOcr.text;
          localOcrNote = `Recovered ${localOcr.text.length} chars via local OCR fallback (${localOcr.engine}, ${localOcr.confidence}% conf).`;
        } else if (localOcr.note) {
          localOcrNote = localOcr.note;
        }
      }

      const combinedFailureReason = localOcrNote
        ? `${failureReason} (${localOcrNote})`
        : failureReason;

      const fb = await generateFallbackInspection({
        productNameHint,
        categoryHint,
        locationHint,
        imageUrl: image,
        imageRef,
        failureReason: combinedFailureReason,
        imageTelemetry,
        opticalMetrics: parsedOpticalMetrics,
        ocrText: effectiveOcrText || null,
        clientBarcode: cleanClientBarcode,
        frameFingerprint: typeof frameFingerprint === 'string' ? frameFingerprint : null,
        visionStatus,
        retryAfterMs,
        gstProvider,
        rulesDataset: effectiveRules,
      });

      inspections.unshift(fb.inspection);
      const scanActivity: ActivityEvent = {
        id: `ACT-SCAN-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: 'SCAN',
        timestamp: fb.inspection.inspectionDate,
        inspectionId: fb.inspection.id,
        productName: fb.inspection.productName,
        brandName: fb.inspection.brandName,
        actor: fb.inspection.inspectorName,
        title: `Commodity Label Scanned (${fb.sourceMode})`,
        description: `${fallbackNotice} [quality=${fb.qualityStatus}]`,
        verdict: fb.inspection.verdict,
        complianceScore: fb.inspection.complianceScore,
        fineInr: fb.inspection.potentialFineInr,
      };
      activities.unshift(scanActivity);
      await store.saveInspection(fb.inspection);
      await store.saveActivity(scanActivity);
      return res.json({
        success: true,
        inspection: fb.inspection,
        activity: scanActivity,
        sourceMode: fb.sourceMode,
        qualityStatus: fb.qualityStatus,
        qualityHints: fb.qualityHints,
        fallbackReason: fb.fallbackReason,
        visionStatus: fb.visionStatus,
        retryAfterMs: fb.retryAfterMs,
        gstAnalysis: fb.inspection.gstAnalysis,
        rawText: fb.rawText,
        frameFingerprint: fb.frameFingerprint,
        imageTelemetry: fb.imageTelemetry,
        validationResult: fb.validationResult,
        fallbackNotice,
      });
    };

    if (!aiClient) {
      return await persistAndRespondFallback(
        'GEMINI_API_KEY is not configured on the server.',
        'GEMINI_API_KEY is not configured. Falling back to deterministic OCR/heuristic rule validation.',
        'UNCONFIGURED'
      );
    }

    let geminiResultText = '';
    let activeVisionModel = geminiModel;
    try {
      const systemPrompt = buildDynamicScanSystemPrompt(effectiveRules);
      const promptText = `Extract label declarations, ingredients, rawText OCR transcript (including FSSAI Lic. No., GSTIN if printed, nutrition info, allergens, consumer care), and barcode from this packaged commodity image using ruleset ${effectiveRules.version}. Optional operator hints — Product: ${
        productNameHint || 'Not provided'
      }, Category: ${categoryHint || 'Not provided'}, Jurisdiction: ${locationHint || 'Not provided'}.`;

      const scanDeadline = Date.now() + scanTimeoutMs;
      const invokeModelOnce = async (targetModel: string) => {
        const remainingMs = Math.max(5, scanDeadline - Date.now());
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('Gemini request timed out')), remainingMs);
        });
        return await Promise.race([
          aiClient!.models.generateContent({
            model: targetModel,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: parsedImage!.mimeType,
                    data: parsedImage!.data,
                  },
                },
                {
                  text: `${systemPrompt}\n\n${promptText}`,
                },
              ],
            },
            config: {
              responseMimeType: 'application/json',
            },
          }),
          timeoutPromise,
        ]);
      };

      const candidateModels = Array.from(
        new Set([geminiModel, ...ACTIVE_GEMINI_FALLBACK_MODELS])
      );

      let lastGeminiErr: any = null;
      let responsePayload: { text?: string | null } | null = null;

      outerLoop: for (const modelCandidate of candidateModels) {
        activeVisionModel = modelCandidate;
        for (let attempt = 0; attempt <= max429Retries; attempt++) {
          try {
            responsePayload = await invokeModelOnce(modelCandidate);
            break outerLoop;
          } catch (err: any) {
            lastGeminiErr = err;
            if (isGeminiRateLimitError(err) && attempt < max429Retries) {
              const jitter = Math.random() * retryBaseDelayMs * 0.4;
              const backoffMs = Math.round(retryBaseDelayMs * Math.pow(2, attempt) + jitter);
              const remainingBudget = scanDeadline - Date.now();
              if (remainingBudget > backoffMs + 15) {
                await new Promise((r) => setTimeout(r, backoffMs));
                continue;
              }
            }
            if (isGeminiTimeoutError(err)) {
              // Timeout on primary model - fall back to heuristic/OCR parser immediately
              break outerLoop;
            }
            if ((isGeminiRateLimitError(err) || isGeminiNotFoundError(err)) && modelCandidate !== candidateModels[candidateModels.length - 1]) {
              // Move to fallback model candidate
              break;
            }
            throw err;
          }
        }
      }

      if (!responsePayload && lastGeminiErr) {
        throw lastGeminiErr;
      }
      geminiResultText = (responsePayload?.text || '').trim();
    } catch (geminiError: any) {
      console.error('Gemini vision analysis error:', geminiError);
      const reason = formatGeminiFailureReason(geminiError, activeVisionModel);
      const is429 = isGeminiRateLimitError(geminiError);
      const isTimeout = isGeminiTimeoutError(geminiError);
      const retryMs = is429 ? extractRetryAfterMs(geminiError) : null;
      const vStatus: InspectionRecord['visionStatus'] = is429
        ? 'RATE_LIMITED_VISION'
        : isTimeout
        ? 'TIMEOUT'
        : 'ERROR';
      return await persistAndRespondFallback(
        reason,
        is429
          ? `RATE_LIMITED_VISION: ${reason} Retry after ${Math.ceil((retryMs || 15000) / 1000)}s.`
          : `Gemini VLM analysis failed (${reason}). Falling back to deterministic OCR/heuristic rule validation.`,
        vStatus,
        retryMs
      );
    }

    if (!geminiResultText) {
      const reason = `Gemini model "${activeVisionModel}" returned an empty response.`;
      return await persistAndRespondFallback(
        reason,
        `${reason} Falling back to OCR/heuristic validation.`,
        'ERROR'
      );
    }

    let rawParsedJson: unknown;
    try {
      const cleaned = geminiResultText.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
      rawParsedJson = JSON.parse(cleaned);
    } catch {
      return res.status(422).json({
        status: 'ANALYSIS_FAILED',
        reason: 'Gemini response could not be parsed as valid JSON.',
      });
    }

    const validation = GeminiScanExtractionSchema.safeParse(rawParsedJson);
    if (!validation.success) {
      const firstIssue = validation.error.issues[0];
      return res.status(422).json({
        status: 'ANALYSIS_FAILED',
        reason: `Gemini extraction failed schema validation (${firstIssue?.path?.join('.') || 'payload'}: ${
          firstIssue?.message || 'invalid structure'
        }).`,
      });
    }

    const extracted = validation.data;
    const analysedAt = new Date().toISOString();

    const synthesizedTranscript = extracted.declarations
      .filter((d) => d.isDetected && d.extractedText)
      .map((d) => d.extractedText)
      .join('\n');

    const combinedRawText =
      extracted.rawText?.trim() ||
      (typeof ocrText === 'string' && ocrText.trim() ? ocrText.trim() : '') ||
      synthesizedTranscript ||
      null;

    const hasLiteralIngredientsHeader = Boolean(
      combinedRawText && /\bingredients\s*[:\-]/i.test(combinedRawText)
    );
    const inferredFromEvidence = inferCategoryFromOcrText(
      [combinedRawText || '', extracted.declaredIngredients.join(' ')].filter(Boolean).join('\n'),
      extracted.productName || productNameHint
    );

    // Guard against Gemini mistagging a non-food object (e.g., notebook) as Food & Beverage,
    // AND against Gemini mistagging clear packaged food (ingredients/nutrition/FSSAI) as General Merchandise.
    const rawResolvedCategory =
      extracted.category ||
      (ALLOWED_CATEGORIES.includes(categoryHint) ? categoryHint : inferredFromEvidence);
    let resolvedCategory: (typeof ALLOWED_CATEGORIES)[number] = rawResolvedCategory;
    if (
      rawResolvedCategory === 'Food & Beverage' &&
      (inferredFromEvidence === 'Stationery & Books' || inferredFromEvidence === 'Electronics')
    ) {
      resolvedCategory = inferredFromEvidence;
    } else if (
      (rawResolvedCategory === 'General Merchandise' || rawResolvedCategory === 'Unidentified') &&
      inferredFromEvidence !== 'General Merchandise' &&
      inferredFromEvidence !== 'Unidentified'
    ) {
      resolvedCategory = inferredFromEvidence;
    } else if (
      (rawResolvedCategory === 'General Merchandise' || rawResolvedCategory === 'Unidentified') &&
      (hasLiteralIngredientsHeader || extracted.declaredIngredients.length > 0)
    ) {
      resolvedCategory = 'Food & Beverage';
    }

    // Enrich missing or OCR-noisy declarations deterministically from rawText when available
    let mergedDeclarations = [...extracted.declarations];
    let usedOcrEnrichment = false;
    const parsedFromRaw = combinedRawText
      ? parseLegalMetrologyText(combinedRawText, {
          productNameHint: extracted.productName,
          categoryHint: resolvedCategory,
        })
      : null;

    if (parsedFromRaw) {
      for (const parsedDecl of parsedFromRaw.declarations) {
        if (!parsedDecl.isDetected || !parsedDecl.extractedText) continue;
        const ruleKey = parsedDecl.ruleCode.match(/6\(1\)\([a-z]+\)/i)?.[0]?.toLowerCase();
        if (!ruleKey) continue;
        const existingIdx = mergedDeclarations.findIndex((d) =>
          d.ruleCode.toLowerCase().includes(ruleKey)
        );
        if (existingIdx === -1) {
          mergedDeclarations.push(parsedDecl);
          usedOcrEnrichment = true;
        } else if (
          !mergedDeclarations[existingIdx].isDetected ||
          !mergedDeclarations[existingIdx].extractedText
        ) {
          mergedDeclarations[existingIdx] = {
            ...mergedDeclarations[existingIdx],
            extractedText: parsedDecl.extractedText,
            isDetected: true,
            legibilityScore:
              mergedDeclarations[existingIdx].legibilityScore ?? parsedDecl.legibilityScore,
          };
          usedOcrEnrichment = true;
        }
      }
    }

    // Deterministic declaration evaluation (never trust AI score/verdict)
    const evaluatedDeclarations = mergedDeclarations.map((d, idx) =>
      evaluateDeclarationDeterministically(d, idx)
    );
    const detectedCount = evaluatedDeclarations.filter((d) => d.isDetected).length;
    const annotatedDeclarations =
      detectedCount >= 2
        ? evaluatedDeclarations.map((d) =>
            d.status === 'NOT_VERIFIABLE'
              ? {
                  ...d,
                  violationReason: `${d.ruleTitle} was not visible on this scanned pack face (likely stamped on reverse, side flap, or crimped seal — capture other faces before flagging omission).`,
                }
              : d
          )
        : evaluatedDeclarations;

    // Guard: non-food/stationery items must NEVER keep hallucinated food ingredients
    const sanitizedDeclaredIngredients =
      isConsumableIngredientCategory(resolvedCategory) || hasLiteralIngredientsHeader
        ? extracted.declaredIngredients.length > 0
          ? extracted.declaredIngredients
          : parsedFromRaw?.declaredIngredients || []
        : [];

    // Deterministic ingredient evaluation (never fabricate ingredients when empty)
    const ingredientAnalysis = evaluateIngredientsDeterministically(
      sanitizedDeclaredIngredients,
      extracted.productName,
      resolvedCategory,
      effectiveRules,
      {
        rawText: combinedRawText,
        fssaiLicense: parsedFromRaw?.parsedFields.fssaiLicense || null,
      }
    );

    const deterministicResult = computeDeterministicComplianceResult({
      declarations: annotatedDeclarations,
      ingredientAnalysis,
      rulesDataset: effectiveRules,
    });

    const { qualityStatus, qualityHints } = evaluateImageQuality({
      telemetry: imageTelemetry,
      opticalMetrics: parsedOpticalMetrics,
      rawText: combinedRawText,
      detectedFieldsCount: detectedCount,
      confidence: extracted.confidence ?? null,
    });

    const sourceMode: ScanSourceMode =
      extracted.declarations.length === 0 && usedOcrEnrichment ? 'ocr-fallback' : 'vision';

    const fallbackReason: string | null =
      sourceMode === 'ocr-fallback'
        ? 'Vision returned empty structured declarations; recovered fields via OCR parser.'
        : qualityStatus === 'low-text'
        ? 'Vision extraction returned empty or short declaration text.'
        : qualityStatus === 'blur-or-glare' && (extracted.confidence ?? 100) < 55
        ? 'Low visual extraction confidence due to blur, curvature, or foil glare.'
        : null;

    const validationResult = buildValidationSummary(deterministicResult);

    const extractedBarcode =
      (extracted.barcode && extracted.barcode.trim() ? extracted.barcode.trim() : null) ||
      parsedFromRaw?.barcode ||
      cleanClientBarcode;
    const gs1Info = extractedBarcode ? getGs1Country(extractedBarcode) : null;
    const isEanValid = extractedBarcode
      ? extractedBarcode.length === 13
        ? validateEan13(extractedBarcode)
        : false
      : false;

    const mfgText =
      annotatedDeclarations.find((d) => d.ruleCode.includes('6(1)(a)'))?.extractedText ||
      parsedFromRaw?.parsedFields.manufacturer ||
      null;
    const gstAnalysis = await evaluateGstForInspection({
      rawText: combinedRawText,
      gstinInput: parsedFromRaw?.parsedFields.gstin,
      brandName: extracted.brandName || parsedFromRaw?.brandName || null,
      manufacturerText: mfgText,
      fssaiLicense: ingredientAnalysis.fssaiNumber || parsedFromRaw?.parsedFields.fssaiLicense || null,
      provider: gstProvider,
    });

    const appliedCitations = (effectiveRules.gazetteNotifications || [])
      .slice(0, 4)
      .map((g: GazetteNotification) => g.gazetteNumber);

    const auditSummary =
      deterministicResult.verdict === 'INCOMPLETE'
        ? `Incomplete / Not Verifiable against ${effectiveRules.version}. Extracted ${detectedCount} declaration(s); not visible on scanned face: ${deterministicResult.missingRequiredRules.join('; ')}.`
        : `Evaluated deterministically against ${effectiveRules.version} (${effectiveRules.syncStatus}). Packaging Score: ${deterministicResult.packagingScore}/100; ${
            ingredientAnalysis.ingredientOnlyVerdict === 'NOT_APPLICABLE'
              ? `Formulation Audit: N/A (${resolvedCategory})`
              : `Formulation Score: ${ingredientAnalysis.ingredientLegalityScore}/100`
          }; Composite Score: ${deterministicResult.complianceScore}/100. Rules require verification against official Gazette sources.`;

    const inspectionRecord: InspectionRecord = {
      id: `INSP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      inspectionDate: analysedAt,
      inspectorId: 'LMO-DL-ND-03',
      inspectorName: 'Anand Verma, Inspector Legal Metrology',
      jurisdiction: locationHint || 'Field Enforcement Verification',
      productName: extracted.productName,
      brandName: extracted.brandName || parsedFromRaw?.brandName || 'Unidentified Brand',
      category: resolvedCategory,
      batchNumber: extracted.batchNumber || parsedFromRaw?.batchNumber || undefined,
      barcode: extractedBarcode || undefined,
      barcodeDetails:
        extractedBarcode && gs1Info
          ? {
              code: extractedBarcode,
              format:
                extractedBarcode.length === 13
                  ? 'EAN-13'
                  : extractedBarcode.length === 12
                  ? 'UPC-A'
                  : 'CODE-128',
              isValidChecksum: isEanValid,
              gs1Country: gs1Info.country,
              isGs1India: gs1Info.isIndia,
              registeredManufacturer: extracted.brandName || undefined,
              mismatchWithLabelBrand: false,
              rawConfidence: extracted.confidence ?? 0,
            }
          : undefined,
      ingredientAnalysis,
      gstAnalysis,
      fssaiLicense: ingredientAnalysis.fssaiNumber || parsedFromRaw?.parsedFields.fssaiLicense || null,
      fssaiValid: Boolean(ingredientAnalysis.fssaiFormatValid || parsedFromRaw?.parsedFields.fssaiValid),
      detectedAllergens: ingredientAnalysis.detectedAllergens || [],
      nutritionHighlights: ingredientAnalysis.nutritionHighlights || [],
      visionStatus: 'OK',
      retryAfterMs: null,
      imageUrl: image,
      declarations: deterministicResult.declarations,
      complianceScore: deterministicResult.complianceScore,
      packagingScore: deterministicResult.packagingScore,
      verdict: deterministicResult.verdict,
      enforcementStatus:
        deterministicResult.violationsCount > 0 || deterministicResult.verdict === 'INCOMPLETE'
          ? 'PENDING_REVIEW'
          : 'CLOSED',
      violationsCount: deterministicResult.violationsCount,
      warningsCount: deterministicResult.warningsCount,
      potentialFineInr: deterministicResult.potentialFineInr,
      applicableSections: deterministicResult.applicableSections,
      aiSuggestions: extracted.aiSuggestions,
      missingRequiredRules: deterministicResult.missingRequiredRules,
      source: 'GEMINI',
      sourceMode,
      qualityStatus,
      qualityHints,
      fallbackReason,
      rawText: combinedRawText,
      frameFingerprint: typeof frameFingerprint === 'string' ? frameFingerprint : null,
      imageTelemetry,
      validationResult,
      modelName: activeVisionModel,
      analysedAt,
      confidence: extracted.confidence ?? null,
      imageRef,
      rulesVersionApplied: effectiveRules.version,
      rulesSyncedAtApplied: effectiveRules.lastSyncedAt,
      appliedGazetteCitations: appliedCitations,
      statutoryAuditSummary: auditSummary,
      inspectorNotes:
        deterministicResult.verdict === 'INCOMPLETE'
          ? `INCOMPLETE / PARTIAL PANEL: ${
              detectedCount > 0
                ? `${detectedCount} field(s) extracted on visible face; ${deterministicResult.missingRequiredRules.join(', ')} not visible on this face (check reverse/side flap).`
                : `Missing required declarations (${deterministicResult.missingRequiredRules.join(', ')}).`
            } ${extracted.inspectorSummary || ''}`.trim()
          : `${
              extracted.inspectorSummary ||
              `Deterministic LMPCR compliance audit completed on Gemini OCR output under ${effectiveRules.version}.`
            }${
              ingredientAnalysis.hasIllegalOrBannedIngredient
                ? ` [INGREDIENT VIOLATION]: ${ingredientAnalysis.legalVerdictSummary}`
                : ''
            }`,
    };

    inspections.unshift(inspectionRecord);

    const scanActivity: ActivityEvent = {
      id: `ACT-SCAN-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type: 'SCAN',
      timestamp: inspectionRecord.inspectionDate,
      inspectionId: inspectionRecord.id,
      productName: inspectionRecord.productName,
      brandName: inspectionRecord.brandName,
      actor: inspectionRecord.inspectorName,
      title:
        inspectionRecord.verdict === 'INCOMPLETE'
          ? 'Commodity Scan Incomplete / Not Verifiable'
          : 'Commodity Label Scanned',
      description:
        inspectionRecord.verdict === 'INCOMPLETE'
          ? `Missing ${deterministicResult.missingRequiredRules.length} required declaration(s) (${activeVisionModel})`
          : inspectionRecord.violationsCount > 0
          ? `${inspectionRecord.violationsCount} statutory violation${
              inspectionRecord.violationsCount === 1 ? '' : 's'
            } detected under ${activeRulesDataset.version}`
          : `Passed deterministic LMPCR verification (${activeRulesDataset.version})`,
      verdict: inspectionRecord.verdict,
      complianceScore: inspectionRecord.complianceScore,
      fineInr: inspectionRecord.potentialFineInr,
    };
    activities.unshift(scanActivity);
    await store.saveInspection(inspectionRecord);
    await store.saveActivity(scanActivity);

    return res.json({
      success: true,
      inspection: inspectionRecord,
      activity: scanActivity,
      sourceMode,
      qualityStatus,
      qualityHints,
      fallbackReason,
      visionStatus: 'OK',
      retryAfterMs: null,
      gstAnalysis,
      rawText: combinedRawText,
      frameFingerprint: typeof frameFingerprint === 'string' ? frameFingerprint : null,
      imageTelemetry,
      validationResult,
    });
  } catch (error: any) {
    console.error('API /api/scan error:', error);
    return res.status(500).json({
      status: 'ANALYSIS_FAILED',
      reason: error?.message || 'Unexpected error while analyzing packaged commodity.',
    });
  }
});

// Dedicated Ingredient-Based Legality Check & Advisory Endpoint (driven by live activeRulesDataset)
app.post('/api/check-ingredients', async (req, res) => {
  try {
    const { ingredients, productName, category, customRuleset } = req.body || {};
    let list: string[] = [];

    if (Array.isArray(ingredients)) {
      list = ingredients;
    } else if (typeof ingredients === 'string') {
      list = ingredients
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }

    if (list.length === 0) {
      return res.status(400).json({ error: 'Please provide at least one declared ingredient.' });
    }

    const effectiveRules = resolveEffectiveRulesDataset(activeRulesDataset, customRuleset);

    const analysis = evaluateIngredientsDeterministically(
      list,
      productName || 'Commodity Formulation',
      category || 'Food & Beverage',
      effectiveRules
    );

    return res.json({
      success: true,
      rulesVersionApplied: effectiveRules.version,
      ingredientAnalysis: analysis,
    });
  } catch (error: any) {
    console.error('API /api/check-ingredients error:', error);
    return res.status(500).json({ error: 'Failed to evaluate ingredients legality.' });
  }
});

// Get all chronological activity events
app.get('/api/activities', (req, res) => {
  const sorted = [...activities].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
  res.json({ activities: sorted });
});

// Get all inspections
app.get('/api/inspections', (req, res) => {
  res.json({ inspections });
});

// Sync / escalate a confirmed conveyor line inspection into Repository & Authority Alerts
app.post('/api/conveyor/inspections', requireAuth, requireRole('inspector', 'controller'), async (req, res) => {
  try {
    const parsed = ConveyorSyncPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid conveyor inspection payload.',
        details: parsed.error.issues[0]?.message,
      });
    }

    const { inspection, escalate } = parsed.data;
    const nowIso = new Date().toISOString();
    const evaluatedDecls = inspection.declarations.map((d, idx) =>
      evaluateDeclarationDeterministically(d, idx)
    );
    const ingredientAnalysis = evaluateIngredientsDeterministically(
      [],
      inspection.productName,
      inspection.category || 'General Merchandise',
      activeRulesDataset
    );
    const deterministicResult = computeDeterministicComplianceResult({
      declarations: evaluatedDecls,
      ingredientAnalysis,
      rulesDataset: activeRulesDataset,
    });

    const record: InspectionRecord = {
      id:
        inspection.id ||
        `INSP-LINE-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      inspectionDate: inspection.inspectionDate || nowIso,
      inspectorId: inspection.inspectorId || 'LINE-GANTRY-01',
      inspectorName: inspection.inspectorName || 'Assembly Line AI Gantry',
      jurisdiction: inspection.jurisdiction || 'Factory Line Verification',
      productName: inspection.productName,
      brandName: inspection.brandName || 'Unidentified Brand',
      category: inspection.category || 'General Merchandise',
      batchNumber: inspection.batchNumber,
      barcode: inspection.barcode,
      imageUrl: inspection.imageUrl || '',
      declarations: deterministicResult.declarations,
      complianceScore: deterministicResult.complianceScore,
      packagingScore: deterministicResult.packagingScore,
      verdict: deterministicResult.verdict,
      enforcementStatus: escalate
        ? 'NOTICE_ISSUED'
        : deterministicResult.violationsCount > 0 || deterministicResult.verdict === 'INCOMPLETE'
        ? 'PENDING_REVIEW'
        : 'CLOSED',
      violationsCount: deterministicResult.violationsCount,
      warningsCount: deterministicResult.warningsCount,
      potentialFineInr: deterministicResult.potentialFineInr,
      applicableSections: deterministicResult.applicableSections,
      missingRequiredRules: deterministicResult.missingRequiredRules,
      inspectorNotes:
        inspection.inspectorNotes ||
        `Conveyor inspection synced deterministically under ${activeRulesDataset.version}.`,
      source: inspection.source || 'MANUAL',
      modelName: inspection.modelName ?? null,
      analysedAt: inspection.analysedAt || nowIso,
      confidence: inspection.confidence ?? null,
      imageRef: inspection.imageRef || 'conveyor://line-1',
      rulesVersionApplied: inspection.rulesVersionApplied || activeRulesDataset.version,
      rulesSyncedAtApplied: inspection.rulesSyncedAtApplied || activeRulesDataset.lastSyncedAt,
    };

    if (escalate) {
      const noticeNumber = `LM/LINE/${new Date().getFullYear()}/${Math.floor(100 + Math.random() * 900)}`;
      record.noticeDetails = {
        noticeNumber,
        issuedDate: nowIso,
        recipientName: `Plant Quality & Packaging Head, ${record.brandName}`,
        recipientAddress: 'Automated Packaging Facility · Registered Entity',
        replyDeadlineDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
        officerDesignation: 'Assembly Line AI Automated Escalation',
        dispatchStatus: 'PENDING_EXTERNAL_DISPATCH',
      };
    }

    const existingIdx = inspections.findIndex((i) => i.id === record.id);
    if (existingIdx >= 0) {
      inspections[existingIdx] = record;
    } else {
      inspections.unshift(record);
    }

    const activity: ActivityEvent = {
      id: `ACT-LINE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type: escalate ? 'NOTICE_ISSUED' : 'SCAN',
      timestamp: nowIso,
      inspectionId: record.id,
      productName: record.productName,
      brandName: record.brandName,
      actor: record.inspectorName || 'Assembly Line AI Gantry',
      title: escalate
        ? `Conveyor Violation Escalated (${record.noticeDetails?.noticeNumber})`
        : 'Conveyor Inspection Synced to Repository',
      description:
        record.violationsCount > 0
          ? `${record.violationsCount} LM-PCR violation(s) captured on high-speed conveyor line`
          : record.verdict === 'INCOMPLETE'
          ? 'Conveyor inspection incomplete — missing mandatory declarations'
          : 'Conveyor package passed LM-PCR verification',
      verdict: record.verdict,
      complianceScore: record.complianceScore,
      newStatus: record.enforcementStatus,
      fineInr: record.potentialFineInr,
    };
    activities.unshift(activity);
    await store.saveInspection(record);
    await store.saveActivity(activity);

    return res.json({ success: true, inspection: record, activity });
  } catch (err: any) {
    console.error('API /api/conveyor/inspections error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to sync conveyor inspection.' });
  }
});

// Safe server-side PLC / Conveyor bridge config summary (no secrets exposed, Dry-Run default)
app.get('/api/conveyor/bridge-config', (_req, res) => {
  res.json(plcBridgeService.getConfigSummary());
});

// Dispatch PLC / Actuator command via server-side bridge (requires inspector/controller role; Dry-Run safe default)
app.post('/api/conveyor/actuator', requireAuth, requireRole('inspector', 'controller'), async (req, res) => {
  const parsed = ActuatorDispatchRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: 'Invalid actuator command payload.',
      details: parsed.error.issues[0]?.message,
    });
  }

  const { command, channel, dryRun, confirmLiveActuation, payload } = parsed.data;
  if (!dryRun && !confirmLiveActuation) {
    return res.status(400).json({
      success: false,
      deliveryMode: 'FAILED',
      error: 'Live hardware actuation requires explicit operator confirmation (confirmLiveActuation: true).',
    });
  }

  const result = await plcBridgeService.dispatchCommand({
    command,
    channel,
    dryRun,
    confirmLiveActuation,
    payload,
    actor: req.authUser?.name || req.authUser?.email || 'Inspector',
  });

  if (result.deliveryMode === 'NOT_CONFIGURED') {
    return res.status(503).json({
      success: false,
      error: result.reason,
      ...result,
    });
  }

  if (result.deliveryMode === 'FAILED') {
    return res.status(502).json({
      success: false,
      error: result.reason,
      ...result,
    });
  }

  return res.json({
    success: true,
    ...result,
  });
});

// Get single inspection by ID
app.get('/api/inspections/:id', (req, res) => {
  const item = inspections.find((i) => i.id === req.params.id);
  if (!item) {
    return res.status(404).json({ error: 'Inspection not found' });
  }
  res.json({ inspection: item });
});

// Update inspection status or declarations (strictly validated; deterministic scores recomputed)
app.put('/api/inspections/:id', requireAuth, requireRole('inspector', 'controller'), async (req, res) => {
  const idx = inspections.findIndex((i) => i.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Inspection not found' });
  }

  const parsed = UpdateInspectionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Invalid inspection update payload.',
      details: parsed.error.issues[0]?.message,
    });
  }

  const prevInspection = inspections[idx];
  const updates = parsed.data;
  let updatedInspection: InspectionRecord = {
    ...prevInspection,
    ...(updates.enforcementStatus ? { enforcementStatus: updates.enforcementStatus } : {}),
    ...(updates.inspectorNotes !== undefined ? { inspectorNotes: updates.inspectorNotes } : {}),
    ...(updates.jurisdiction !== undefined ? { jurisdiction: updates.jurisdiction } : {}),
  };

  if (updates.declarations) {
    const evaluated = updates.declarations.map((d, dIdx) =>
      evaluateDeclarationDeterministically(d, dIdx)
    );
    const deterministic = computeDeterministicComplianceResult({
      declarations: evaluated,
      ingredientAnalysis:
        prevInspection.ingredientAnalysis ||
        evaluateIngredientsDeterministically(
          [],
          prevInspection.productName,
          prevInspection.category,
          activeRulesDataset
        ),
      rulesDataset: activeRulesDataset,
    });
    updatedInspection = {
      ...updatedInspection,
      declarations: deterministic.declarations,
      complianceScore: deterministic.complianceScore,
      packagingScore: deterministic.packagingScore,
      verdict: deterministic.verdict,
      violationsCount: deterministic.violationsCount,
      warningsCount: deterministic.warningsCount,
      potentialFineInr: deterministic.potentialFineInr,
      applicableSections: deterministic.applicableSections,
      missingRequiredRules: deterministic.missingRequiredRules,
    };
  }

  inspections[idx] = updatedInspection;
  await store.updateInspection(updatedInspection);

  let activity: ActivityEvent | undefined;
  if (
    updates.enforcementStatus &&
    updates.enforcementStatus !== prevInspection.enforcementStatus
  ) {
    activity = {
      id: `ACT-UPD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type: 'STATUS_UPDATE',
      timestamp: new Date().toISOString(),
      inspectionId: updatedInspection.id,
      productName: updatedInspection.productName,
      brandName: updatedInspection.brandName,
      actor: updatedInspection.inspectorName,
      title: `Compliance Status Updated to ${String(updates.enforcementStatus).replace(/_/g, ' ')}`,
      description:
        updates.enforcementStatus === 'COMPOUNDED'
          ? 'Compounding penalty recorded and enforcement matter settled under Section 48'
          : `Enforcement status transitioned for ${updatedInspection.productName}`,
      previousStatus: prevInspection.enforcementStatus,
      newStatus: updatedInspection.enforcementStatus,
      fineInr: updatedInspection.potentialFineInr,
    };
    activities.unshift(activity);
    await store.saveActivity(activity);
  }

  res.json({ inspection: inspections[idx], activity });
});

// Issue Notice / Alert Enforcement Authorities (with real SMTP dispatch when configured)
app.post('/api/inspections/:id/alert', requireAuth, requireRole('inspector', 'controller'), async (req, res) => {
  const idx = inspections.findIndex((i) => i.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Inspection not found' });
  }

  const insp = inspections[idx];
  const previousStatus = insp.enforcementStatus;
  const noticeNumber = `LM/NOT/${new Date().getFullYear()}/${Math.floor(100 + Math.random() * 900)}`;
  const issuedDate = new Date().toISOString();
  const replyDeadlineDate = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
  const recipientName =
    req.body?.recipientName || `Managing Director / Proprietor, ${insp.brandName}`;
  const recipientAddress =
    req.body?.recipientAddress || 'Corporate & Registered Manufacturing Premises';
  const recipientEmail =
    typeof req.body?.recipientEmail === 'string' && req.body.recipientEmail.trim()
      ? req.body.recipientEmail.trim()
      : undefined;

  if (recipientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
    return res.status(400).json({ error: 'Recipient email address is invalid.' });
  }

  let dispatchStatus: NonNullable<InspectionRecord['noticeDetails']>['dispatchStatus'] =
    'PENDING_EXTERNAL_DISPATCH';
  let emailDelivery:
    | { status: 'SENT'; messageId: string }
    | { status: 'NOT_CONFIGURED'; reason: string }
    | { status: 'FAILED'; reason: string };
  let emailMessageId: string | undefined;
  let emailError: string | undefined;

  if (!mailerService.isConfigured()) {
    emailDelivery = {
      status: 'NOT_CONFIGURED',
      reason: 'SMTP credentials are not configured on the server; notice recorded locally without email dispatch.',
    };
  } else if (!recipientEmail) {
    emailDelivery = {
      status: 'NOT_CONFIGURED',
      reason: 'No recipient email address supplied; notice recorded locally without SMTP email dispatch.',
    };
  } else {
    const violations = insp.declarations
      .filter((d) => d.status === 'NON_COMPLIANT' || d.status === 'WARNING')
      .map((d) => ({
        ruleCode: d.ruleCode,
        ruleTitle: d.ruleTitle,
        violationReason: d.violationReason,
      }));
    emailDelivery = await mailerService.sendNoticeEmail({
      to: recipientEmail,
      noticeNumber,
      productName: insp.productName,
      brandName: insp.brandName,
      recipientName,
      recipientAddress,
      compoundingAmountInr: Number(req.body?.compoundingAmount) || insp.potentialFineInr || 25000,
      replyDeadlineDate,
      violations,
      appUrl: process.env.APP_URL?.trim() || undefined,
    });
    if (emailDelivery.status === 'SENT') {
      dispatchStatus = 'SENT';
      emailMessageId = emailDelivery.messageId;
    } else if (emailDelivery.status === 'FAILED') {
      dispatchStatus = 'FAILED';
      emailError = emailDelivery.reason;
    }
  }

  if (emailDelivery.status === 'FAILED') {
    return res.status(502).json({
      success: false,
      error: `SMTP dispatch failed: ${emailDelivery.reason}`,
      emailDelivery,
    });
  }

  insp.enforcementStatus = 'NOTICE_ISSUED';
  insp.noticeDetails = {
    noticeNumber,
    issuedDate,
    recipientName,
    recipientAddress,
    recipientEmail,
    replyDeadlineDate,
    officerDesignation: req.authUser?.designation || 'Assistant Controller of Legal Metrology',
    dispatchStatus,
    emailMessageId,
    emailError,
  };

  inspections[idx] = insp;
  await store.updateInspection(insp);

  const activity: ActivityEvent = {
    id: `ACT-NOT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    type: 'NOTICE_ISSUED',
    timestamp: issuedDate,
    inspectionId: insp.id,
    productName: insp.productName,
    brandName: insp.brandName,
    actor: req.authUser?.name || insp.noticeDetails.officerDesignation,
    title: `Statutory Notice ${noticeNumber} ${dispatchStatus === 'SENT' ? 'Dispatched via SMTP' : 'Recorded'}`,
    description:
      dispatchStatus === 'SENT'
        ? `Statutory notice emailed to ${recipientEmail} (${recipientName})`
        : `Notice recorded locally (${emailDelivery.status}) for ${recipientName}`,
    previousStatus,
    newStatus: 'NOTICE_ISSUED',
    fineInr: req.body?.compoundingAmount || insp.potentialFineInr,
  };
  activities.unshift(activity);
  await store.saveActivity(activity);

  return res.json({
    success: true,
    message:
      emailDelivery.status === 'SENT'
        ? `Official Notice [${noticeNumber}] issued and emailed to ${recipientEmail}.`
        : `Notice [${noticeNumber}] recorded locally (${emailDelivery.reason}).`,
    emailDelivery,
    inspection: insp,
    activity,
  });
});

// Aggregate Statistics for dashboard
app.get('/api/stats', (req, res) => {
  const total = inspections.length;
  const compliant = inspections.filter((i) => i.verdict === 'COMPLIANT').length;
  const violations = inspections.filter((i) => i.verdict === 'SERIOUS_VIOLATION').length;
  const noticesIssued = inspections.filter((i) => i.enforcementStatus === 'NOTICE_ISSUED').length;
  const compounded = inspections.filter((i) => i.enforcementStatus === 'COMPOUNDED').length;
  const scored = inspections.filter((i) => typeof i.complianceScore === 'number');
  const avgScore =
    scored.length > 0
      ? Math.round(scored.reduce((acc, i) => acc + (i.complianceScore ?? 0), 0) / scored.length)
      : 0;
  const totalFines = inspections.reduce((acc, i) => acc + (i.potentialFineInr || 0), 0);

  const ruleViolationCounts: Record<string, number> = {};
  inspections.forEach((insp) => {
    insp.declarations.forEach((dec) => {
      if (dec.status === 'NON_COMPLIANT' || dec.status === 'WARNING') {
        ruleViolationCounts[dec.ruleCode] = (ruleViolationCounts[dec.ruleCode] || 0) + 1;
      }
    });
  });

  res.json({
    total,
    compliant,
    violations,
    noticesIssued,
    compounded,
    avgScore,
    totalFines,
    ruleViolationCounts,
    rulesVersion: activeRulesDataset.version,
  });
});

// ---------------- GS1 Registration & Declaration Alignment Engine ----------------

const GS1_MASTER_REGISTRY: Gs1RegisteredSpec[] = [
  {
    gtin: '8909876543210',
    gs1CompanyPrefix: '890987',
    gs1LicenseeName: 'Apex Confectionery India Ltd',
    gs1Country: 'India (GS1 Prefix 890)',
    isGs1India: true,
    gs1Status: 'ACTIVE_VERIFIED',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/08909876543210',
    registeredProductName: 'Nutri-Gold Wheat Crunch Cookies (200g)',
    registeredBrand: 'Apex Confectionery',
    registeredCategory: 'Food & Beverage',
    registeredNetQuantity: '200 g',
    registeredMrpInr: 40.0,
    registeredCountryOfOrigin: 'India',
    registeredManufacturerAddress: 'Survey No. 102/3, Okhla Phase III, New Delhi - 110020',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
  {
    gtin: '8901234567890',
    gs1CompanyPrefix: '890123',
    gs1LicenseeName: 'Swad Spices Pvt Ltd',
    gs1Country: 'India (GS1 Prefix 890)',
    isGs1India: true,
    gs1Status: 'ACTIVE_VERIFIED',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/08901234567890',
    registeredProductName: 'Royal Shahi Garam Masala (100g)',
    registeredBrand: 'Swad Spices',
    registeredCategory: 'Food & Beverage',
    registeredNetQuantity: '100 g',
    registeredMrpInr: 75.0,
    registeredCountryOfOrigin: 'India',
    registeredManufacturerAddress: 'Plot 44-B, Sanwer Road Industrial Area, Sector B, Indore - 452015',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
  {
    gtin: '8901234567891',
    gs1CompanyPrefix: '890123',
    gs1LicenseeName: 'Swad Spices Pvt Ltd',
    gs1Country: 'India (GS1 Prefix 890)',
    isGs1India: true,
    gs1Status: 'PROVISIONAL',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/08901234567891',
    registeredProductName: 'Royal Shahi Garam Masala (100g)',
    registeredBrand: 'Swad Spices',
    registeredCategory: 'Food & Beverage',
    registeredNetQuantity: '100 g',
    registeredMrpInr: 75.0,
    registeredCountryOfOrigin: 'India',
    registeredManufacturerAddress: 'Plot 44-B, Sanwer Road Industrial Area, Sector B, Indore - 452015',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
  {
    gtin: '6971234567895',
    gs1CompanyPrefix: '697123',
    gs1LicenseeName: 'Shenzhen Volt Electronics Co., Ltd.',
    gs1Country: 'China (GS1 Prefix 690-699)',
    isGs1India: false,
    gs1Status: 'ACTIVE_VERIFIED',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/06971234567895',
    registeredProductName: 'SuperFast 65W GaN Fast Charger',
    registeredBrand: 'VoltMax Tech',
    registeredCategory: 'Electronics',
    registeredNetQuantity: '1 N',
    registeredMrpInr: 1499.0,
    registeredCountryOfOrigin: 'China',
    registeredManufacturerAddress: 'Baoan District, Shenzhen, China · Importer: Apex Retail, Mumbai',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
  {
    gtin: '6971234567890',
    gs1CompanyPrefix: '697123',
    gs1LicenseeName: 'Shenzhen Volt Electronics Co., Ltd.',
    gs1Country: 'China (GS1 Prefix 690-699)',
    isGs1India: false,
    gs1Status: 'PROVISIONAL',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/06971234567890',
    registeredProductName: 'SuperFast 65W GaN Fast Charger',
    registeredBrand: 'VoltMax Tech',
    registeredCategory: 'Electronics',
    registeredNetQuantity: '1 N',
    registeredMrpInr: 1499.0,
    registeredCountryOfOrigin: 'China',
    registeredManufacturerAddress: 'Baoan District, Shenzhen, China · Importer: Apex Retail, Mumbai',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
  {
    gtin: '8906001234562',
    gs1CompanyPrefix: '890600',
    gs1LicenseeName: 'Aqua Pure Beverages Pvt Ltd',
    gs1Country: 'India (GS1 Prefix 890)',
    isGs1India: true,
    gs1Status: 'ACTIVE_VERIFIED',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/08906001234562',
    registeredProductName: 'Fresh Valley Packaged Drinking Water (1 L)',
    registeredBrand: 'Aqua Pure Beverages',
    registeredCategory: 'Food & Beverage',
    registeredNetQuantity: '1 L',
    registeredMrpInr: 20.0,
    registeredCountryOfOrigin: 'India',
    registeredManufacturerAddress: 'Sy No 44, Peenya 2nd Stage, Bangalore, KA - 560058',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
  {
    gtin: '8906001234567',
    gs1CompanyPrefix: '890600',
    gs1LicenseeName: 'Aqua Pure Beverages Pvt Ltd',
    gs1Country: 'India (GS1 Prefix 890)',
    isGs1India: true,
    gs1Status: 'PROVISIONAL',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/08906001234567',
    registeredProductName: 'Fresh Valley Packaged Drinking Water (1 L)',
    registeredBrand: 'Aqua Pure Beverages',
    registeredCategory: 'Food & Beverage',
    registeredNetQuantity: '1 L',
    registeredMrpInr: 20.0,
    registeredCountryOfOrigin: 'India',
    registeredManufacturerAddress: 'Sy No 44, Peenya 2nd Stage, Bangalore, KA - 560058',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
  {
    gtin: '8904567890123',
    gs1CompanyPrefix: '890456',
    gs1LicenseeName: 'Kesar Agro Industries',
    gs1Country: 'India (GS1 Prefix 890)',
    isGs1India: true,
    gs1Status: 'ACTIVE_VERIFIED',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/08904567890123',
    registeredProductName: 'Kesar Royal Super Red Chilli Powder (200g)',
    registeredBrand: 'Kesar Agro Industries',
    registeredCategory: 'Food & Beverage',
    registeredNetQuantity: '200 g',
    registeredMrpInr: 95.0,
    registeredCountryOfOrigin: 'India',
    registeredManufacturerAddress: 'Plot 12, RIICO Industrial Area, Jaipur - 302020',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
  {
    gtin: '8907890123456',
    gs1CompanyPrefix: '890789',
    gs1LicenseeName: 'Pristine Agro Organics',
    gs1Country: 'India (GS1 Prefix 890)',
    isGs1India: true,
    gs1Status: 'ACTIVE_VERIFIED',
    gs1DigitalLinkUrl: 'https://id.gs1.org/01/08907890123456',
    registeredProductName: 'Pristine Nature Pure Forest Raw Honey (500g)',
    registeredBrand: 'Pristine Agro Organics',
    registeredCategory: 'Food & Beverage',
    registeredNetQuantity: '500 g',
    registeredMrpInr: 350.0,
    registeredCountryOfOrigin: 'India',
    registeredManufacturerAddress: 'Selaqui Industrial Area, Dehradun - 248011',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
  },
];

function validateGs1Mod10(digits: string): {
  valid: boolean;
  expectedCheckDigit: number | null;
  actualCheckDigit: number | null;
} {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) {
    return { valid: false, expectedCheckDigit: null, actualCheckDigit: null };
  }
  const actual = parseInt(digits[digits.length - 1], 10);
  const body = digits.slice(0, -1);
  // Standard GS1 Mod-10: multiply rightmost body digit by 3, alternating 3 and 1 right-to-left
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const posFromRight = body.length - i;
    const digit = parseInt(body[i], 10);
    sum += digit * (posFromRight % 2 === 1 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return {
    valid: actual === expected,
    expectedCheckDigit: expected,
    actualCheckDigit: actual,
  };
}

function parseBarcodeOrQrPayload(rawInput: string): {
  extractedGtin: string;
  symbology: Gs1ValidationResult['symbology'];
  parsedQrMetadata?: Gs1ParsedMetadata;
} {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { extractedGtin: '', symbology: 'UNKNOWN' };
  }

  // 1. JSON QR payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed);
      const rawGtin = String(obj.gtin || obj.ean || obj.barcode || '').replace(/\D/g, '');
      const normalized = rawGtin.length === 14 && rawGtin.startsWith('0') ? rawGtin.slice(1) : rawGtin;
      return {
        extractedGtin: normalized,
        symbology: 'QR_STRUCTURED',
        parsedQrMetadata: {
          gtin: normalized || undefined,
          batch: obj.batch || obj.lot || undefined,
          expDate: obj.exp || obj.expDate || undefined,
          mfgDate: obj.mfg || obj.mfgDate || undefined,
          mrp: obj.mrp ? String(obj.mrp) : undefined,
        },
      };
    } catch {
      // fall through
    }
  }

  // 2. GS1 Digital Link URL: https://.../01/08909876543210/10/LOT1/17/270331
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('/01/')) {
    const gtinMatch = trimmed.match(/\/01\/(\d{8,14})/);
    const batchMatch = trimmed.match(/\/10\/([^/?#]+)/);
    const serialMatch = trimmed.match(/\/21\/([^/?#]+)/);
    const expMatch = trimmed.match(/\/17\/(\d{6})/);
    const mfgMatch = trimmed.match(/\/11\/(\d{6})/);
    const mrpQueryMatch = trimmed.match(/[?&](?:3922|mrp)=([0-9.]+)/i);

    let gtin = gtinMatch ? gtinMatch[1] : '';
    if (gtin.length === 14 && gtin.startsWith('0')) {
      gtin = gtin.slice(1);
    }
    return {
      extractedGtin: gtin,
      symbology: 'QR_GS1_DIGITAL_LINK',
      parsedQrMetadata: {
        gtin: gtin || undefined,
        batch: batchMatch ? decodeURIComponent(batchMatch[1]) : undefined,
        serial: serialMatch ? decodeURIComponent(serialMatch[1]) : undefined,
        expDate: expMatch ? expMatch[1] : undefined,
        mfgDate: mfgMatch ? mfgMatch[1] : undefined,
        mrp: mrpQueryMatch ? mrpQueryMatch[1] : undefined,
        digitalLinkUrl: trimmed,
      },
    };
  }

  // 3. GS1 Application Identifier bracket format: (01)08909876543210(10)APX09(17)270331(3922)40.00
  if (trimmed.includes('(01)')) {
    const gtinMatch = trimmed.match(/\(01\)(\d{8,14})/);
    const batchMatch = trimmed.match(/\(10\)([^(]+)/);
    const expMatch = trimmed.match(/\(17\)(\d{6})/);
    const mfgMatch = trimmed.match(/\(11\)(\d{6})/);
    const mrpMatch = trimmed.match(/\(392\d\)([0-9.]+)/);
    let gtin = gtinMatch ? gtinMatch[1] : '';
    if (gtin.length === 14 && gtin.startsWith('0')) {
      gtin = gtin.slice(1);
    }
    return {
      extractedGtin: gtin,
      symbology: 'QR_STRUCTURED',
      parsedQrMetadata: {
        gtin: gtin || undefined,
        batch: batchMatch ? batchMatch[1].trim() : undefined,
        expDate: expMatch ? expMatch[1] : undefined,
        mfgDate: mfgMatch ? mfgMatch[1] : undefined,
        mrp: mrpMatch ? mrpMatch[1] : undefined,
      },
    };
  }

  // 4. Plain numeric 1D Barcode (EAN-13, UPC-A, EAN-8, GTIN-14, or Code-128)
  const digitsOnly = trimmed.replace(/\s+/g, '');
  if (/^\d{13}$/.test(digitsOnly)) {
    return { extractedGtin: digitsOnly, symbology: 'EAN-13' };
  }
  if (/^\d{12}$/.test(digitsOnly)) {
    return { extractedGtin: digitsOnly, symbology: 'UPC-A' };
  }
  if (/^\d{8}$/.test(digitsOnly)) {
    return { extractedGtin: digitsOnly, symbology: 'EAN-8' };
  }
  if (/^\d{14}$/.test(digitsOnly)) {
    return {
      extractedGtin: digitsOnly.startsWith('0') ? digitsOnly.slice(1) : digitsOnly,
      symbology: 'GTIN-14',
    };
  }

  const anyDigits = trimmed.replace(/\D/g, '');
  return {
    extractedGtin: anyDigits || trimmed,
    symbology: anyDigits.length >= 8 ? 'CODE-128' : 'UNKNOWN',
  };
}

function findDeclarationText(insp: Partial<InspectionRecord>, ruleSubstring: string): string {
  const decl = (insp.declarations || []).find((d) =>
    d.ruleCode.toLowerCase().includes(ruleSubstring.toLowerCase())
  );
  return decl?.extractedText || '';
}

function compareInspectionWithGs1Spec(
  insp: Partial<InspectionRecord>,
  spec: Gs1RegisteredSpec
): Gs1FieldComparison[] {
  const comparisons: Gs1FieldComparison[] = [];

  // 1. Product Name
  const declaredName = (insp.productName || '').trim();
  const regNameClean = spec.registeredProductName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const decNameClean = declaredName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const nameMatches =
    Boolean(declaredName) &&
    (regNameClean.includes(decNameClean.slice(0, Math.min(10, decNameClean.length))) ||
      decNameClean.includes(regNameClean.slice(0, Math.min(10, regNameClean.length))));
  comparisons.push({
    field: 'Product Name',
    declaredValue: declaredName || '[Missing on Label]',
    registeredValue: spec.registeredProductName,
    status: !declaredName ? 'MISSING_ON_LABEL' : nameMatches ? 'MATCHED' : 'MISMATCH',
    note: !declaredName
      ? 'Product generic/commercial name not extracted.'
      : nameMatches
      ? 'Label commodity title matches GS1 product registration.'
      : 'Label product title diverges from registered GS1 master catalogue.',
  });

  // 2. Manufacturer / Brand
  const mfgDecl = findDeclarationText(insp, '6(1)(a)') || insp.brandName || '';
  const brandLower = (insp.brandName || '').toLowerCase();
  const mfgLower = mfgDecl.toLowerCase();
  const licenseeWords = spec.gs1LicenseeName
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 3 && !['india', 'limited', 'private', 'industries'].includes(w));
  const brandWords = spec.registeredBrand
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 3);
  const mfgMatched =
    licenseeWords.some((w) => mfgLower.includes(w) || brandLower.includes(w)) ||
    brandWords.some((w) => mfgLower.includes(w) || brandLower.includes(w));
  comparisons.push({
    field: 'Manufacturer / Brand',
    declaredValue: mfgDecl || '[Missing on Label]',
    registeredValue: `${spec.gs1LicenseeName} (Prefix ${spec.gs1CompanyPrefix})`,
    status: !mfgDecl ? 'MISSING_ON_LABEL' : mfgMatched ? 'MATCHED' : 'MISMATCH',
    note: mfgMatched
      ? 'Manufacturer/importer entity aligns with GS1 company prefix licensee.'
      : 'Declared manufacturer or brand does not match registered GS1 licensee.',
  });

  // 3. Net Quantity (Rule 6(1)(c) & Rule 12)
  const netQtyDecl = findDeclarationText(insp, '6(1)(c)');
  const isMissingNetQty = !netQtyDecl || netQtyDecl.includes('NOT DETECTED');
  const normDeclQty = netQtyDecl
    .toLowerCase()
    .replace(/net\s*(wt|weight|quantity|qty)[.: ]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const regQtyNorm = spec.registeredNetQuantity.toLowerCase().replace(/\s+/g, ' ').trim();
  const hasPluralIllegalUnit = /\b(gms|kgs|mls|ltrs)\b/i.test(netQtyDecl);
  const numericReg = regQtyNorm.match(/[\d.]+/)?.[0] || '';
  const numericDecl = normDeclQty.match(/[\d.]+/)?.[0] || '';
  const qtyMatched =
    !isMissingNetQty &&
    !hasPluralIllegalUnit &&
    numericReg === numericDecl &&
    (normDeclQty.replace(/\s/g, '') === regQtyNorm.replace(/\s/g, '') ||
      normDeclQty.includes(regQtyNorm));
  comparisons.push({
    field: 'Net Quantity',
    declaredValue: isMissingNetQty ? '[Missing on Label]' : netQtyDecl,
    registeredValue: spec.registeredNetQuantity,
    status: isMissingNetQty ? 'MISSING_ON_LABEL' : qtyMatched ? 'MATCHED' : 'MISMATCH',
    note: isMissingNetQty
      ? 'Net quantity declaration missing on scanned label.'
      : hasPluralIllegalUnit
      ? `Non-standard plural symbol detected in "${netQtyDecl}" vs registered SI unit "${spec.registeredNetQuantity}" (Rule 12 violation).`
      : qtyMatched
      ? 'Exact net quantity & SI unit match registered GS1 specification.'
      : `Declared net quantity "${normDeclQty}" does not match GS1 registered "${spec.registeredNetQuantity}".`,
  });

  // 4. MRP (Inclusive of Taxes) (Rule 6(1)(e))
  const mrpDecl = findDeclarationText(insp, '6(1)(e)');
  const isMissingMrp = !mrpDecl || mrpDecl.includes('NOT DETECTED');
  const extractedPrices = Array.from(mrpDecl.matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/gi)).map(
    (m) => parseFloat(m[1].replace(/,/g, ''))
  );
  const hasOverpriceSticker =
    extractedPrices.length > 1 && extractedPrices.some((p) => p !== spec.registeredMrpInr);
  const priceMatches =
    extractedPrices.length > 0 &&
    !hasOverpriceSticker &&
    extractedPrices.some((p) => Math.abs(p - spec.registeredMrpInr) < 0.01);
  comparisons.push({
    field: 'MRP (Inclusive of Taxes)',
    declaredValue: isMissingMrp ? '[Missing on Label]' : mrpDecl,
    registeredValue: `₹ ${spec.registeredMrpInr.toFixed(2)} (Incl. of all taxes)`,
    status: isMissingMrp ? 'MISSING_ON_LABEL' : priceMatches ? 'MATCHED' : 'MISMATCH',
    note: isMissingMrp
      ? 'Mandatory MRP declaration missing.'
      : hasOverpriceSticker
      ? `Overpricing sticker detected (${extractedPrices.map((p) => `₹${p}`).join(' / ')}) against registered ₹${spec.registeredMrpInr.toFixed(2)} (Rule 18(2) violation).`
      : priceMatches
      ? 'Label MRP matches GS1 registered maximum retail price.'
      : `Label MRP differs from registered GS1 price ₹${spec.registeredMrpInr.toFixed(2)}.`,
  });

  // 5. Country of Origin (Rule 6(1)(g))
  const originDecl = findDeclarationText(insp, '6(1)(g)');
  const isMissingOrigin = !originDecl || originDecl.includes('NOT DETECTED');
  const originLower = originDecl.toLowerCase();
  const regOriginLower = spec.registeredCountryOfOrigin.toLowerCase();
  const originMatched = !isMissingOrigin && originLower.includes(regOriginLower);
  comparisons.push({
    field: 'Country of Origin',
    declaredValue: isMissingOrigin ? '[Missing on Label]' : originDecl,
    registeredValue: spec.registeredCountryOfOrigin,
    status: isMissingOrigin ? 'MISSING_ON_LABEL' : originMatched ? 'MATCHED' : 'MISMATCH',
    note: isMissingOrigin
      ? 'Country of origin missing on package.'
      : originMatched
      ? 'Declared country of origin aligns with GS1 prefix allocation & spec.'
      : `Origin discrepancy: label declares "${originDecl}" whereas GS1 registry lists "${spec.registeredCountryOfOrigin}".`,
  });

  return comparisons;
}

// List all registered GS1 specs for scanner lookup / quick presets
app.get('/api/gs1/registry', (req, res) => {
  res.json({
    registry: GS1_MASTER_REGISTRY,
    totalCount: GS1_MASTER_REGISTRY.length,
  });
});

// Validate barcode or QR code GS1 registration and automatically verify declaration alignment against DB
app.post('/api/gs1/verify', async (req, res) => {
  try {
    const { rawCode, inspectionId, inspection } = req.body || {};
    if (!rawCode || !String(rawCode).trim()) {
      return res.status(400).json({ error: 'Barcode or QR payload is required for GS1 verification.' });
    }

    const parsed = parseBarcodeOrQrPayload(String(rawCode));
    const gtin = parsed.extractedGtin;
    const checksum = validateGs1Mod10(gtin);
    const gs1Geo = getGs1Country(gtin);

    // Query configured external GS1 API first; fall back transparently to sample catalog
    const externalLookup = await gs1Provider.lookupGtin(gtin);
    const padded13 = gtin.length === 12 ? `0${gtin}` : gtin;
    const sampleCatalogSpec = GS1_MASTER_REGISTRY.find(
      (item) => item.gtin === gtin || item.gtin === padded13
    );

    const registeredSpec =
      externalLookup.status === 'VERIFIED' ? externalLookup.spec : sampleCatalogSpec;
    const registrySource: Gs1ValidationResult['registrySource'] =
      externalLookup.status === 'VERIFIED'
        ? 'EXTERNAL_GS1_API'
        : sampleCatalogSpec
        ? 'SAMPLE_CATALOG'
        : 'NONE';
    const externalRegistryNote =
      externalLookup.status === 'VERIFIED'
        ? 'Verified live via configured GS1_API_URL.'
        : externalLookup.status === 'NOT_FOUND'
        ? 'External GS1 API queried; GTIN not found in external registry.'
        : externalLookup.reason;

    // Find matching inspection records in repository database
    const matchedRecords = inspections.filter(
      (i) => i.barcode === gtin || i.barcodeDetails?.code === gtin || i.barcode === padded13
    );
    const matchedInspectionIds = matchedRecords.map((i) => i.id);

    // Pick inspection record for declaration comparison (explicit payload > id lookup > first DB match)
    const targetInspection: Partial<InspectionRecord> | undefined =
      inspection && (inspection.productName || (inspection.declarations && inspection.declarations.length > 0))
        ? inspection
        : inspectionId
        ? inspections.find((i) => i.id === inspectionId)
        : matchedRecords[0];

    let comparisons: Gs1FieldComparison[] = [];
    if (registeredSpec && targetInspection) {
      comparisons = compareInspectionWithGs1Spec(targetInspection, registeredSpec);
    }

    const matchedCount = comparisons.filter((c) => c.status === 'MATCHED').length;
    const mismatchCount = comparisons.filter(
      (c) => c.status === 'MISMATCH' || c.status === 'MISSING_ON_LABEL'
    ).length;

    let alignmentStatus: Gs1ValidationResult['alignmentStatus'] = 'UNREGISTERED_GTIN';
    let alignmentScore = 0;
    let summary = '';

    if (!checksum.valid && parsed.symbology !== 'CODE-128' && parsed.symbology !== 'UNKNOWN') {
      if (registeredSpec) {
        alignmentStatus = 'INVALID_CHECKSUM';
        alignmentScore = comparisons.length > 0 ? Math.max(25, Math.round((matchedCount / comparisons.length) * 70)) : 40;
        summary = `GS1 Mod-10 check digit mismatch (printed ${checksum.actualCheckDigit}, expected ${checksum.expectedCheckDigit}). Reference catalog match found for ${registeredSpec.gs1LicenseeName}${
          mismatchCount > 0 ? ` with ${mismatchCount} declaration mismatch(es)` : ''
        }.`;
      } else {
        alignmentStatus = 'INVALID_CHECKSUM';
        alignmentScore = 0;
        summary = `Invalid GS1 check digit (printed ${checksum.actualCheckDigit ?? '?'}, expected ${checksum.expectedCheckDigit ?? '?'}). Possible counterfeit or misprinted GTIN.`;
      }
    } else if (!registeredSpec) {
      alignmentStatus = 'UNREGISTERED_GTIN';
      alignmentScore = matchedInspectionIds.length > 0 ? 45 : 15;
      summary = `GTIN ${gtin} (${gs1Geo.country}) has no entry in ${
        externalLookup.status === 'VERIFIED' || externalLookup.status === 'NOT_FOUND'
          ? 'external GS1 API or local reference catalog'
          : 'local reference catalog (external GS1 API ' + externalLookup.status.toLowerCase().replace(/_/g, ' ') + ')'
      }.`;
    } else if (comparisons.length === 0) {
      alignmentStatus = 'REGISTERED_NO_LABEL';
      alignmentScore = 100;
      summary = `${
        registrySource === 'EXTERNAL_GS1_API' ? 'Verified via external GS1 API' : 'Matched in sample reference catalog'
      } for ${registeredSpec.gs1LicenseeName} (${registeredSpec.registeredProductName}). Load or scan package label to cross-check declarations.`;
    } else if (mismatchCount > 0) {
      alignmentStatus = 'SPEC_MISMATCH';
      alignmentScore = Math.round((matchedCount / comparisons.length) * 100);
      const mismatchedNames = comparisons
        .filter((c) => c.status !== 'MATCHED')
        .map((c) => c.field)
        .join(', ');
      summary = `${
        registrySource === 'EXTERNAL_GS1_API' ? 'External GS1 API' : 'Sample reference catalog'
      } matched ${registeredSpec.gs1LicenseeName}, but ${mismatchCount} label declaration(s) diverge (${mismatchedNames}).`;
    } else {
      alignmentStatus = 'ALIGNED';
      alignmentScore = 100;
      summary = `${
        registrySource === 'EXTERNAL_GS1_API' ? 'Verified via external GS1 API' : 'Matched sample reference catalog'
      }: GS1 prefix ${registeredSpec.gs1CompanyPrefix} and all ${matchedCount} label declarations align.`;
    }

    const result: Gs1ValidationResult = {
      rawInput: String(rawCode).trim(),
      extractedGtin: gtin,
      symbology: parsed.symbology,
      parsedQrMetadata: parsed.parsedQrMetadata,
      checksumValid: checksum.valid,
      expectedCheckDigit: checksum.expectedCheckDigit,
      actualCheckDigit: checksum.actualCheckDigit,
      gs1Country: gs1Geo.country,
      isGs1India: gs1Geo.isIndia,
      registrationFound: Boolean(registeredSpec),
      registeredSpec,
      matchedInspectionIds,
      alignmentStatus,
      alignmentScore,
      comparisons,
      summary,
      verifiedAt: new Date().toISOString(),
      externalRegistryStatus: externalLookup.status,
      externalRegistryNote,
      registrySource,
    };

    return res.json({
      success: true,
      validation: result,
      matchedInspection: targetInspection || matchedRecords[0] || null,
    });
  } catch (err: any) {
    console.error('API /api/gs1/verify error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to verify GS1 registration.' });
  }
});

// Verify 15-digit Indian GSTIN via Mod-36 checksum & configured GST verification provider
app.post('/api/gst/verify', async (req, res) => {
  try {
    const { gstin, rawText, brandName, manufacturerText, fssaiLicense, inspectionId } =
      req.body || {};

    const linkedIdx = inspectionId
      ? inspections.findIndex((i) => i.id === inspectionId)
      : -1;
    const linked = linkedIdx >= 0 ? inspections[linkedIdx] : null;

    const result = await evaluateGstForInspection({
      rawText: rawText || linked?.rawText || null,
      gstinInput: gstin || null,
      brandName: brandName || linked?.brandName || null,
      manufacturerText:
        manufacturerText ||
        linked?.declarations.find((d) => d.ruleCode.includes('6(1)(a)'))?.extractedText ||
        null,
      fssaiLicense: fssaiLicense || linked?.fssaiLicense || null,
      provider: gstProvider,
    });

    if (linked && linkedIdx >= 0) {
      const updated: InspectionRecord = {
        ...linked,
        gstAnalysis: result,
      };
      inspections[linkedIdx] = updated;
      await store.updateInspection(updated);
    }

    const mappedReportStatus =
      result.verificationStatus === 'VERIFIED'
        ? 'VERIFIED_ACTIVE'
        : result.verificationStatus === 'VERIFIED_INACTIVE'
        ? 'VERIFIED_INACTIVE'
        : result.verificationStatus === 'NOT_PRINTED_ON_PACK_FACE'
        ? 'NOT_PRINTED_ON_PACK'
        : result.verificationStatus === 'INVALID_FORMAT' ||
          result.verificationStatus === 'INVALID_CHECKSUM'
        ? 'INVALID_FORMAT_OR_CHECKSUM'
        : 'UNVERIFIED_OFFLINE_OR_QUOTA';

    return res.json({
      success: true,
      verification: result,
      report: {
        gstin: result.gstin,
        status: mappedReportStatus,
        legalName: result.legalName || undefined,
        tradeName: result.tradeName || undefined,
        registrationStatus: result.registrationStatus || undefined,
        stateName: result.stateName,
        provider: result.provider || undefined,
        checkedAt: result.verifiedAt,
        detail: result.summary,
      },
    });
  } catch (err: any) {
    console.error('API /api/gst/verify error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to verify GSTIN.' });
  }
});

// Reset dataset
app.post('/api/seed-reset', requireAuth, requireRole('controller'), async (_req, res) => {
  inspections = SAMPLE_PACKAGES.map((s) => ({
    ...s.mockInspection,
    rulesVersionApplied: activeRulesDataset.version,
    rulesSyncedAtApplied: activeRulesDataset.lastSyncedAt,
  }));
  activities = buildSeededActivities(inspections);
  await store.resetSeedData(inspections, activities);
  res.json({ success: true, count: inspections.length });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use('/api', (err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
  const isPayloadTooLarge = err?.type === 'entity.too.large' || err?.status === 413;
  const isSyntaxErr = err instanceof SyntaxError && 'body' in err;
  const status = isPayloadTooLarge ? 413 : isSyntaxErr ? 400 : typeof err?.status === 'number' ? err.status : 500;
  const message = isPayloadTooLarge
    ? 'Uploaded image or payload exceeds server request limit. Please retry with a smaller or compressed image.'
    : isSyntaxErr
    ? 'Malformed JSON request body.'
    : err?.message || 'Internal API error.';

  if (req.path === '/scan') {
    return res.status(status).json({
      status: 'ANALYSIS_FAILED',
      reason: message,
      error: message,
    });
  }
  return res.status(status).json({ error: message });
});

  return app;
}

// Mount Vite middleware in dev or serve static files in production
export async function startServer() {
  const app = createApp();
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
    app.get('*', (req, res) => {
      res.sendFile('dist/index.html', { root: '.' });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Legal Metrology Compliance Inspector server running on http://0.0.0.0:${PORT} [GEMINI_MODEL=${
        process.env.GEMINI_MODEL || DEFAULT_GEMINI_VISION_MODEL
      }]`
    );
  });
}

if (!process.env.VITEST && !process.env.VERCEL && !process.env.VERCEL_ENV) {
  startServer();
}
