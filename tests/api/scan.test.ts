import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp, type GeminiClientLike } from '../../server.ts';

const SAMPLE_IMAGE_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const VALID_6_DECLARATIONS = [
  {
    id: 'dec-1',
    ruleCode: 'Rule 6(1)(a)',
    ruleTitle: 'Manufacturer / Packer / Importer',
    requiredByLaw: 'Name and complete postal address',
    extractedText: 'Manufactured by: Example Foods Pvt Ltd, Plot 12, Industrial Area, Pune 411001',
    isDetected: true,
    fontSizeMmEstimated: 2.2,
    minFontSizeRequiredMm: 2.0,
    legibilityScore: 95,
    boundingBox: null,
  },
  {
    id: 'dec-2',
    ruleCode: 'Rule 6(1)(b)',
    ruleTitle: 'Common / Generic Commodity Name',
    requiredByLaw: 'Generic commodity description',
    extractedText: 'Roasted Whole Wheat Crackers',
    isDetected: true,
    fontSizeMmEstimated: 2.5,
    minFontSizeRequiredMm: 2.0,
    legibilityScore: 96,
    boundingBox: null,
  },
  {
    id: 'dec-3',
    ruleCode: 'Rule 6(1)(c)',
    ruleTitle: 'Net Quantity (Standard SI Units)',
    requiredByLaw: 'Standard SI unit metric',
    extractedText: 'Net Weight: 200 g',
    isDetected: true,
    fontSizeMmEstimated: 4.2,
    minFontSizeRequiredMm: 4.0,
    legibilityScore: 98,
    boundingBox: null,
  },
  {
    id: 'dec-4',
    ruleCode: 'Rule 6(1)(d)',
    ruleTitle: 'Date of Manufacture / Packing / Import',
    requiredByLaw: 'Month and year of manufacture',
    extractedText: 'Mfd: 02/2026',
    isDetected: true,
    fontSizeMmEstimated: 2.1,
    minFontSizeRequiredMm: 2.0,
    legibilityScore: 92,
    boundingBox: null,
  },
  {
    id: 'dec-5',
    ruleCode: 'Rule 6(1)(e)',
    ruleTitle: 'Maximum Retail Price (MRP)',
    requiredByLaw: 'MRP inclusive of all taxes',
    extractedText: 'MRP ₹ 120.00 (Incl. of all taxes)',
    isDetected: true,
    fontSizeMmEstimated: 4.5,
    minFontSizeRequiredMm: 4.0,
    legibilityScore: 97,
    boundingBox: null,
  },
  {
    id: 'dec-6',
    ruleCode: 'Rule 6(1)(f)',
    ruleTitle: 'Consumer Care Details',
    requiredByLaw: 'Phone number and email',
    extractedText: 'Consumer Care: 1800-111-2222 | care@examplefoods.in',
    isDetected: true,
    fontSizeMmEstimated: 2.0,
    minFontSizeRequiredMm: 2.0,
    legibilityScore: 91,
    boundingBox: null,
  },
];

