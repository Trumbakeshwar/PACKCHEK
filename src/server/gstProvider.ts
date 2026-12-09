import { GstVerificationResult } from '../types/metrology.ts';
import {
  doesLegalNameMatchBrand,
  extractGstinCandidates,
  extractGstinFromText,
  validateGstinChecksum,
  validateGstinSyntax,
  type GstinSyntaxResult,
} from '../utils/gstValidator.ts';
import { isSafeExternalHttpUrl } from '../utils/scanEngine.ts';

export { extractGstinCandidates };

export type GstExternalLookupResult =
  | {
      status: 'VERIFIED';
      legalName: string;
      tradeName?: string | null;
      registrationStatus: string;
      taxpayerType?: string | null;
      stateName?: string | null;
      provider?: string | null;
      cached?: boolean;
    }
  | { status: 'NOT_FOUND'; reason?: string }
  | { status: 'NOT_CONFIGURED'; reason: string }
  | { status: 'ERROR'; reason: string };

export interface GstProviderConfigSummary {
  configured: boolean;
  ready: boolean;
  issue?: string;
}

export interface GstVerificationProvider {
  isConfigured(): boolean;
  getConfigSummary?(): GstProviderConfigSummary;
  verifyGstin(gstin: string): Promise<GstExternalLookupResult>;
}

