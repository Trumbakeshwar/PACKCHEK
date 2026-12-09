# Legal Metrology Compliance Inspector (LM-Scan India)

Full-stack compliance inspection portal (React + TypeScript + Vite frontend, Express `server.ts` backend, server-side `@google/genai` vision integration) for inspecting packaged commodity labels against the Legal Metrology (Packaged Commodities) Rules, 2011 and Legal Metrology Act, 2009.

> **Regulatory Disclaimer:** Ruleset entries, penalty schedules, and statutory notice templates included in this application are provided for operational reference only and **require verification against official Government of India Gazette notifications** before legal enforcement action.

---

## 1. Prerequisites

- Node.js `>= 20` and `npm`
- Optional external service credentials (see `.env.example`)

---

## 2. Environment Setup

Copy `.env.example` to `.env` and populate values as needed. Missing external credentials never fall back to fabricated live results — unconfigured integrations return explicit unconfigured/failure states.

```bash
cp .env.example .env
```

Required / supported variables in `.env.example`:
- `GEMINI_API_KEY` — Server-side Google Gemini API key (required for `/api/scan` and `/api/rules/sync`)
- `GEMINI_MODEL` — Gemini model ID (defaults to `gemini-4-hydrogen`)
- `DATABASE_URL` — PostgreSQL/SQL connection string (when persistence is enabled)
- `JWT_SECRET` — Session/JWT signing secret
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — Optional SMTP relay for notice dispatch
- `GS1_API_URL`, `GS1_API_KEY` — Optional GS1 registry API configuration
- `PLC_BRIDGE_URL` — Optional industrial PLC/actuator WebSocket/HTTP endpoint (**dry-run safe mode is enabled by default**)
- `APP_URL` — Public application origin

---

## 3. Clean Install

```bash
npm ci
```

---

## 4. Database Persistence, Authentication & Integrations

- **Database Persistence (`src/server/persistence.ts`)**: When `DATABASE_URL` is configured (`postgresql://` or Neon REST `https://.../rest/v1`), the server automatically initializes and persists `lm_inspections`, `lm_activities`, and `lm_rules_state` using parameterized queries (`pg.Pool`) or Neon REST endpoints, seeding initial `SAMPLE_DEMO` preview records (`src/data/samplePackages.ts`) and baseline `INITIAL_RULES_DATASET` (`src/data/rulesData.ts`) only when empty. When `DATABASE_URL` is unset, it uses an explicit `in-memory` store (`configured: false`).
- **Authentication & RBAC (`src/server/auth.ts`)**: Protected enforcement, rule-amendment, conveyor-sync, and PLC actuator endpoints enforce signed HS256 JWT sessions (`JWT_SECRET`, returning `503` when missing) and server-side roles (`inspector`, `controller`, `brand`).
- **SMTP, GS1 & PLC Safety**: Outbound statutory notice emails (`src/server/mailer.ts`), external GS1 registry lookups (`src/server/gs1Provider.ts`), and conveyor PLC actuator dispatch (`src/server/plcBridge.ts`, Dry-Run Safe Mode enforced by default with explicit live confirmation & URL safety guards) return explicit `NOT_CONFIGURED` / `FAILED` states whenever credentials are absent or unreachable.
- **System Diagnostics**: Check `GET /api/system/status` (non-secret status flags only) or `GET /api/conveyor/bridge-config`.

---

## 5. Verification Commands (Typecheck, Lint, Build, Test)

```bash
npm run typecheck
npm run lint
npm run build
npm test
```

Or run the full Phase 0 verification chain:

```bash
npm ci && npm run typecheck && npm run lint && npm run build && npm test
```

---

## 6. Running the Application

Development & full-stack server (port `3000`):

```bash
npm run dev
```

Production build + start:

```bash
npm run build
npm start
```