describe('POST /api/scan — Phase 1 Regression & Fallback Suite', () => {
  it('gracefully falls back to heuristic OCR inspection when GEMINI_API_KEY / aiClient is missing', async () => {
    const app = createApp({ aiClient: null, geminiModel: 'gemini-test-model' });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL, productNameHint: 'Test Pack' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.inspection).toBeDefined();
    expect(res.body.inspection.source).toBe('FALLBACK_HEURISTIC');
    expect(res.body.inspection.productName).toBe('Test Pack');
    expect(res.body.fallbackNotice).toMatch(/GEMINI_API_KEY/i);
  });

  it('gracefully falls back to heuristic OCR when Gemini API rejects (e.g. invalid API key or permission error)', async () => {
    const failingClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockRejectedValue(
          Object.assign(new Error('PERMISSION_DENIED: API key not valid'), { status: 403 })
        ),
      },
    };
    const app = createApp({ aiClient: failingClient, geminiModel: 'gemini-custom-v1' });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.inspection).toBeDefined();
    expect(res.body.inspection.source).toBe('FALLBACK_HEURISTIC');
    expect(res.body.fallbackNotice).toContain('API key is invalid');
  });

  it('gracefully falls back to heuristic OCR when Gemini times out', async () => {
    const slowClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn(
          () =>
            new Promise<{ text?: string | null }>((resolve) => {
              setTimeout(() => resolve({ text: '{}' }), 200);
            })
        ),
      },
    };
    const app = createApp({ aiClient: slowClient, scanTimeoutMs: 15 });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.inspection).toBeDefined();
    expect(res.body.inspection.source).toBe('FALLBACK_HEURISTIC');
    expect(res.body.fallbackNotice).toMatch(/timed out/i);
  });

  it('returns 422 ANALYSIS_FAILED for missing image or SSRF loopback URL', async () => {
    const mockClient: GeminiClientLike = {
      models: { generateContent: vi.fn() },
    };
    const app = createApp({ aiClient: mockClient });

    const missingRes = await request(app).post('/api/scan').send({});
    expect(missingRes.status).toBe(422);
    expect(missingRes.body.status).toBe('ANALYSIS_FAILED');

    const ssrfRes = await request(app)
      .post('/api/scan')
      .send({ image: 'http://127.0.0.1:8080/internal-label.png' });
    expect(ssrfRes.status).toBe(422);
    expect(ssrfRes.body.status).toBe('ANALYSIS_FAILED');
    expect(mockClient.models.generateContent).not.toHaveBeenCalled();
  });

  it('returns 422 ANALYSIS_FAILED when Gemini returns invalid JSON or fails Zod schema validation', async () => {
    const badJsonClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockResolvedValue({ text: 'not-valid-json {{' }),
      },
    };
    const appBadJson = createApp({ aiClient: badJsonClient });
    const res1 = await request(appBadJson)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });
    expect(res1.status).toBe(422);
    expect(res1.body.status).toBe('ANALYSIS_FAILED');
    expect(res1.body.inspection).toBeUndefined();

    const invalidSchemaClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify({
            // Missing required productName and declarations array
            confidence: 500, // Out of 0-100 range
          }),
        }),
      },
    };
    const appBadSchema = createApp({ aiClient: invalidSchemaClient });
    const res2 = await request(appBadSchema)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });
    expect(res2.status).toBe(422);
    expect(res2.body.status).toBe('ANALYSIS_FAILED');
    expect(res2.body.reason).toMatch(/schema validation/i);
  });

  it('forces INCOMPLETE verdict and null complianceScore when mandatory declarations are empty or missing', async () => {
    const emptyDeclsClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify({
            productName: 'Blurry Pouch',
            brandName: null,
            category: 'Food & Beverage',
            batchNumber: null,
            barcode: null,
            confidence: 42,
            declaredIngredients: [],
            aiSuggestions: ['Image resolution is too low on back panel'],
            declarations: [],
          }),
        }),
      },
    };
    const app = createApp({ aiClient: emptyDeclsClient, geminiModel: 'gemini-configured-model' });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });

    expect(res.status).toBe(200);
    expect(res.body.inspection.verdict).toBe('INCOMPLETE');
    expect(res.body.inspection.complianceScore).toBeNull();
    expect(res.body.inspection.packagingScore).toBeNull();
    expect(res.body.inspection.missingRequiredRules.length).toBe(6);
    expect(res.body.inspection.source).toBe('GEMINI');
    expect(res.body.inspection.modelName).toBe('gemini-configured-model');
    expect(res.body.inspection.analysedAt).toBeTruthy();
    expect(res.body.inspection.confidence).toBe(42);
    expect(res.body.inspection.barcode).toBeUndefined();
    expect(res.body.inspection.ingredientAnalysis.declaredIngredients).toEqual([]);
    expect(res.body.inspection.ingredientAnalysis.ingredientOnlyVerdict).toBe('UNVERIFIED');
  });

  it('passes configurable GEMINI_MODEL and deterministically checks rules separately from AI suggestions', async () => {
    const nonCompliantDeclarations = VALID_6_DECLARATIONS.map((d) =>
      d.ruleCode === 'Rule 6(1)(c)'
        ? { ...d, extractedText: 'Net Weight: 200 gms' } // Non-standard SI plural "gms" violates Rule 12
        : d
    );

    const generateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        productName: 'Whole Wheat Crackers',
        brandName: 'Example Foods',
        category: 'Food & Beverage',
        batchNumber: 'B-2026-01',
        barcode: null, // Must remain null/undefined, never fabricated
        confidence: 91,
        declaredIngredients: ['Whole Wheat Flour', 'Salt', 'Rhodamine B'],
        aiSuggestions: ['Consider increasing contrast on consumer care email'],
        declarations: nonCompliantDeclarations,
      }),
    });

    const app = createApp({
      aiClient: { models: { generateContent } },
      geminiModel: 'gemini-env-configured',
    });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });

    expect(res.status).toBe(200);
    expect(generateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gemini-env-configured',
      })
    );

    const insp = res.body.inspection;
    expect(insp.source).toBe('GEMINI');
    expect(insp.modelName).toBe('gemini-env-configured');
    expect(insp.barcode).toBeUndefined();
    expect(insp.aiSuggestions).toEqual(['Consider increasing contrast on consumer care email']);

    // Deterministic Rule 12 check catches "gms"
    const netQtyDecl = insp.declarations.find((d: any) => d.ruleCode === 'Rule 6(1)(c)');
    expect(netQtyDecl.status).toBe('NON_COMPLIANT');
    expect(netQtyDecl.violationReason).toMatch(/gms/i);

    // Deterministic ingredient check catches Rhodamine B
    expect(insp.ingredientAnalysis.hasIllegalOrBannedIngredient).toBe(true);
    expect(insp.ingredientAnalysis.ingredientOnlyVerdict).toBe('ILLEGAL');
    expect(insp.verdict).toBe('SERIOUS_VIOLATION');
    expect(typeof insp.complianceScore).toBe('number');
  });

  it('never fabricates declarations on low-res/empty-text fallback and returns explicit qualityStatus, sourceMode, and validationResult', async () => {
    const app = createApp({ aiClient: null });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL, ocrText: '  ' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.sourceMode).toBe('heuristic-fallback');
    expect(res.body.qualityStatus).toBe('low-res');
    expect(Array.isArray(res.body.qualityHints)).toBe(true);
    expect(res.body.qualityHints.length).toBeGreaterThan(0);
    expect(res.body.fallbackReason).toMatch(/GEMINI_API_KEY/i);
    expect(res.body.imageTelemetry).toEqual(
      expect.objectContaining({ width: 1, height: 1, mimeType: 'image/png' })
    );
    expect(res.body.validationResult).toEqual(
      expect.objectContaining({
        verdict: 'INCOMPLETE',
        complianceScore: null,
        verifiedFieldsCount: 0,
        missingFieldsCount: 6,
      })
    );
    // Must not fabricate fake MRP/Net Qty
    expect(
      res.body.inspection.declarations.every(
        (d: any) => d.isDetected === false && d.extractedText === null && d.status === 'NOT_VERIFIABLE'
      )
    ).toBe(true);
  });

  it('uses ocr-fallback on 429 rate limit when ocrText is present and tolerates noisy wrapper fields (1NR, Net Wt 709, Rs.)', async () => {
    const rateLimitedClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockRejectedValue(
          Object.assign(new Error('RESOURCE_EXHAUSTED: Quota exceeded'), { status: 429 })
        ),
      },
    };

    // Build a minimal 1280x720 PNG IHDR buffer (>12KB padded) so telemetry is HD
    const hdPng = Buffer.alloc(16000, 0);
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(hdPng, 0);
    hdPng.writeUInt32BE(1280, 16);
    hdPng.writeUInt32BE(720, 20);
    const hdDataUrl = `data:image/png;base64,${hdPng.toString('base64')}`;

    const app = createApp({ aiClient: rateLimitedClient, geminiModel: 'gemini-test' });
    const res = await request(app)
      .post('/api/scan')
      .send({
        image: hdDataUrl,
        ocrText: [
          'Instant Masala Noodles',
          'M.R.P. 1NR 14.00 (Incl. of all taxes)',
          'Net Wt: 709',
          'Pkd: 02/26 | Batch B2602',
          'Mfd by: Nestle India Ltd, Tahliwal, Una 174301',
          'Customer Care: 1800-103-1947 | wecare@in.nestle.com',
        ].join('\n'),
      });

    expect(res.status).toBe(200);
    expect(res.body.sourceMode).toBe('ocr-fallback');
    expect(res.body.qualityStatus).toBe('ok');
    expect(res.body.fallbackReason).toMatch(/429|rate limit/i);
    expect(res.body.rawText).toContain('1NR 14.00');
    expect(res.body.validationResult.verifiedFieldsCount).toBeGreaterThanOrEqual(6);
    expect(res.body.inspection.verdict).toBe('COMPLIANT');
  });

  it('flags blur-or-glare qualityStatus when opticalMetrics report foil glare or motion blur', async () => {
    const hdPng = Buffer.alloc(16000, 0);
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(hdPng, 0);
    hdPng.writeUInt32BE(1280, 16);
    hdPng.writeUInt32BE(720, 20);
    const hdDataUrl = `data:image/png;base64,${hdPng.toString('base64')}`;

    const app = createApp({ aiClient: null });
    const res = await request(app)
      .post('/api/scan')
      .send({
        image: hdDataUrl,
        opticalMetrics: { glarePercent: 34, sharpnessScore: 22, contrastStdDev: 14 },
      });

    expect(res.status).toBe(200);
    expect(res.body.qualityStatus).toBe('blur-or-glare');
    expect(res.body.qualityHints.some((h: string) => /glare/i.test(h))).toBe(true);
    expect(res.body.qualityHints.some((h: string) => /sharpness|steady/i.test(h))).toBe(true);
  });

  it('classifies a notebook OCR scan as Stationery & Books with empty/NOT_APPLICABLE ingredients and echoes frameFingerprint', async () => {
    const hdPng = Buffer.alloc(16000, 0);
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(hdPng, 0);
    hdPng.writeUInt32BE(1280, 16);
    hdPng.writeUInt32BE(720, 20);
    const hdDataUrl = `data:image/png;base64,${hdPng.toString('base64')}`;

    const app = createApp({ aiClient: null });
    const res = await request(app)
      .post('/api/scan')
      .send({
        image: hdDataUrl,
        frameFingerprint: 'abcd1234abcd1234',
        ocrText: [
          'Classmate Long Spiral Notebook 180 Pages',
          'Ruled Exercise Book · 29.7cm x 21.0cm',
          'M.R.P. ₹ 120.00 (Incl. of all taxes)',
          'Mfd: 01/2026',
          'Mfd by: ITC Limited Stationery Division, Chennai 600032',
        ].join('\n'),
      });

    expect(res.status).toBe(200);
    expect(res.body.frameFingerprint).toBe('abcd1234abcd1234');
    expect(res.body.inspection.category).toBe('Stationery & Books');
    expect(res.body.inspection.productName).toMatch(/Notebook/i);
    expect(res.body.inspection.ingredientAnalysis.ingredientOnlyVerdict).toBe('NOT_APPLICABLE');
    expect(res.body.inspection.ingredientAnalysis.declaredIngredients).toEqual([]);
  });

  it('overrides mistaken Food & Beverage category and strips hallucinated food ingredients when Vision inspects a notebook', async () => {
    const hallucinatingClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify({
            productName: 'Classmate Spiral Notebook 180 Pages',
            brandName: 'Classmate',
            category: 'Food & Beverage', // Mistaken food classification
            batchNumber: null,
            barcode: null,
            confidence: 88,
            rawText: 'Classmate Spiral Notebook 180 Pages\nM.R.P. Rs 120.00 (Incl. of all taxes)',
            declaredIngredients: ['Refined Wheat Flour', 'Palm Oil'], // Hallucinated food ingredients
            aiSuggestions: [],
            declarations: [
              {
                id: 'dec-2',
                ruleCode: 'Rule 6(1)(b)',
                ruleTitle: 'Common / Generic Commodity Name',
                requiredByLaw: 'Generic commodity description',
                extractedText: 'Spiral Notebook 180 Pages',
                isDetected: true,
                fontSizeMmEstimated: 2.5,
                minFontSizeRequiredMm: 2.0,
                legibilityScore: 95,
                boundingBox: null,
              },
              {
                id: 'dec-5',
                ruleCode: 'Rule 6(1)(e)',
                ruleTitle: 'Maximum Retail Price (MRP)',
                requiredByLaw: 'MRP inclusive of all taxes',
                extractedText: 'MRP ₹ 120.00 (Incl. of all taxes)',
                isDetected: true,
                fontSizeMmEstimated: 4.2,
                minFontSizeRequiredMm: 4.0,
                legibilityScore: 96,
                boundingBox: null,
              },
            ],
          }),
        }),
      },
    };

    const app = createApp({ aiClient: hallucinatingClient, geminiModel: 'gemini-test' });
    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });

    expect(res.status).toBe(200);
    expect(res.body.inspection.category).toBe('Stationery & Books');
    expect(res.body.inspection.ingredientAnalysis.ingredientOnlyVerdict).toBe('NOT_APPLICABLE');
    expect(res.body.inspection.ingredientAnalysis.declaredIngredients).toEqual([]);
  });

  it('retries HTTP 429 with exponential backoff and succeeds when Gemini recovers on attempt 3', async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 }))
      .mockRejectedValueOnce(Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 }))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          productName: 'Britannia Good Day Cashew Cookies',
          brandName: 'Britannia',
          category: 'General Merchandise', // Should be overridden to Food & Beverage because food evidence is present
          batchNumber: null,
          barcode: '8901063004139',
          confidence: 93,
          rawText:
            'INGREDIENTS: Refined Wheat Flour, Sugar, Butter, Cashew Nuts, Milk Solids, Soy Lecithin. NUTRITION INFORMATION: Energy 502 kcal. FSSAI Lic. No. 10015043001129. BRITANNIA INDUSTRIES LTD. feedback@britindia.com',
          declaredIngredients: ['Refined Wheat Flour', 'Sugar', 'Butter', 'Cashew Nuts', 'Milk Solids'],
          aiSuggestions: [],
          declarations: VALID_6_DECLARATIONS,
        }),
      });

    const app = createApp({
      aiClient: { models: { generateContent } },
      geminiModel: 'gemini-3.5-flash-lite',
      max429Retries: 3,
      retryBaseDelayMs: 5,
    });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });

    expect(res.status).toBe(200);
    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(res.body.visionStatus).toBe('OK');
    expect(res.body.inspection.source).toBe('GEMINI');
    // Mistaken General Merchandise overridden to Food & Beverage
    expect(res.body.inspection.category).toBe('Food & Beverage');
    expect(res.body.inspection.ingredientAnalysis.fssaiNumber).toBe('10015043001129');
    expect(res.body.inspection.ingredientAnalysis.detectedAllergens).toEqual(
      expect.arrayContaining(['Wheat / Gluten', 'Milk / Dairy', 'Soy / Soya', 'Tree Nuts'])
    );
    expect(res.body.inspection.gstAnalysis.verificationStatus).toBe('NOT_PRINTED_ON_PACK_FACE');
    expect(res.body.inspection.gstAnalysis.summary).toContain('10015043001129');
  });

  it('runs injected local OCR fallback on persistent 429 rate limit, sets RATE_LIMITED_VISION, classifies packaged food, and handles partial pack face', async () => {
    const rateLimitedClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockRejectedValue(
          Object.assign(new Error('RESOURCE_EXHAUSTED: Quota exceeded (retry in 2s)'), { status: 429 })
        ),
      },
    };

    const hdPng = Buffer.alloc(16000, 0);
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(hdPng, 0);
    hdPng.writeUInt32BE(1280, 16);
    hdPng.writeUInt32BE(720, 20);
    const hdDataUrl = `data:image/png;base64,${hdPng.toString('base64')}`;

    const mockLocalOcr = vi.fn(async () => ({
      text: [
        'BRITANNIA GOOD DAY CASHEW COOKIES',
        'INGREDIENTS: Refined Wheat Flour (Maida), Sugar, Butter, Cashew Nuts, Milk Solids, Emulsifiers (Soy Lecithin)',
        'NUTRITION INFORMATION: Energy 502 kcal, Protein 6.8g',
        'Net Weight: 400g',
        'BRITANNIA INDUSTRIES LTD., 5/1A Hungerford Street, Kolkata - 700017',
        'Lic. No. 10015043001129',
        'Consumer Care: 1800-425-4449 | feedback@britindia.com',
      ].join('\n'),
      confidence: 84,
      engine: 'injected-ocr' as const,
    }));

    const app = createApp({
      aiClient: rateLimitedClient,
      geminiModel: 'gemini-3.5-flash-lite',
      max429Retries: 1,
      retryBaseDelayMs: 2,
      ocrExtractor: mockLocalOcr,
    });

    const res = await request(app)
      .post('/api/scan')
      .send({
        image: hdDataUrl,
        clientBarcode: '8901063004139',
      });

    expect(res.status).toBe(200);
    expect(mockLocalOcr).toHaveBeenCalledTimes(1);
    expect(res.body.visionStatus).toBe('RATE_LIMITED_VISION');
    expect(typeof res.body.retryAfterMs).toBe('number');
    expect(res.body.sourceMode).toBe('ocr-fallback');
    expect(res.body.inspection.category).toBe('Food & Beverage');
    expect(res.body.inspection.barcode).toBe('8901063004139');
    expect(res.body.inspection.fssaiLicense).toBe('10015043001129');
    expect(res.body.inspection.fssaiValid).toBe(true);
    expect(res.body.inspection.gstAnalysis.verificationStatus).toBe('NOT_PRINTED_ON_PACK_FACE');
    expect(res.body.inspection.gstAnalysis.summary).toContain('10015043001129');
    // Partial-panel missing declaration (MRP not on this face) gives descriptive note
    const mrpDecl = res.body.inspection.declarations.find((d: any) => d.ruleCode === 'Rule 6(1)(e)');
    expect(mrpDecl.violationReason).toMatch(/not visible on this scanned pack face/i);
  });

  it('accepts .avif image data URL uploads and populates imageTelemetry', async () => {
    const avifBuf = Buffer.alloc(64, 0);
    avifBuf.writeUInt32BE(24, 0);
    avifBuf.write('ftyp', 4, 'ascii');
    avifBuf.write('avif', 8, 'ascii');
    avifBuf.write('mif1', 16, 'ascii');
    avifBuf.write('avif', 20, 'ascii');
    avifBuf.writeUInt32BE(20, 24);
    avifBuf.write('ispe', 28, 'ascii');
    avifBuf.writeUInt32BE(960, 36);
    avifBuf.writeUInt32BE(1280, 40);

    const avifDataUrl = `data:image/avif;base64,${avifBuf.toString('base64')}`;
    const app = createApp({ aiClient: null });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: avifDataUrl });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.imageTelemetry).toEqual(
      expect.objectContaining({
        mimeType: 'image/avif',
        width: 960,
        height: 1280,
      })
    );
  });

  it('recovers automatically to the next active Vision model when the primary model returns 404 NOT_FOUND', async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('NOT_FOUND: This model is no longer available'), { status: 404 })
      )
      .mockResolvedValueOnce({
        text: JSON.stringify({
          productName: 'Britannia Good Day Cashew Cookies',
          brandName: 'Britannia',
          category: 'Food & Beverage',
          batchNumber: 'GD-26',
          barcode: '8901063004139',
          confidence: 94,
          rawText: 'BRITANNIA GOOD DAY CASHEW COOKIES Net Weight: 400g',
          declaredIngredients: ['Refined Wheat Flour', 'Sugar', 'Butter'],
          aiSuggestions: [],
          declarations: VALID_6_DECLARATIONS,
        }),
      });

    const app = createApp({
      aiClient: { models: { generateContent } },
      geminiModel: 'gemini-3.5-flash-lite',
    });

    const res = await request(app)
      .post('/api/scan')
      .send({ image: SAMPLE_IMAGE_DATA_URL });

    expect(res.status).toBe(200);
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(generateContent.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(generateContent.mock.calls[1][0].model).toBe('gemini-4-hydrogen');
    expect(res.body.inspection.source).toBe('GEMINI');
    expect(res.body.inspection.modelName).toBe('gemini-4-hydrogen');
  });
});
