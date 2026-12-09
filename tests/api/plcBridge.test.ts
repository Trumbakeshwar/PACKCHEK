import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../server.ts';
import { hashPassword, type StoredAuthAccount } from '../../src/server/auth.ts';
import { HttpPlcBridgeService } from '../../src/server/plcBridge.ts';

const TEST_SECRET = 'phase5-plc-jwt-secret';

const TEST_ACCOUNTS: StoredAuthAccount[] = [
  {
    id: 'INS-1',
    email: 'inspector@test.local',
    name: 'Anand Verma',
    role: 'inspector',
    designation: 'Inspector Legal Metrology',
    passwordHash: hashPassword('inspector-pass'),
  },
  {
    id: 'BRAND-1',
    email: 'brand@test.local',
    name: 'Rohan Desai',
    role: 'brand',
    designation: 'Brand Compliance Auditor',
    passwordHash: hashPassword('brand-pass'),
  },
];

async function loginAs(
  app: ReturnType<typeof createApp>,
  email: string,
  password: string
): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return res.body.token;
}

describe('Phase 5 — Hardware / PLC Bridge Safety & SSRF Hardening', () => {
  it('enforces dryRunDefault=true in /api/conveyor/bridge-config and reports NOT_CONFIGURED when PLC_BRIDGE_URL is missing', async () => {
    const bridge = new HttpPlcBridgeService(null);
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      plcBridgeService: bridge,
    });

    const cfgRes = await request(app).get('/api/conveyor/bridge-config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.configured).toBe(false);
    expect(cfgRes.body.dryRunDefault).toBe(true);
    expect(cfgRes.body.endpointOrigin).toBeNull();
  });

  it('requires inspector/controller authentication on POST /api/conveyor/actuator', async () => {
    const bridge = new HttpPlcBridgeService(null);
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      plcBridgeService: bridge,
    });

    const unauth = await request(app)
      .post('/api/conveyor/actuator')
      .send({ command: 'TRIGGER_REJECT_DIVERTER', channel: 'CH3' });
    expect(unauth.status).toBe(401);

    const brandToken = await loginAs(app, 'brand@test.local', 'brand-pass');
    const forbidden = await request(app)
      .post('/api/conveyor/actuator')
      .set('Authorization', `Bearer ${brandToken}`)
      .send({ command: 'TRIGGER_REJECT_DIVERTER', channel: 'CH3' });
    expect(forbidden.status).toBe(403);
  });

  it('defaults to DRY_RUN and blocks live hardware actuation without confirmLiveActuation=true', async () => {
    const bridge = new HttpPlcBridgeService(null);
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      plcBridgeService: bridge,
    });
    const inspectorToken = await loginAs(app, 'inspector@test.local', 'inspector-pass');

    // Omitting dryRun must default to DRY_RUN (never fire live hardware)
    const dryRunRes = await request(app)
      .post('/api/conveyor/actuator')
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({ command: 'TRIGGER_REJECT_DIVERTER', channel: 'CH3' });
    expect(dryRunRes.status).toBe(200);
    expect(dryRunRes.body.deliveryMode).toBe('DRY_RUN');

    // Requesting dryRun: false without confirmLiveActuation: true must fail with 400
    const unconfirmedLiveRes = await request(app)
      .post('/api/conveyor/actuator')
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({ command: 'TRIGGER_REJECT_DIVERTER', channel: 'CH3', dryRun: false });
    expect(unconfirmedLiveRes.status).toBe(400);
    expect(unconfirmedLiveRes.body.error).toMatch(/confirmLiveActuation/i);

    // Confirmed live actuation with missing PLC_BRIDGE_URL must return 503 NOT_CONFIGURED
    const unconfiguredLiveRes = await request(app)
      .post('/api/conveyor/actuator')
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({
        command: 'TRIGGER_REJECT_DIVERTER',
        channel: 'CH3',
        dryRun: false,
        confirmLiveActuation: true,
      });
    expect(unconfiguredLiveRes.status).toBe(503);
    expect(unconfiguredLiveRes.body.deliveryMode).toBe('NOT_CONFIGURED');
  });

  it('blocks loopback/private/metadata PLC_BRIDGE_URL targets via SSRF guard and rejects invalid commands', async () => {
    const loopbackBridge = new HttpPlcBridgeService('http://127.0.0.1:8080');
    expect(loopbackBridge.getConfigSummary().ssrfAllowed).toBe(false);

    const metadataBridge = new HttpPlcBridgeService('http://169.254.169.254/latest');
    expect(metadataBridge.getConfigSummary().ssrfAllowed).toBe(false);

    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
      plcBridgeService: loopbackBridge,
    });
    const inspectorToken = await loginAs(app, 'inspector@test.local', 'inspector-pass');

    const badCmd = await request(app)
      .post('/api/conveyor/actuator')
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({ command: 'DROP_ALL_TABLES', channel: 'CH99' });
    expect(badCmd.status).toBe(400);

    const ssrfRes = await request(app)
      .post('/api/conveyor/actuator')
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({
        command: 'HOLD_GATE_RESCAN',
        channel: 'CH1',
        dryRun: false,
        confirmLiveActuation: true,
      });
    expect(ssrfRes.status).toBe(502);
    expect(ssrfRes.body.deliveryMode).toBe('FAILED');
    expect(ssrfRes.body.error).toMatch(/SSRF guard/i);
  });

  it('dispatches live command to verified HTTPS PLC bridge when confirmed and returns DISPATCHED', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    try {
      const safeBridge = new HttpPlcBridgeService('https://plc.factory-floor.example');
      expect(safeBridge.getConfigSummary().ssrfAllowed).toBe(true);

      const app = createApp({
        aiClient: null,
        jwtSecret: TEST_SECRET,
        authAccounts: TEST_ACCOUNTS,
        plcBridgeService: safeBridge,
      });
      const inspectorToken = await loginAs(app, 'inspector@test.local', 'inspector-pass');

      const res = await request(app)
        .post('/api/conveyor/actuator')
        .set('Authorization', `Bearer ${inspectorToken}`)
        .send({
          command: 'TRIGGER_REJECT_DIVERTER',
          channel: 'CH3',
          dryRun: false,
          confirmLiveActuation: true,
          payload: { sequence: 12 },
        });

      expect(res.status).toBe(200);
      expect(res.body.deliveryMode).toBe('DISPATCHED');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
