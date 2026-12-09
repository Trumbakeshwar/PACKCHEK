import { Gs1RegisteredSpec } from '../types/metrology.ts';
import { isSafeExternalHttpUrl } from '../utils/scanEngine.ts';

export type Gs1ExternalLookupResult =
  | { status: 'VERIFIED'; spec: Gs1RegisteredSpec }
  | { status: 'NOT_FOUND' }
  | { status: 'NOT_CONFIGURED'; reason: string }
  | { status: 'ERROR'; reason: string };

export interface ProviderConfigSummary {
  configured: boolean;
  ready: boolean;
  issue?: string;
}

export interface Gs1RegistryProvider {
  isConfigured(): boolean;
  getConfigSummary?(): ProviderConfigSummary;
  lookupGtin(gtin: string): Promise<Gs1ExternalLookupResult>;
}

function sanitizeEnvValue(val?: string | null): string | null {
  if (val == null) return null;
  const cleaned = val.trim().replace(/^["']+|["']+$/g, '').trim();
  return cleaned || null;
}

export class HttpGs1RegistryProvider implements Gs1RegistryProvider {
  private apiUrl: string | null;
  private apiKey: string | null;

  constructor(apiUrl?: string | null, apiKey?: string | null) {
    this.apiUrl = sanitizeEnvValue(apiUrl ?? process.env.GS1_API_URL);
    this.apiKey = sanitizeEnvValue(apiKey ?? process.env.GS1_API_KEY);
  }

  isConfigured(): boolean {
    return Boolean(this.apiUrl && this.apiKey);
  }

  getConfigSummary(): ProviderConfigSummary {
    if (!this.apiUrl && !this.apiKey) {
      return {
        configured: false,
        ready: false,
        issue: 'GS1_API_URL and GS1_API_KEY are not configured.',
      };
    }
    if (!this.apiUrl) {
      return {
        configured: false,
        ready: false,
        issue: 'GS1_API_URL is missing.',
      };
    }
    if (!this.apiKey) {
      return {
        configured: false,
        ready: false,
        issue: 'GS1_API_KEY is missing.',
      };
    }
    const safety = isSafeExternalHttpUrl(this.apiUrl, 'GS1 API URL');
    if (!safety.safe) {
      return {
        configured: true,
        ready: false,
        issue: safety.reason,
      };
    }
    return {
      configured: true,
      ready: true,
    };
  }

  async lookupGtin(gtin: string): Promise<Gs1ExternalLookupResult> {
    if (!this.apiUrl || !this.apiKey) {
      return {
        status: 'NOT_CONFIGURED',
        reason: 'External GS1 verification API is not configured (missing GS1_API_URL or GS1_API_KEY).',
      };
    }

    const safety = isSafeExternalHttpUrl(this.apiUrl, 'GS1 API URL');
    if (!safety.safe) {
      return {
        status: 'ERROR',
        reason: `Configured GS1_API_URL rejected by SSRF guard: ${safety.reason}`,
      };
    }

    const endpoint = `${this.apiUrl.replace(/\/+$/, '')}/gtin/${encodeURIComponent(gtin)}`;

    try {
      const resp = await fetch(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          'x-api-key': this.apiKey,
        },
        signal: AbortSignal.timeout(5000),
      });

      if (resp.status === 404) {
        return { status: 'NOT_FOUND' };
      }
      if (!resp.ok) {
        return {
          status: 'ERROR',
          reason: `External GS1 API returned HTTP ${resp.status}.`,
        };
      }

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          status: 'ERROR',
          reason: `External GS1 API returned non-JSON content-type (${contentType || 'unknown'}).`,
        };
      }

      const data = (await resp.json()) as Partial<Gs1RegisteredSpec> & {
        licenseeName?: string;
        productName?: string;
        brand?: string;
        netQuantity?: string;
        mrpInr?: number;
        countryOfOrigin?: string;
        manufacturerAddress?: string;
      };

      const registeredProductName = data.registeredProductName || data.productName;
      const gs1LicenseeName = data.gs1LicenseeName || data.licenseeName;
      if (!registeredProductName || !gs1LicenseeName) {
        return {
          status: 'ERROR',
          reason: 'External GS1 API response omitted required product or licensee fields.',
        };
      }

      return {
        status: 'VERIFIED',
        spec: {
          gtin: data.gtin || gtin,
          gs1CompanyPrefix: data.gs1CompanyPrefix || gtin.slice(0, 6),
          gs1LicenseeName,
          gs1Country: data.gs1Country || 'Verified External GS1',
          isGs1India: data.isGs1India ?? gtin.startsWith('890'),
          gs1Status: data.gs1Status || 'ACTIVE_VERIFIED',
          gs1DigitalLinkUrl: data.gs1DigitalLinkUrl || `https://id.gs1.org/01/${gtin.padStart(14, '0')}`,
          registeredProductName,
          registeredBrand: data.registeredBrand || data.brand || gs1LicenseeName,
          registeredCategory: data.registeredCategory || 'General Merchandise',
          registeredNetQuantity: data.registeredNetQuantity || data.netQuantity || 'Not specified',
          registeredMrpInr: Number(data.registeredMrpInr ?? data.mrpInr ?? 0),
          registeredCountryOfOrigin: data.registeredCountryOfOrigin || data.countryOfOrigin || 'India',
          registeredManufacturerAddress:
            data.registeredManufacturerAddress || data.manufacturerAddress || 'Registered with GS1',
          lastVerifiedAt: new Date().toISOString(),
        },
      };
    } catch (err: any) {
      return {
        status: 'ERROR',
        reason: err?.message || 'Failed to contact external GS1 API.',
      };
    }
  }
}
