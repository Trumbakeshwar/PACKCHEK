import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../server.ts';
import { hashPassword, signJwt, type StoredAuthAccount } from '../../src/server/auth.ts';

const TEST_SECRET = 'phase3-super-secret-jwt-key';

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
    id: 'CTRL-1',
    email: 'controller@test.local',
    name: 'Dr. Meera Kulkarni',
    role: 'controller',
    designation: 'Controller of Legal Metrology',
    passwordHash: hashPassword('controller-pass'),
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

describe('Phase 3 — Server-Side Authentication & Role-Based Access Control', () => {
  it('returns 503 on /api/auth/login and protected routes when JWT_SECRET is missing (no hardcoded fallback)', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: null,
      authAccounts: TEST_ACCOUNTS,
    });

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'inspector@test.local', password: 'inspector-pass' });
    expect(loginRes.status).toBe(503);
    expect(loginRes.body.error).toMatch(/JWT_SECRET/i);

    const protectedRes = await request(app).post('/api/rules/reset').send({});
    expect(protectedRes.status).toBe(503);
  });

  it('rejects unauthenticated or tampered-token requests to protected enforcement and rule routes with 401', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });

    const listRes = await request(app).get('/api/inspections');
    const targetId = listRes.body.inspections[0].id;

    expect((await request(app).put(`/api/inspections/${targetId}`).send({ enforcementStatus: 'CLOSED' })).status).toBe(401);
    expect((await request(app).post(`/api/inspections/${targetId}/alert`).send({})).status).toBe(401);
    expect((await request(app).put('/api/rules/rule').send({})).status).toBe(401);
    expect((await request(app).post('/api/rules/reset').send({})).status).toBe(401);
    expect((await request(app).post('/api/seed-reset').send({})).status).toBe(401);

    // Tampered JWT signed with wrong secret
    const forgedToken = signJwt(
      {
        id: 'FAKE',
        email: 'hacker@test.local',
        name: 'Fake Controller',
        role: 'controller',
        designation: 'Forged',
      },
      'wrong-secret'
    );

    const forgedRes = await request(app)
      .post('/api/rules/reset')
      .set('Authorization', `Bearer ${forgedToken}`)
      .send({});
    expect(forgedRes.status).toBe(401);
  });

  it('enforces server-side RBAC: denies brand role on notices/rules, denies inspector on rule amendments, allows controller', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });

    const brandLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'brand@test.local', password: 'brand-pass' });
    expect(brandLogin.status).toBe(200);
    const brandToken = brandLogin.body.token;

    const inspectorLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'inspector@test.local', password: 'inspector-pass' });
    expect(inspectorLogin.status).toBe(200);
    const inspectorToken = inspectorLogin.body.token;

    const controllerLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'controller@test.local', password: 'controller-pass' });
    expect(controllerLogin.status).toBe(200);
    const controllerToken = controllerLogin.body.token;

    const listRes = await request(app).get('/api/inspections');
    const targetId = listRes.body.inspections[0].id;

    // Brand role cannot issue notices or update enforcement status or amend rules
    const brandNoticeRes = await request(app)
      .post(`/api/inspections/${targetId}/alert`)
      .set('Authorization', `Bearer ${brandToken}`)
      .send({});
    expect(brandNoticeRes.status).toBe(403);

    const brandStatusRes = await request(app)
      .put(`/api/inspections/${targetId}`)
      .set('Authorization', `Bearer ${brandToken}`)
      .send({ enforcementStatus: 'CLOSED' });
    expect(brandStatusRes.status).toBe(403);

    // Inspector can issue notices, but cannot amend/reset statutory rules (controller-only)
    const inspectorRuleRes = await request(app)
      .post('/api/rules/reset')
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({});
    expect(inspectorRuleRes.status).toBe(403);

    const inspectorNoticeRes = await request(app)
      .post(`/api/inspections/${targetId}/alert`)
      .set('Authorization', `Bearer ${inspectorToken}`)
      .send({ recipientName: 'Quality Head' });
    expect(inspectorNoticeRes.status).toBe(200);

    // Controller can reset/amend statutory rules
    const controllerRuleRes = await request(app)
      .post('/api/rules/reset')
      .set('Authorization', `Bearer ${controllerToken}`)
      .send({});
    expect(controllerRuleRes.status).toBe(200);
  });

  it('supports cookie-based sessions via /api/auth/login, /api/auth/me, and /api/auth/logout', async () => {
    const app = createApp({
      aiClient: null,
      jwtSecret: TEST_SECRET,
      authAccounts: TEST_ACCOUNTS,
    });

    const agent = request.agent(app);

    const unauthMe = await agent.get('/api/auth/me');
    expect(unauthMe.status).toBe(200);
    expect(unauthMe.body.authenticated).toBe(false);

    const badPass = await agent
      .post('/api/auth/login')
      .send({ email: 'controller@test.local', password: 'wrong-password' });
    expect(badPass.status).toBe(401);

    const login = await agent
      .post('/api/auth/login')
      .send({ email: 'controller@test.local', password: 'controller-pass' });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('controller');

    const authMe = await agent.get('/api/auth/me');
    expect(authMe.body.authenticated).toBe(true);
    expect(authMe.body.user.email).toBe('controller@test.local');

    const logout = await agent.post('/api/auth/logout');
    expect(logout.status).toBe(200);

    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.body.authenticated).toBe(false);
  });
});
