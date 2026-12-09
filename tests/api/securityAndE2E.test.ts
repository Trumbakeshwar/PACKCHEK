import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp, type GeminiClientLike } from '../../server.ts';
import { hashPassword, type StoredAuthAccount } from '../../src/server/auth.ts';
import { HttpPlcBridgeService } from '../../src/server/plcBridge.ts';
import { HttpGs1RegistryProvider } from '../../src/server/gs1Provider.ts';
import { NodemailerService } from '../../src/server/mailer.ts';

const TEST_SECRET = 'phase6-e2e-jwt-secret-value';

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

const TINY_JPEG_DATA_URI =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

describe('Phase 6 — End-to-End Pipeline & Security Hardening Verification', () => {
  it('never leaks server secrets in /api/system/status or /api/conveyor/bridge-config', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      mailerService: new NodemailerService({
        host: 'smtp.example.com',
        port: 587,
        user: 'noreply@example.com',
        pass: 'TOP_SECRET_SMTP_PASS_XYZ',
        from: 'noreply@example.com',
      }),
      gs1Provider: new HttpGs1RegistryProvider('https://gs1.example.com', 'TOP_SECRET_GS1_KEY_XYZ'),
      plcBridgeService: new HttpPlcBridgeService('https://user:pass@plc.example.com/hook?token=SECRET_TOKEN'),
    });

    const statusRes = await request(app).get('/api/system/status');
    expect(statusRes.status).toBe(200);
    const serialized = JSON.stringify(statusRes.body);
    expect(serialized).not.toContain('TOP_SECRET_SMTP_PASS_XYZ');
    expect(serialized).not.toContain('TOP_SECRET_GS1_KEY_XYZ');
    expect(serialized).not.toContain('SECRET_TOKEN');
    expect(serialized).not.toContain(TEST_SECRET);

    const bridgeRes = await request(app).get('/api/conveyor/bridge-config');
    expect(bridgeRes.status).toBe(200);
    expect(JSON.stringify(bridgeRes.body)).not.toContain('SECRET_TOKEN');
    expect(bridgeRes.body.dryRunDefault).toBe(true);
  });

  it('blocks SSRF internal/loopback/metadata URLs submitted to POST /api/scan', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });

    for (const unsafeUrl of [
      'http://127.0.0.1:8080/secret.png',
      'http://169.254.169.254/latest/meta-data',
      'http://192.168.1.1/admin.png',
      'file:///etc/passwd',
    ]) {
      const res = await request(app).post('/api/scan').send({ image: unsafeUrl });
      expect(res.status).toBe(422);
      expect(res.body.status).toBe('ANALYSIS_FAILED');
    }
  });

  it('executes full E2E flow: login -> scan -> deterministic score -> update -> notice -> stats', async () => {
    const mockGemini: GeminiClientLike = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            productName: 'Herbal Green Tea (100 g)',
            brandName: 'Valley Leaf',
            category: 'Food & Beverage',
            batchNumber: 'VL-2026-09',
            barcode: '8909876543210',
            confidence: 92,
            declaredIngredients: ['Green Tea Leaves', 'Cardamom'],
            aiSuggestions: ['Verify font height on batch stamp'],
            inspectorSummary: 'Clear printed declarations observed.',
            declarations: [
              {
                ruleCode: 'Rule 6(1)(a)',
                ruleTitle: 'Manufacturer / Packer Name & Address',
                extractedText: 'Valley Leaf Tea Pvt Ltd, Plot 14, Dehradun - 248001',
                isDetected: true,
                fontSizeMmEstimated: 1.5,
                minFontSizeRequiredMm: 1.0,
                legibilityScore: 95,
              },
              {
                ruleCode: 'Rule 6(1)(b)',
                ruleTitle: 'Generic / Common Name',
                extractedText: 'Green Tea',
                isDetected: true,
                fontSizeMmEstimated: 2.0,
                minFontSizeRequiredMm: 1.0,
                legibilityScore: 96,
              },
              {
                ruleCode: 'Rule 6(1)(c)',
                ruleTitle: 'Net Quantity',
                extractedText: 'Net Weight: 100 g',
                isDetected: true,
                fontSizeMmEstimated: 2.0,
                minFontSizeRequiredMm: 2.0,
                legibilityScore: 96,
              },
              {
                ruleCode: 'Rule 6(1)(d)',
                ruleTitle: 'Date of Manufacture / Packing',
                extractedText: 'PKD: 09/2026',
                isDetected: true,
                fontSizeMmEstimated: 1.5,
                minFontSizeRequiredMm: 1.0,
                legibilityScore: 92,
              },
              {
                ruleCode: 'Rule 6(1)(e)',
                ruleTitle: 'Maximum Retail Price (MRP)',
                extractedText: 'MRP ₹ 180.00 (Inclusive of all taxes)',
                isDetected: true,
                fontSizeMmEstimated: 2.2,
                minFontSizeRequiredMm: 2.0,
                legibilityScore: 95,
              },
              {
                ruleCode: 'Rule 6(1)(f)',
                ruleTitle: 'Consumer Care Details',
                extractedText: 'care@valleyleaf.in | 1800-112-4455',
                isDetected: true,
                fontSizeMmEstimated: 1.4,
                minFontSizeRequiredMm: 1.0,
                legibilityScore: 91,
              },
            ],
          }),
        }),
      },
    };

    const app = createApp({
      aiClient: mockGemini,
      geminiModel: 'gemini-3.8-flash',
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      mailerService: new NodemailerService(null),
      plcBridgeService: new HttpPlcBridgeService(null),
    });

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'inspector@test.local', password: 'inspector-pass' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token;

    const scanRes = await request(app).post('/api/scan').send({ image: TINY_JPEG_DATA_URI });
    expect(scanRes.status).toBe(200);
    expect(scanRes.body.inspection.verdict).toBe('COMPLIANT');
    expect(scanRes.body.inspection.complianceScore).toBe(100);
    expect(scanRes.body.inspection.source).toBe('GEMINI');

    const inspId = scanRes.body.inspection.id;

    // Attempt mass-assignment of complianceScore -> strictly rejected with 400
    const badUpdRes = await request(app)
      .put(`/api/inspections/${inspId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        inspectorNotes: 'Verified on shelf.',
        complianceScore: 5,
      });
    expect(badUpdRes.status).toBe(400);

    // Valid update proceeds cleanly and keeps deterministic score 100
    const updRes = await request(app)
      .put(`/api/inspections/${inspId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        inspectorNotes: 'Verified on shelf.',
      });
    expect(updRes.status).toBe(200);
    expect(updRes.body.inspection.complianceScore).toBe(100);
    expect(updRes.body.inspection.inspectorNotes).toBe('Verified on shelf.');

    const alertRes = await request(app)
      .post(`/api/inspections/${inspId}/alert`)
      .set('Authorization', `Bearer ${token}`)
      .send({ recipientName: 'Valley Leaf Quality Head' });
    expect(alertRes.status).toBe(200);
    expect(alertRes.body.inspection.enforcementStatus).toBe('NOTICE_ISSUED');
    expect(alertRes.body.inspection.noticeDetails.dispatchStatus).toBe('PENDING_EXTERNAL_DISPATCH');

    const statsRes = await request(app).get('/api/stats');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.total).toBeGreaterThanOrEqual(7);
  });
});