function sanitizeEnvValue(val?: string | null): string | null {
  if (val == null) return null;
  const cleaned = val.trim().replace(/^["']+|["']+$/g, '').trim();
  return cleaned || null;
}

function buildGstValidationTarget(rawTemplate: string): {
  validationUrl: string;
  hasBracesInHost: boolean;
} {
  const validationUrl = rawTemplate
    .replace(/\{gstin\}|:gstin\b/gi, '27AAACA5603Q1ZI')
    .replace(/\{apiKey\}|\{api_key\}|\{key\}/gi, 'REDACTED_KEY');
  let hasBracesInHost = false;
  try {
    const parsed = new URL(validationUrl);
    hasBracesInHost = /[{}]/.test(parsed.hostname) || /[{}]/.test(rawTemplate.split('/')[2] || '');
  } catch {
    hasBracesInHost = false;
  }
  return { validationUrl, hasBracesInHost };
}

function buildGstRequestEndpoint(rawTemplate: string, cleanGstin: string, apiKey: string): string {
  const hasGstinPlaceholder = /\{gstin\}|:gstin\b/i.test(rawTemplate);
  const withSubstitutions = rawTemplate
    .replace(/\{apiKey\}|\{api_key\}|\{key\}/gi, encodeURIComponent(apiKey))
    .replace(/\{gstin\}|:gstin\b/gi, encodeURIComponent(cleanGstin));

  if (hasGstinPlaceholder) {
    return withSubstitutions;
  }

  const parsed = new URL(withSubstitutions);
  if (parsed.searchParams.has('gstin') || parsed.pathname.toLowerCase().endsWith('/lookup')) {
    parsed.searchParams.set('gstin', cleanGstin);
    return parsed.toString();
  }
  return `${withSubstitutions.replace(/\/+$/, '')}/gstin/${encodeURIComponent(cleanGstin)}`;
}

function redactSecretFromMessage(message: string, secret: string | null): string {
  if (!secret) return message;
  return message.split(secret).join('[REDACTED]');
}

export interface GstVerificationReport {
  gstin: string | null;
  status:
    | 'VERIFIED_ACTIVE'
    | 'VERIFIED_INACTIVE'
    | 'INVALID_FORMAT_OR_CHECKSUM'
    | 'NOT_PRINTED_ON_PACK'
    | 'UNVERIFIED_OFFLINE_OR_QUOTA';
  legalName?: string;
  tradeName?: string;
  registrationStatus?: string;
  stateName?: string | null;
  provider?: string;
  checkedAt: string;
  detail: string;
}

interface ProviderCacheEntry {
  expiresAt: number;
  lookup: GstExternalLookupResult;
}

interface ReportCacheEntry {
  expiresAt: number;
  report: GstVerificationReport;
}

const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours
const providerCache = new Map<string, ProviderCacheEntry>();
const gstReportCache = new Map<string, ReportCacheEntry>();

export function clearGstCache(): void {
  providerCache.clear();
  gstReportCache.clear();
}

function isInactiveGstStatus(regStatus: string | null | undefined): boolean {
  if (!regStatus) return false;
  const upper = regStatus.toUpperCase();
  if (upper.includes('INACT')) return true;
  return /(?:CANCEL|SUSPEND|DEREG|REVOK|CLOSED)/.test(upper);
}

export class HttpGstVerificationProvider implements GstVerificationProvider {
  private explicitApiUrl: string | null | undefined;
  private explicitApiKey: string | null | undefined;

  constructor(apiUrl?: string | null, apiKey?: string | null) {
    this.explicitApiUrl = apiUrl === undefined ? undefined : sanitizeEnvValue(apiUrl);
    this.explicitApiKey = apiKey === undefined ? undefined : sanitizeEnvValue(apiKey);
  }

  private resolveCredentials(): {
    apiUrl: string | null;
    apiKey: string | null;
    swappedUrlAndKey: boolean;
  } {
    let apiUrl: string | null;
    if (this.explicitApiUrl !== undefined) {
      apiUrl = this.explicitApiUrl;
    } else {
      const primaryUrl = sanitizeEnvValue(process.env.GST_API_URL);
      const lookupUrl = sanitizeEnvValue(process.env.GST_LOOKUP_API_URL);
      if (primaryUrl && lookupUrl) {
        const primaryCheck = isSafeExternalHttpUrl(
          buildGstValidationTarget(primaryUrl).validationUrl,
          'GST API URL'
        );
        const lookupCheck = isSafeExternalHttpUrl(
          buildGstValidationTarget(lookupUrl).validationUrl,
          'GST API URL'
        );
        apiUrl = !primaryCheck.safe && lookupCheck.safe ? lookupUrl : primaryUrl;
      } else {
        apiUrl = primaryUrl ?? lookupUrl;
      }
    }

    const apiKey =
      this.explicitApiKey !== undefined
        ? this.explicitApiKey
        : sanitizeEnvValue(process.env.GST_API_KEY) ?? sanitizeEnvValue(process.env.GST_LOOKUP_API_KEY);

    const swappedUrlAndKey = Boolean(
      apiUrl &&
        apiKey &&
        !/^https?:\/\//i.test(apiUrl) &&
        /^https?:\/\//i.test(apiKey)
    );

    return { apiUrl, apiKey, swappedUrlAndKey };
  }

  isConfigured(): boolean {
    const { apiUrl, apiKey } = this.resolveCredentials();
    return Boolean(apiUrl && apiKey);
  }

  getConfigSummary(): GstProviderConfigSummary {
    const { apiUrl, apiKey, swappedUrlAndKey } = this.resolveCredentials();
    if (!apiUrl && !apiKey) {
      return {
        configured: false,
        ready: false,
        issue: 'GST_API_URL and GST_API_KEY are not configured.',
      };
    }
    if (!apiUrl) {
      return {
        configured: false,
        ready: false,
        issue: 'GST_API_URL (or GST_LOOKUP_API_URL) is missing.',
      };
    }
    if (!apiKey) {
      return {
        configured: false,
        ready: false,
        issue: 'GST_API_KEY (or GST_LOOKUP_API_KEY) is missing.',
      };
    }

    const { validationUrl, hasBracesInHost } = buildGstValidationTarget(apiUrl);
    if (hasBracesInHost) {
      return {
        configured: true,
        ready: false,
        issue: 'GST API URL hostname must not contain template placeholders.',
      };
    }
    const safety = isSafeExternalHttpUrl(validationUrl, 'GST API URL');
    if (!safety.safe) {
      const swapHint = swappedUrlAndKey
        ? ' GST_API_KEY looks like an HTTP(S) URL—check that GST_API_URL and GST_API_KEY are not swapped.'
        : '';
      return {
        configured: true,
        ready: false,
        issue: `${safety.reason}${swapHint}`,
      };
    }

    return {
      configured: true,
      ready: true,
    };
  }

  async verifyGstin(gstin: string): Promise<GstExternalLookupResult> {
    const { apiUrl, apiKey, swappedUrlAndKey } = this.resolveCredentials();
    if (!apiUrl || !apiKey) {
      return {
        status: 'NOT_CONFIGURED',
        reason:
          'External GSTIN portal API is not configured (missing GST_API_URL / GST_LOOKUP_API_URL or API key).',
      };
    }

    const { validationUrl, hasBracesInHost } = buildGstValidationTarget(apiUrl);
    if (hasBracesInHost) {
      return {
        status: 'ERROR',
        reason:
          'Configured GST_API_URL rejected by SSRF guard: GST API URL hostname must not contain template placeholders.',
      };
    }

    const safety = isSafeExternalHttpUrl(validationUrl, 'GST API URL');
    if (!safety.safe) {
      const swapHint = swappedUrlAndKey
        ? ' (GST_API_KEY appears to contain a URL—verify GST_API_URL and GST_API_KEY are not swapped)'
        : '';
      return {
        status: 'ERROR',
        reason: `Configured GST_API_URL rejected by SSRF guard: ${safety.reason}${swapHint}`,
      };
    }

    const cleanGstin = gstin.trim().toUpperCase();
    const parsedBase = new URL(validationUrl);
    const cacheKey = `${parsedBase.host}|${cleanGstin}`;
    const cached = providerCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.lookup.status === 'VERIFIED') {
      return {
        ...cached.lookup,
        cached: true,
      };
    }

    const endpoint = buildGstRequestEndpoint(apiUrl, cleanGstin, apiKey);

    try {
      const resp = await fetch(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'x-api-key': apiKey,
        },
        signal: AbortSignal.timeout(6000),
      });

      if (resp.status === 404) {
        return { status: 'NOT_FOUND', reason: `GSTIN ${cleanGstin} not found in GST registry.` };
      }
      if (!resp.ok) {
        return {
          status: 'ERROR',
          reason: `External GST verification API returned HTTP ${resp.status}.`,
        };
      }

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          status: 'ERROR',
          reason: `External GST API returned non-JSON content-type (${contentType || 'unknown'}).`,
        };
      }

      const payload = (await resp.json()) as {
        legalName?: string;
        lgnm?: string;
        tradeName?: string;
        tradeNam?: string;
        status?: string;
        sts?: string;
        gstinStatus?: string;
        registrationStatus?: string;
        taxpayerType?: string;
        dty?: string;
        stateName?: string;
        data?: {
          lgnm?: string;
          tradeNam?: string;
          sts?: string;
          dty?: string;
        };
      };

      const inner = payload.data || {};
      const legalName = payload.legalName || payload.lgnm || inner.lgnm || '';
      const regStatus = (
        payload.registrationStatus ||
        payload.status ||
        payload.sts ||
        payload.gstinStatus ||
        inner.sts ||
        'Active'
      ).trim();

      if (!legalName.trim() && regStatus.toUpperCase() === 'UNKNOWN') {
        return {
          status: 'NOT_FOUND',
          reason: 'External GST API response did not include a registered legal entity name.',
        };
      }

      const result: GstExternalLookupResult = {
        status: 'VERIFIED',
        legalName: legalName.trim() || 'Registered Taxpayer',
        tradeName: (payload.tradeName || payload.tradeNam || inner.tradeNam || '').trim() || null,
        registrationStatus: regStatus,
        taxpayerType: (payload.taxpayerType || payload.dty || inner.dty || '').trim() || null,
        stateName: payload.stateName?.trim() || null,
        provider: parsedBase.hostname,
      };

      providerCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        lookup: result,
      });

      return result;
    } catch (err: any) {
      return {
        status: 'ERROR',
        reason: redactSecretFromMessage(
          err?.message || 'Failed to contact external GST verification API.',
          apiKey
        ),
      };
    }
  }
}

