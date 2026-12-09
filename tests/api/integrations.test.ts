import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../server.ts';
import { hashPassword, type StoredAuthAccount } from '../../src/server/auth.ts';
import type { MailerService } from '../../src/server/mailer.ts';
import { HttpGs1RegistryProvider, type Gs1RegistryProvider } from '../../src/server/gs1Provider.ts';
import {
  clearGstCache,
  HttpGstVerificationProvider,
  verifyGstinForReport,
  type GstVerificationProvider,
} from '../../src/server/gstProvider.ts';
import { computeGstinCheckDigit } from '../../src/utils/gstValidator.ts';

const TEST_SECRET = 'phase4-test-jwt-secret';

const TEST_ACCOUNTS: StoredAuthAccount[] = [
  {
    id: 'INS-1',
    email: 'inspector@test.local',
    name: 'Anand Verma',
    role: 'inspector',
    designation: 'Inspector Legal Metrology',
    passwordHash: hashPassword('inspector-pass'),
  },
];

async function getInspectorToken(app: ReturnType<typeof createApp>): Promise<string> {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: 'inspector@test.local', password: 'inspector-pass' });
  return res.body.token;
}

describe('Phase 4 — Outbound SMTP Dispatch & External GS1 Verification', () => {
  it('records PENDING_EXTERNAL_DISPATCH (never fake SENT) when SMTP is not configured or recipientEmail is omitted', async () => {
    const unconfiguredMailer: MailerService = {
      isConfigured: () => false,
      sendNoticeEmail: vi.fn(async () => ({
        status: 'NOT_CONFIGURED' as const,
        reason: 'Missing SMTP env',
      })),
    };

    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      mailerService: unconfiguredMailer,
    });

    const token = await getInspectorToken(app);
    const listRes = await request(app).get('/api/inspections');
    const targetId = listRes.body.inspections[0].id;

    const alertRes = await request(app)
      .post(`/api/inspections/${targetId}/alert`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipientName: 'Plant Head',
        recipientEmail: 'compliance@brand.example',
      });

    expect(alertRes.status).toBe(200);
    expect(alertRes.body.emailDelivery.status).toBe('NOT_CONFIGURED');
    expect(alertRes.body.inspection.noticeDetails.dispatchStatus).toBe('PENDING_EXTERNAL_DISPATCH');
    expect(unconfiguredMailer.sendNoticeEmail).not.toHaveBeenCalled();

    // Now test configured mailer but missing recipientEmail
    const configuredMailer: MailerService = {
      isConfigured: () => true,
      sendNoticeEmail: vi.fn(async () => ({ status: 'SENT' as const, messageId: '<msg-1@test>' })),
    };

    const app2 = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      mailerService: configuredMailer,
    });
    const token2 = await getInspectorToken(app2);

    const noEmailRes = await request(app2)
      .post(`/api/inspections/${targetId}/alert`)
      .set('Authorization', `Bearer ${token2}`)
      .send({ recipientName: 'Plant Head' });

    expect(noEmailRes.status).toBe(200);
    expect(noEmailRes.body.emailDelivery.status).toBe('NOT_CONFIGURED');
    expect(noEmailRes.body.inspection.noticeDetails.dispatchStatus).toBe('PENDING_EXTERNAL_DISPATCH');
    expect(configuredMailer.sendNoticeEmail).not.toHaveBeenCalled();
  });

  it('rejects malformed recipientEmail with 400 and dispatches via SMTP when configured', async () => {
    const sendSpy = vi.fn(async () => ({
      status: 'SENT' as const,
      messageId: '<smtp-9988@metrology.gov.in>',
    }));
    const configuredMailer: MailerService = {
      isConfigured: () => true,
      sendNoticeEmail: sendSpy,
    };

    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      mailerService: configuredMailer,
    });
    const token = await getInspectorToken(app);
    const listRes = await request(app).get('/api/inspections');
    const targetId = listRes.body.inspections[0].id;

    const badEmailRes = await request(app)
      .post(`/api/inspections/${targetId}/alert`)
      .set('Authorization', `Bearer ${token}`)
      .send({ recipientEmail: 'not-an-email' });
    expect(badEmailRes.status).toBe(400);

    const sentRes = await request(app)
      .post(`/api/inspections/${targetId}/alert`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipientName: 'Quality Director',
        recipientEmail: 'director@brand.example',
        compoundingAmount: 50000,
      });

    expect(sentRes.status).toBe(200);
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sentRes.body.emailDelivery).toEqual({
      status: 'SENT',
      messageId: '<smtp-9988@metrology.gov.in>',
    });
    expect(sentRes.body.inspection.noticeDetails.dispatchStatus).toBe('SENT');
    expect(sentRes.body.inspection.noticeDetails.emailMessageId).toBe('<smtp-9988@metrology.gov.in>');
  });

  it('returns 502 and avoids marking notice SENT when SMTP transport fails', async () => {
    const failingMailer: MailerService = {
      isConfigured: () => true,
      sendNoticeEmail: async () => ({
        status: 'FAILED',
        reason: 'ECONNREFUSED smtp.gmail.com:587',
      }),
    };

    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      mailerService: failingMailer,
    });
    const token = await getInspectorToken(app);
    const listRes = await request(app).get('/api/inspections');
    const targetId = listRes.body.inspections[0].id;

    const res = await request(app)
      .post(`/api/inspections/${targetId}/alert`)
      .set('Authorization', `Bearer ${token}`)
      .send({ recipientEmail: 'director@brand.example' });

    expect(res.status).toBe(502);
    expect(res.body.success).toBe(false);
    expect(res.body.emailDelivery.status).toBe('FAILED');
  });

  it('uses configured external GS1 API provider when available and surfaces transparent NOT_CONFIGURED fallback when missing', async () => {
    const mockGs1: Gs1RegistryProvider = {
      isConfigured: () => true,
      lookupGtin: vi.fn(async (gtin: string) => ({
        status: 'VERIFIED' as const,
        spec: {
          gtin,
          gs1CompanyPrefix: gtin.slice(0, 6),
          gs1LicenseeName: 'Verified External Foods Ltd',
          gs1Country: 'India (GS1 Prefix 890)',
          isGs1India: true,
          gs1Status: 'ACTIVE_VERIFIED' as const,
          gs1DigitalLinkUrl: `https://id.gs1.org/01/0${gtin}`,
          registeredProductName: 'External Registry Spice Blend',
          registeredBrand: 'Verified External',
          registeredCategory: 'Food & Beverage' as const,
          registeredNetQuantity: '250 g',
          registeredMrpInr: 120,
          registeredCountryOfOrigin: 'India',
          registeredManufacturerAddress: 'Mumbai, Maharashtra',
          lastVerifiedAt: new Date().toISOString(),
        },
      })),
    };

    const appLive = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      gs1Provider: mockGs1,
    });

    const liveRes = await request(appLive)
      .post('/api/gs1/verify')
      .send({ rawCode: '8901234567893' });

    expect(liveRes.status).toBe(200);
    expect(liveRes.body.validation.externalRegistryStatus).toBe('VERIFIED');
    expect(liveRes.body.validation.registrySource).toBe('EXTERNAL_GS1_API');
    expect(liveRes.body.validation.registeredSpec.gs1LicenseeName).toBe('Verified External Foods Ltd');

    const unconfiguredGs1: Gs1RegistryProvider = {
      isConfigured: () => false,
      lookupGtin: async () => ({
        status: 'NOT_CONFIGURED',
        reason: 'Missing GS1_API_URL / GS1_API_KEY',
      }),
    };

    const appOffline = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      gs1Provider: unconfiguredGs1,
    });

    const offlineRes = await request(appOffline)
      .post('/api/gs1/verify')
      .send({ rawCode: '8909876543210' });

    expect(offlineRes.status).toBe(200);
    expect(offlineRes.body.validation.externalRegistryStatus).toBe('NOT_CONFIGURED');
    expect(offlineRes.body.validation.registrySource).toBe('SAMPLE_CATALOG');
  });

  it('blocks loopback and private metadata addresses in HttpGs1RegistryProvider (SSRF protection)', async () => {
    const providerLoopback = new HttpGs1RegistryProvider('http://127.0.0.1:8080/gs1', 'test-key');
    const res1 = await providerLoopback.lookupGtin('8909876543210');
    expect(res1.status).toBe('ERROR');
    if (res1.status === 'ERROR') {
      expect(res1.reason).toMatch(/SSRF guard/i);
    }

    const providerMetadata = new HttpGs1RegistryProvider('http://169.254.169.254/latest', 'test-key');
    const res2 = await providerMetadata.lookupGtin('8909876543210');
    expect(res2.status).toBe('ERROR');
    if (res2.status === 'ERROR') {
      expect(res2.reason).toMatch(/SSRF guard/i);
    }
  });

  it('verifies GSTIN via POST /api/gst/verify with configured provider, falls back to ACTIVE_CHECKSUM_ONLY when unconfigured, and blocks SSRF', async () => {
    const first14 = '29AABCB1234E1Z';
    const validGstin = `${first14}${computeGstinCheckDigit(first14)}`;
    const invalidCheckGstin = `${first14}${validGstin[14] === '5' ? '6' : '5'}`;

    const mockGst: GstVerificationProvider = {
      isConfigured: () => true,
      verifyGstin: vi.fn(async () => ({
        status: 'VERIFIED' as const,
        legalName: 'Britannia Industries Limited',
        tradeName: 'Britannia',
        registrationStatus: 'Active',
        taxpayerType: 'Regular',
        stateName: 'Karnataka',
      })),
    };

    const appLive = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      gstProvider: mockGst,
    });

    const liveRes = await request(appLive)
      .post('/api/gst/verify')
      .send({ gstin: validGstin, brandName: 'BRITANNIA GOOD DAY' });
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.verification.verificationStatus).toBe('VERIFIED');
    expect(liveRes.body.report.status).toBe('VERIFIED_ACTIVE');
    expect(liveRes.body.verification.legalName).toBe('Britannia Industries Limited');
    expect(liveRes.body.verification.legalNameMatchesBrand).toBe(true);
    expect(liveRes.body.verification.checksumValid).toBe(true);

    // Invalid check digit fails checksum without calling external provider
    const badCheckRes = await request(appLive)
      .post('/api/gst/verify')
      .send({ gstin: invalidCheckGstin });
    expect(badCheckRes.status).toBe(200);
    expect(badCheckRes.body.verification.verificationStatus).toBe('INVALID_CHECKSUM');
    expect(badCheckRes.body.report.status).toBe('INVALID_FORMAT_OR_CHECKSUM');
    expect(badCheckRes.body.verification.checksumValid).toBe(false);

    // Unconfigured provider yields transparent ACTIVE_CHECKSUM_ONLY
    const offlineGst: GstVerificationProvider = {
      isConfigured: () => false,
      verifyGstin: async () => ({
        status: 'NOT_CONFIGURED',
        reason: 'Missing GST_API_URL / GST_API_KEY',
      }),
    };
    const appOffline = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      gstProvider: offlineGst,
    });
    const offlineRes = await request(appOffline)
      .post('/api/gst/verify')
      .send({ gstin: validGstin });
    expect(offlineRes.status).toBe(200);
    expect(offlineRes.body.verification.verificationStatus).toBe('ACTIVE_CHECKSUM_ONLY');
    expect(offlineRes.body.report.status).toBe('UNVERIFIED_OFFLINE_OR_QUOTA');
    expect(offlineRes.body.verification.providerStatus).toBe('NOT_CONFIGURED');

    // SSRF guard in HttpGstVerificationProvider
    const ssrfLoopback = await new HttpGstVerificationProvider('http://127.0.0.1:9000/gst', 'key').verifyGstin(validGstin);
    expect(ssrfLoopback.status).toBe('ERROR');
    if (ssrfLoopback.status === 'ERROR') {
      expect(ssrfLoopback.reason).toMatch(/SSRF guard/i);
    }

    const ssrfMeta = await new HttpGstVerificationProvider('http://169.254.169.254/gst', 'key').verifyGstin(validGstin);
    expect(ssrfMeta.status).toBe('ERROR');
    if (ssrfMeta.status === 'ERROR') {
      expect(ssrfMeta.reason).toMatch(/SSRF guard/i);
    }
  });

  it('supports verifyGstinForReport with 6h caching, active/inactive status detection, and SSRF protection', async () => {
    clearGstCache();
    const first14Active = '29AABCB1234E1Z';
    const validActive = `${first14Active}${computeGstinCheckDigit(first14Active)}`;
    const first14Inactive = '27AAACN2345B1Z';
    const validInactive = `${first14Inactive}${computeGstinCheckDigit(first14Inactive)}`;

    // 1. No GSTIN printed on retail FSSAI food pack
    const missingPack = await verifyGstinForReport({
      ocrText: 'BRITANNIA GOOD DAY\nFSSAI Lic. No. 10015043001129',
      hasFssaiOrPackContext: true,
    });
    expect(missingPack.status).toBe('NOT_PRINTED_ON_PACK');
    expect(missingPack.detail).toMatch(/FSSAI/i);

    // 2. Invalid check digit
    const badCheck = await verifyGstinForReport({
      gstin: `${first14Active}${validActive[14] === '5' ? '6' : '5'}`,
    });
    expect(badCheck.status).toBe('INVALID_FORMAT_OR_CHECKSUM');

    const prevUrl = process.env.GST_LOOKUP_API_URL;
    const prevKey = process.env.GST_LOOKUP_API_KEY;
    const prevFetch = globalThis.fetch;

    try {
      // 3. SSRF-blocked lookup URL falls back safely without network call
      process.env.GST_LOOKUP_API_URL = 'http://127.0.0.1:8888/gst';
      process.env.GST_LOOKUP_API_KEY = 'secret-test-key';
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const ssrfBlocked = await verifyGstinForReport({ gstin: validActive });
      expect(ssrfBlocked.status).toBe('UNVERIFIED_OFFLINE_OR_QUOTA');
      expect(ssrfBlocked.detail).toMatch(/SSRF guard/i);
      expect(fetchSpy).not.toHaveBeenCalled();

      // 4. Live lookup returns VERIFIED_ACTIVE and caches for subsequent calls
      process.env.GST_LOOKUP_API_URL = 'https://gst-registry.example.com/lookup';
      const activeFetch = vi.fn(async (input: RequestInfo | URL) => {
        const urlStr = String(input);
        const isCancelled = urlStr.includes(validInactive);
        return new Response(
          JSON.stringify({
            lgnm: isCancelled ? 'Defunct Traders Pvt Ltd' : 'Britannia Industries Limited',
            tradeNam: isCancelled ? 'Defunct' : 'Britannia',
            sts: isCancelled ? 'Cancelled' : 'Active',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });
      globalThis.fetch = activeFetch as unknown as typeof fetch;

      const active1 = await verifyGstinForReport({ gstin: validActive });
      const active2 = await verifyGstinForReport({ gstin: validActive });
      expect(active1.status).toBe('VERIFIED_ACTIVE');
      expect(active1.legalName).toBe('Britannia Industries Limited');
      expect(active1.provider).toBe('gst-registry.example.com');
      expect(active2.status).toBe('VERIFIED_ACTIVE');
      expect(activeFetch).toHaveBeenCalledTimes(1); // Cache hit on second lookup!

      const inactive = await verifyGstinForReport({ gstin: validInactive });
      expect(inactive.status).toBe('VERIFIED_INACTIVE');
      expect(inactive.registrationStatus).toBe('CANCELLED');
    } finally {
      clearGstCache();
      globalThis.fetch = prevFetch;
      if (prevUrl === undefined) delete process.env.GST_LOOKUP_API_URL;
      else process.env.GST_LOOKUP_API_URL = prevUrl;
      if (prevKey === undefined) delete process.env.GST_LOOKUP_API_KEY;
      else process.env.GST_LOOKUP_API_KEY = prevKey;
    }
  });

  it('sanitizes quoted GST_API_URL, supports {gstin}/{apiKey} URL templates, and surfaces ready/issue on /api/system/status without leaking secrets', async () => {
    clearGstCache();
    const first14 = '27AAACA5603Q1Z';
    const validGstin = `${first14}${computeGstinCheckDigit(first14)}`;

    // 1. Malformed URL without protocol reports ready:false with clear GST API URL label
    const malformedProvider = new HttpGstVerificationProvider('not-a-valid-gst-url', 'SECRET_GST_KEY_123');
    expect(malformedProvider.isConfigured()).toBe(true);
    expect(malformedProvider.getConfigSummary()).toEqual({
      configured: true,
      ready: false,
      issue: 'Invalid GST API URL (must start with https:// or http://).',
    });

    const appMalformed = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      gstProvider: malformedProvider,
    });
    const statusRes = await request(appMalformed).get('/api/system/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.gst).toEqual({
      configured: true,
      ready: false,
      issue: 'Invalid GST API URL (must start with https:// or http://).',
    });
    expect(JSON.stringify(statusRes.body)).not.toContain('SECRET_GST_KEY_123');
    expect(JSON.stringify(statusRes.body)).not.toContain('not-a-valid-gst-url');

    // 2. Quoted URL with {gstin} and {apiKey} templates strips quotes, validates safely, and substitutes at fetch time
    const prevFetch = globalThis.fetch;
    try {
      const capturedUrls: string[] = [];
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        capturedUrls.push(String(input));
        return new Response(
          JSON.stringify({
            lgnm: 'Tata Consumer Products Limited',
            tradeNam: 'Tata Consumer',
            sts: 'Active',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }) as unknown as typeof fetch;

      const templatedProvider = new HttpGstVerificationProvider(
        '  "https://gst-gateway.example.com/commonapi/v1.1/search?gstin={gstin}&key={apiKey}"  ',
        ' "SECRET_TEMPLATE_KEY_999" '
      );
      expect(templatedProvider.getConfigSummary()).toEqual({
        configured: true,
        ready: true,
      });

      const lookupRes = await templatedProvider.verifyGstin(validGstin);
      expect(lookupRes.status).toBe('VERIFIED');
      if (lookupRes.status === 'VERIFIED') {
        expect(lookupRes.legalName).toBe('Tata Consumer Products Limited');
      }
      expect(capturedUrls).toEqual([
        `https://gst-gateway.example.com/commonapi/v1.1/search?gstin=${validGstin}&key=SECRET_TEMPLATE_KEY_999`,
      ]);
    } finally {
      clearGstCache();
      globalThis.fetch = prevFetch;
    }

    // 3. Detects swapped URL and API key without leaking secrets & reads dynamic env updates
    const swappedProvider = new HttpGstVerificationProvider(
      'MY_SECRET_KEY_NOT_URL',
      'https://gst-gateway.example.com/lookup'
    );
    const swappedSummary = swappedProvider.getConfigSummary();
    expect(swappedSummary.ready).toBe(false);
    expect(swappedSummary.issue).toMatch(/swapped/i);
    expect(swappedSummary.issue).not.toContain('MY_SECRET_KEY_NOT_URL');

    const prevEnvUrl = process.env.GST_API_URL;
    const prevEnvKey = process.env.GST_API_KEY;
    try {
      delete process.env.GST_API_URL;
      delete process.env.GST_API_KEY;
      const dynamicProvider = new HttpGstVerificationProvider();
      expect(dynamicProvider.getConfigSummary().ready).toBe(false);

      process.env.GST_API_URL = 'https://gst-dynamic.example.com/v1';
      process.env.GST_API_KEY = 'dynamic-key';
      expect(dynamicProvider.getConfigSummary()).toEqual({
        configured: true,
        ready: true,
      });
    } finally {
      if (prevEnvUrl === undefined) delete process.env.GST_API_URL;
      else process.env.GST_API_URL = prevEnvUrl;
      if (prevEnvKey === undefined) delete process.env.GST_API_KEY;
      else process.env.GST_API_KEY = prevEnvKey;
    }
  });
});
