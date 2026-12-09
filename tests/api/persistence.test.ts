import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../server.ts';
import { hashPassword, type StoredAuthAccount } from '../../src/server/auth.ts';
import {
  InMemoryPersistenceStore,
  NeonRestPersistenceStore,
  PostgresPersistenceStore,
  createPersistenceStore,
} from '../../src/server/persistence.ts';

const TEST_SECRET = 'phase2-persistence-jwt-secret';
const TEST_ACCOUNTS: StoredAuthAccount[] = [
  {
    id: 'INS-1',
    email: 'inspector@test.local',
    name: 'Inspector Test',
    role: 'inspector',
    designation: 'Inspector Legal Metrology',
    passwordHash: hashPassword('pass-inspector'),
  },
];

async function loginAsInspector(app: ReturnType<typeof createApp>): Promise<string> {
  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email: 'inspector@test.local', password: 'pass-inspector' });
  expect(loginRes.status).toBe(200);
  return loginRes.body.token;
}

describe('Phase 2 — Persistence, Data Integrity & Schema Validation', () => {
  it('rejects mass-assignment attempts to overwrite protected fields on PUT /api/inspections/:id', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });
    const token = await loginAsInspector(app);

    const listRes = await request(app).get('/api/inspections');
    expect(listRes.status).toBe(200);
    const targetId = listRes.body.inspections[0].id;

    // Attempt to tamper with complianceScore, verdict, source
    const tamperRes = await request(app)
      .put(`/api/inspections/${targetId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        enforcementStatus: 'CLOSED',
        complianceScore: 100,
        verdict: 'COMPLIANT',
        source: 'GEMINI',
      });

    expect(tamperRes.status).toBe(400);
    expect(tamperRes.body.error).toMatch(/Invalid inspection update payload/i);

    const checkRes = await request(app).get(`/api/inspections/${targetId}`);
    expect(checkRes.body.inspection.source).toBe('SAMPLE_DEMO');
  });

  it('deterministically recalculates score and verdict when declarations are updated via PUT /api/inspections/:id', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });
    const token = await loginAsInspector(app);

    const listRes = await request(app).get('/api/inspections');
    const target = listRes.body.inspections[0];

    // Send incomplete declarations (only 1 declaration instead of required 6)
    const updateRes = await request(app)
      .put(`/api/inspections/${target.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        declarations: [
          {
            id: 'dec-1',
            ruleCode: 'Rule 6(1)(a)',
            ruleTitle: 'Manufacturer Details',
            requiredByLaw: 'Name and address',
            extractedText: 'Example Foods Pvt Ltd, Pune',
            isDetected: true,
          },
        ],
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.inspection.verdict).toBe('INCOMPLETE');
    expect(updateRes.body.inspection.complianceScore).toBeNull();
    expect(updateRes.body.inspection.missingRequiredRules.length).toBeGreaterThan(0);
  });

  it('validates POST /api/conveyor/inspections and computes deterministic verdict instead of trusting client fields', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });
    const token = await loginAsInspector(app);

    const invalidRes = await request(app)
      .post('/api/conveyor/inspections')
      .set('Authorization', `Bearer ${token}`)
      .send({ inspection: { brandName: 'No Product Name' } });
    expect(invalidRes.status).toBe(400);

    // Client sends escalate=true with empty declarations -> server forces INCOMPLETE & PENDING_EXTERNAL_DISPATCH
    const validRes = await request(app)
      .post('/api/conveyor/inspections')
      .set('Authorization', `Bearer ${token}`)
      .send({
        escalate: true,
        inspection: {
          productName: 'Line Pack Test',
          brandName: 'Line Brand',
          category: 'Food & Beverage',
          declarations: [],
        },
      });

    expect(validRes.status).toBe(200);
    expect(validRes.body.inspection.verdict).toBe('INCOMPLETE');
    expect(validRes.body.inspection.complianceScore).toBeNull();
    expect(validRes.body.inspection.noticeDetails.dispatchStatus).toBe('PENDING_EXTERNAL_DISPATCH');
  });

  it('persists inspection mutations across separate server instances sharing a PersistenceStore', async () => {
    const sharedStore = new InMemoryPersistenceStore('Shared persistent store test');
    const app1 = createApp({
      aiClient: null,
      persistenceStore: sharedStore,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });
    const token = await loginAsInspector(app1);

    const list1 = await request(app1).get('/api/inspections');
    const firstId = list1.body.inspections[0].id;

    const updateRes = await request(app1)
      .put(`/api/inspections/${firstId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        enforcementStatus: 'COMPOUNDED',
        inspectorNotes: 'Persisted across restart test',
      });
    expect(updateRes.status).toBe(200);

    // Simulate server restart by mounting a fresh createApp with the same PersistenceStore
    const app2 = createApp({
      aiClient: null,
      persistenceStore: sharedStore,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });
    const afterRestart = await request(app2).get(`/api/inspections/${firstId}`);
    expect(afterRestart.status).toBe(200);
    expect(afterRestart.body.inspection.enforcementStatus).toBe('COMPOUNDED');
    expect(afterRestart.body.inspection.inspectorNotes).toBe('Persisted across restart test');
  });

  it('reports integration status on GET /api/system/status without leaking secrets and selects proper PersistenceStore driver', async () => {
    expect(createPersistenceStore('')).toBeInstanceOf(InMemoryPersistenceStore);
    expect(createPersistenceStore('postgres://user:pass@localhost:5432/db')).toBeInstanceOf(
      PostgresPersistenceStore
    );
    expect(createPersistenceStore('https://example.neon.tech/neondb/rest/v1')).toBeInstanceOf(
      NeonRestPersistenceStore
    );

    const app = createApp({
      aiClient: null,
      persistenceStore: new InMemoryPersistenceStore(),
      geminiModel: 'gemini-3.8-flash',
      jwtSecret: TEST_SECRET,
    });

    const statusRes = await request(app).get('/api/system/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.database.mode).toBe('in-memory');
    expect(statusRes.body.database.configured).toBe(false);
    expect(statusRes.body.gemini.model).toBe('gemini-3.8-flash');
    expect(statusRes.body.auth.configured).toBe(true);
    expect(statusRes.body.plcBridge.dryRunDefault).toBe(true);
    const rawBody = JSON.stringify(statusRes.body);
    expect(rawBody).not.toContain('SMTP_PASS');
    expect(rawBody).not.toContain('GEMINI_API_KEY');
    expect(rawBody).not.toContain(TEST_SECRET);
  });
});