export async function evaluateGstForInspection(params: {
  rawText?: string | null;
  gstinInput?: string | null;
  brandName?: string | null;
  manufacturerText?: string | null;
  fssaiLicense?: string | null;
  provider: GstVerificationProvider;
}): Promise<GstVerificationResult> {
  const { rawText, gstinInput, brandName, manufacturerText, fssaiLicense, provider } = params;
  const verifiedAt = new Date().toISOString();

  const candidateGstin =
    (gstinInput && gstinInput.trim()) || extractGstinFromText(rawText) || null;

  if (!candidateGstin) {
    const fssaiNote = fssaiLicense
      ? `Not printed on visible pack face (FSSAI Lic. No. ${fssaiLicense} detected instead; retail food packs require FSSAI license under FSS Regulations while GSTIN is typically printed on tax invoices or outer cartons).`
      : 'Not printed on visible pack face (GSTIN is typically shown on GST tax invoices or outer transport cartons rather than retail consumer panels).';

    return {
      detectedOnLabel: false,
      gstin: null,
      checksumValid: false,
      stateCode: null,
      stateName: null,
      pan: null,
      entityType: null,
      verificationStatus: 'NOT_PRINTED_ON_PACK_FACE',
      providerStatus: provider.isConfigured() ? 'NOT_FOUND' : 'NOT_CONFIGURED',
      legalName: null,
      tradeName: null,
      registrationStatus: null,
      taxpayerType: null,
      legalNameMatchesBrand: null,
      summary: fssaiNote,
      verifiedAt,
    };
  }

  const check = validateGstinChecksum(candidateGstin);
  const normalizedGstin = check.normalizedGtinInput;

  if (!check.validFormat) {
    return {
      detectedOnLabel: true,
      gstin: normalizedGstin,
      checksumValid: false,
      stateCode: check.stateCode,
      stateName: check.stateName,
      pan: check.pan,
      entityType: check.entityType,
      verificationStatus: 'INVALID_FORMAT',
      providerStatus: provider.isConfigured() ? 'NOT_FOUND' : 'NOT_CONFIGURED',
      summary: `Extracted GSTIN candidate "${normalizedGstin}" does not match the 15-character Indian GSTIN structure or state code.`,
      verifiedAt,
    };
  }

  if (!check.checksumValid) {
    return {
      detectedOnLabel: true,
      gstin: normalizedGstin,
      checksumValid: false,
      stateCode: check.stateCode,
      stateName: check.stateName,
      pan: check.pan,
      entityType: check.entityType,
      verificationStatus: 'INVALID_CHECKSUM',
      providerStatus: provider.isConfigured() ? 'NOT_FOUND' : 'NOT_CONFIGURED',
      summary: `GSTIN ${normalizedGstin} (${check.stateName}) failed Mod-36 check digit verification (printed '${check.actualCheckDigit}', expected '${check.expectedCheckDigit}').`,
      verifiedAt,
    };
  }

  const external = await provider.verifyGstin(normalizedGstin);
  const brandTarget = [brandName, manufacturerText].filter(Boolean).join(' ');

  if (external.status === 'VERIFIED') {
    const matches = doesLegalNameMatchBrand(external.tradeName || external.legalName, brandTarget);
    const inactive = isInactiveGstStatus(external.registrationStatus);
    return {
      detectedOnLabel: true,
      gstin: normalizedGstin,
      checksumValid: true,
      stateCode: check.stateCode,
      stateName: external.stateName || check.stateName,
      pan: check.pan,
      entityType: check.entityType,
      verificationStatus: inactive ? 'VERIFIED_INACTIVE' : 'VERIFIED',
      providerStatus: 'VERIFIED',
      legalName: external.legalName,
      tradeName: external.tradeName || null,
      registrationStatus: external.registrationStatus,
      taxpayerType: external.taxpayerType || check.entityType,
      legalNameMatchesBrand: matches,
      provider: external.provider || null,
      cached: Boolean(external.cached),
      summary: inactive
        ? `WARNING: GSTIN ${normalizedGstin} is ${external.registrationStatus} in GST registry (${external.legalName}, ${external.stateName || check.stateName}).`
        : `GSTIN ${normalizedGstin} verified (${external.registrationStatus}): ${external.legalName} (${external.stateName || check.stateName}).`,
      verifiedAt,
    };
  }

  const offlineReason =
    external.status === 'NOT_FOUND'
      ? `External GST registry returned not-found for ${normalizedGstin}.`
      : external.reason;

  return {
    detectedOnLabel: true,
    gstin: normalizedGstin,
    checksumValid: true,
    stateCode: check.stateCode,
    stateName: check.stateName,
    pan: check.pan,
    entityType: check.entityType,
    verificationStatus: 'ACTIVE_CHECKSUM_ONLY',
    providerStatus:
      external.status === 'ERROR'
        ? 'ERROR'
        : external.status === 'NOT_FOUND'
        ? 'NOT_FOUND'
        : 'NOT_CONFIGURED',
    legalName: null,
    tradeName: null,
    registrationStatus: 'Checksum Valid (Portal Lookup Offline)',
    taxpayerType: check.entityType,
    legalNameMatchesBrand: null,
    summary: `GSTIN ${normalizedGstin} passed Mod-36 checksum verification (${check.stateName} · ${check.entityType}, PAN ${check.pan}). ${offlineReason}`,
    verifiedAt,
  };
}

export async function verifyGstinForReport(params: {
  gstin?: string | null;
  ocrText?: string;
  hasFssaiOrPackContext?: boolean;
}): Promise<GstVerificationReport> {
  const nowIso = new Date().toISOString();
  const candidates = params.gstin
    ? [params.gstin.trim().toUpperCase()]
    : extractGstinCandidates(params.ocrText ?? '');

  if (candidates.length === 0) {
    return {
      gstin: null,
      status: 'NOT_PRINTED_ON_PACK',
      checkedAt: nowIso,
      detail: params.hasFssaiOrPackContext
        ? 'No GSTIN printed on visible pack face (retail consumer packs commonly list FSSAI license and barcode instead).'
        : 'No 15-character GSTIN found in extracted text or input.',
    };
  }

  const gstin = candidates[0];
  const syntax: GstinSyntaxResult = validateGstinSyntax(gstin);

  if (!syntax.isValidFormat || !syntax.isChecksumValid) {
    return {
      gstin: syntax.normalizedGtinInput || gstin,
      status: 'INVALID_FORMAT_OR_CHECKSUM',
      stateName: syntax.stateName,
      checkedAt: nowIso,
      detail: syntax.reason ?? 'Invalid GSTIN syntax or check digit.',
    };
  }

  const normalized = syntax.normalizedGtinInput;
  const cached = gstReportCache.get(normalized);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.report;
  }

  const lookupUrl =
    sanitizeEnvValue(process.env.GST_LOOKUP_API_URL) ?? sanitizeEnvValue(process.env.GST_API_URL);
  const apiKey =
    sanitizeEnvValue(process.env.GST_LOOKUP_API_KEY) ?? sanitizeEnvValue(process.env.GST_API_KEY);

  if (!lookupUrl || !apiKey) {
    return {
      gstin: normalized,
      status: 'UNVERIFIED_OFFLINE_OR_QUOTA',
      stateName: syntax.stateName,
      checkedAt: nowIso,
      detail:
        'Syntax and check digit are valid, but GST_LOOKUP_API_URL / GST_API_URL is not configured for live registry lookup.',
    };
  }

  const { validationUrl, hasBracesInHost } = buildGstValidationTarget(lookupUrl);
  const safety = hasBracesInHost
    ? { safe: false, reason: 'GST lookup URL hostname must not contain template placeholders.' }
    : isSafeExternalHttpUrl(validationUrl, 'GST lookup URL');
  if (!safety.safe) {
    return {
      gstin: normalized,
      status: 'UNVERIFIED_OFFLINE_OR_QUOTA',
      stateName: syntax.stateName,
      checkedAt: nowIso,
      detail: `Configured GST lookup URL rejected by SSRF guard (${safety.reason}); GSTIN syntax and checksum passed locally.`,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const hasGstinPlaceholder = /\{gstin\}|:gstin\b/i.test(lookupUrl);
    let endpoint = lookupUrl
      .replace(/\{apiKey\}|\{api_key\}|\{key\}/gi, encodeURIComponent(apiKey))
      .replace(/\{gstin\}|:gstin\b/gi, encodeURIComponent(normalized));
    const url = new URL(endpoint);
    if (!hasGstinPlaceholder) {
      url.searchParams.set('gstin', normalized);
      endpoint = url.toString();
    }

    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'x-api-key': apiKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        gstin: normalized,
        status: 'UNVERIFIED_OFFLINE_OR_QUOTA',
        stateName: syntax.stateName,
        checkedAt: nowIso,
        detail: `External GST lookup returned HTTP ${res.status}. Syntax and checksum passed locally.`,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        gstin: normalized,
        status: 'UNVERIFIED_OFFLINE_OR_QUOTA',
        stateName: syntax.stateName,
        checkedAt: nowIso,
        detail: `External GST lookup returned non-JSON content-type (${contentType || 'unknown'}). Syntax and checksum passed locally.`,
      };
    }

    const rawData = (await res.json()) as Record<string, unknown> & {
      data?: Record<string, unknown>;
    };
    const data = { ...(rawData.data ?? {}), ...rawData };
    const regStatus = String(
      data.sts ?? data.status ?? data.registrationStatus ?? data.gstinStatus ?? 'UNKNOWN'
    ).toUpperCase();
    const legalName = String(data.lgnm ?? data.legalName ?? '');
    const tradeName = String(data.tradeNam ?? data.tradeName ?? '');

    const isActive = regStatus.includes('ACT') && !isInactiveGstStatus(regStatus);
    const report: GstVerificationReport = {
      gstin: normalized,
      status: isActive ? 'VERIFIED_ACTIVE' : 'VERIFIED_INACTIVE',
      legalName: legalName || undefined,
      tradeName: tradeName || undefined,
      registrationStatus: regStatus,
      stateName: syntax.stateName,
      provider: url.hostname,
      checkedAt: nowIso,
      detail: legalName
        ? `${legalName} (${regStatus}, ${syntax.stateName ?? syntax.stateCode})`
        : `Registry status: ${regStatus} (${syntax.stateName ?? syntax.stateCode})`,
    };

    gstReportCache.set(normalized, { expiresAt: Date.now() + CACHE_TTL_MS, report });
    return report;
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : 'Network/timeout error';
    const message = redactSecretFromMessage(rawMessage, apiKey);
    return {
      gstin: normalized,
      status: 'UNVERIFIED_OFFLINE_OR_QUOTA',
      stateName: syntax.stateName,
      checkedAt: nowIso,
      detail: `Live GST lookup failed (${message}); GSTIN syntax and checksum passed locally.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}
