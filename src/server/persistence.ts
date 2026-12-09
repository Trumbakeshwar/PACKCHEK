import { Pool } from 'pg';
import { z } from 'zod';
import {
  ActivityEvent,
  DynamicRulesDataset,
  InspectionRecord,
} from '../types/metrology.ts';
import { ALLOWED_CATEGORIES, GeminiDeclarationExtractionSchema } from '../utils/scanEngine.ts';

export type PersistenceMode = 'in-memory' | 'postgres' | 'neon-rest';

export interface PersistenceStatus {
  configured: boolean;
  mode: PersistenceMode;
  healthy: boolean;
  note: string;
  error?: string;
}

export interface PersistenceStore {
  init(
    seedInspections: InspectionRecord[],
    seedActivities: ActivityEvent[],
    seedRules: DynamicRulesDataset
  ): Promise<PersistenceStatus>;
  getStatus(): PersistenceStatus;
  loadInspections(): Promise<InspectionRecord[]>;
  saveInspection(record: InspectionRecord): Promise<void>;
  updateInspection(record: InspectionRecord): Promise<void>;
  loadActivities(): Promise<ActivityEvent[]>;
  saveActivity(activity: ActivityEvent): Promise<void>;
  loadRulesDataset(): Promise<DynamicRulesDataset | null>;
  saveRulesDataset(dataset: DynamicRulesDataset): Promise<void>;
  resetSeedData(
    inspections: InspectionRecord[],
    activities: ActivityEvent[]
  ): Promise<void>;
  close?(): Promise<void>;
}

export const UpdateInspectionSchema = z
  .object({
    enforcementStatus: z
      .enum(['PENDING_REVIEW', 'NOTICE_ISSUED', 'COMPOUNDED', 'CLOSED'])
      .optional(),
    inspectorNotes: z.string().max(4000).optional(),
    jurisdiction: z.string().min(1).max(200).optional(),
    declarations: z.array(GeminiDeclarationExtractionSchema).optional(),
  })
  .strict();

export const ConveyorSyncPayloadSchema = z.object({
  escalate: z.boolean().optional().default(false),
  inspection: z.object({
    id: z.string().min(1).max(120).optional(),
    inspectionDate: z.string().optional(),
    inspectorId: z.string().optional(),
    inspectorName: z.string().optional(),
    jurisdiction: z.string().optional(),
    productName: z.string().min(1).max(200),
    brandName: z.string().max(200).optional(),
    category: z.enum(ALLOWED_CATEGORIES).optional(),
    batchNumber: z.string().max(100).optional(),
    barcode: z.string().max(100).optional(),
    imageUrl: z.string().optional(),
    declarations: z.array(GeminiDeclarationExtractionSchema).default([]),
    inspectorNotes: z.string().max(4000).optional(),
    source: z.enum(['GEMINI', 'SAMPLE_DEMO', 'MANUAL']).optional(),
    modelName: z.string().nullable().optional(),
    analysedAt: z.string().optional(),
    confidence: z.number().min(0).max(100).nullable().optional(),
    imageRef: z.string().optional(),
    rulesVersionApplied: z.string().optional(),
    rulesSyncedAtApplied: z.string().optional(),
  }),
});

export class InMemoryPersistenceStore implements PersistenceStore {
  private inspections: InspectionRecord[] = [];
  private activities: ActivityEvent[] = [];
  private rulesDataset: DynamicRulesDataset | null = null;
  private status: PersistenceStatus;

  constructor(
    note = 'DATABASE_URL is not configured — running with ephemeral in-memory state.'
  ) {
    this.status = {
      configured: false,
      mode: 'in-memory',
      healthy: true,
      note,
    };
  }

  async init(
    seedInspections: InspectionRecord[],
    seedActivities: ActivityEvent[],
    seedRules: DynamicRulesDataset
  ): Promise<PersistenceStatus> {
    if (this.inspections.length === 0) {
      this.inspections = seedInspections.map((r) => ({ ...r }));
    }
    if (this.activities.length === 0) {
      this.activities = seedActivities.map((a) => ({ ...a }));
    }
    if (!this.rulesDataset) {
      this.rulesDataset = JSON.parse(JSON.stringify(seedRules));
    }
    return this.status;
  }

  getStatus(): PersistenceStatus {
    return this.status;
  }

  async loadInspections(): Promise<InspectionRecord[]> {
    return this.inspections;
  }

  async saveInspection(record: InspectionRecord): Promise<void> {
    const idx = this.inspections.findIndex((i) => i.id === record.id);
    if (idx >= 0) {
      this.inspections[idx] = record;
    } else {
      this.inspections.unshift(record);
    }
  }

  async updateInspection(record: InspectionRecord): Promise<void> {
    const idx = this.inspections.findIndex((i) => i.id === record.id);
    if (idx >= 0) {
      this.inspections[idx] = record;
    } else {
      this.inspections.unshift(record);
    }
  }

  async loadActivities(): Promise<ActivityEvent[]> {
    return this.activities;
  }

  async saveActivity(activity: ActivityEvent): Promise<void> {
    this.activities.unshift(activity);
  }

  async loadRulesDataset(): Promise<DynamicRulesDataset | null> {
    return this.rulesDataset;
  }

  async saveRulesDataset(dataset: DynamicRulesDataset): Promise<void> {
    this.rulesDataset = JSON.parse(JSON.stringify(dataset));
  }

  async resetSeedData(
    inspections: InspectionRecord[],
    activities: ActivityEvent[]
  ): Promise<void> {
    this.inspections = inspections.map((r) => ({ ...r }));
    this.activities = activities.map((a) => ({ ...a }));
  }
}

export class PostgresPersistenceStore implements PersistenceStore {
  private pool: Pool;
  private status: PersistenceStatus = {
    configured: true,
    mode: 'postgres',
    healthy: false,
    note: 'Initializing PostgreSQL connection...',
  };
  private fallback = new InMemoryPersistenceStore();

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 5000,
    });
  }

  async init(
    seedInspections: InspectionRecord[],
    seedActivities: ActivityEvent[],
    seedRules: DynamicRulesDataset
  ): Promise<PersistenceStatus> {
    await this.fallback.init(seedInspections, seedActivities, seedRules);
    try {
      await this.pool.query(`
        CREATE TABLE IF NOT EXISTS lm_inspections (
          id TEXT PRIMARY KEY,
          inspection_date TIMESTAMPTZ NOT NULL,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS lm_activities (
          id TEXT PRIMARY KEY,
          event_timestamp TIMESTAMPTZ NOT NULL,
          payload JSONB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS lm_rules_state (
          id TEXT PRIMARY KEY,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      const { rows: existingInsp } = await this.pool.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM lm_inspections'
      );
      if (Number(existingInsp[0]?.count || 0) === 0) {
        for (const record of seedInspections) {
          await this.pool.query(
            'INSERT INTO lm_inspections (id, inspection_date, payload) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING',
            [record.id, record.inspectionDate, JSON.stringify(record)]
          );
        }
      }

      const { rows: existingAct } = await this.pool.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM lm_activities'
      );
      if (Number(existingAct[0]?.count || 0) === 0) {
        for (const act of seedActivities) {
          await this.pool.query(
            'INSERT INTO lm_activities (id, event_timestamp, payload) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING',
            [act.id, act.timestamp, JSON.stringify(act)]
          );
        }
      }

      const { rows: existingRules } = await this.pool.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM lm_rules_state'
      );
      if (Number(existingRules[0]?.count || 0) === 0) {
        await this.pool.query(
          'INSERT INTO lm_rules_state (id, payload) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING',
          ['active', JSON.stringify(seedRules)]
        );
      }

      this.status = {
        configured: true,
        mode: 'postgres',
        healthy: true,
        note: 'PostgreSQL persistent storage connected and schema verified.',
      };
    } catch (err: any) {
      this.status = {
        configured: true,
        mode: 'postgres',
        healthy: false,
        note: 'PostgreSQL configured but connection/migration failed.',
        error: err?.message || 'Database connection failed',
      };
    }
    return this.status;
  }

  getStatus(): PersistenceStatus {
    return this.status;
  }

  async loadInspections(): Promise<InspectionRecord[]> {
    if (!this.status.healthy) return this.fallback.loadInspections();
    const { rows } = await this.pool.query<{ payload: InspectionRecord }>(
      'SELECT payload FROM lm_inspections ORDER BY inspection_date DESC'
    );
    return rows.map((r) => r.payload);
  }

  async saveInspection(record: InspectionRecord): Promise<void> {
    await this.fallback.saveInspection(record);
    if (!this.status.healthy) return;
    await this.pool.query(
      'INSERT INTO lm_inspections (id, inspection_date, payload, updated_at) VALUES ($1, $2, $3::jsonb, NOW()) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()',
      [record.id, record.inspectionDate, JSON.stringify(record)]
    );
  }

  async updateInspection(record: InspectionRecord): Promise<void> {
    await this.saveInspection(record);
  }

  async loadActivities(): Promise<ActivityEvent[]> {
    if (!this.status.healthy) return this.fallback.loadActivities();
    const { rows } = await this.pool.query<{ payload: ActivityEvent }>(
      'SELECT payload FROM lm_activities ORDER BY event_timestamp DESC'
    );
    return rows.map((r) => r.payload);
  }

  async saveActivity(activity: ActivityEvent): Promise<void> {
    await this.fallback.saveActivity(activity);
    if (!this.status.healthy) return;
    await this.pool.query(
      'INSERT INTO lm_activities (id, event_timestamp, payload) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload',
      [activity.id, activity.timestamp, JSON.stringify(activity)]
    );
  }

  async loadRulesDataset(): Promise<DynamicRulesDataset | null> {
    if (!this.status.healthy) return this.fallback.loadRulesDataset();
    const { rows } = await this.pool.query<{ payload: DynamicRulesDataset }>(
      'SELECT payload FROM lm_rules_state WHERE id = $1',
      ['active']
    );
    return rows[0]?.payload || null;
  }

  async saveRulesDataset(dataset: DynamicRulesDataset): Promise<void> {
    await this.fallback.saveRulesDataset(dataset);
    if (!this.status.healthy) return;
    await this.pool.query(
      'INSERT INTO lm_rules_state (id, payload, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()',
      ['active', JSON.stringify(dataset)]
    );
  }

  async resetSeedData(
    inspections: InspectionRecord[],
    activities: ActivityEvent[]
  ): Promise<void> {
    await this.fallback.resetSeedData(inspections, activities);
    if (!this.status.healthy) return;
    await this.pool.query('DELETE FROM lm_inspections');
    await this.pool.query('DELETE FROM lm_activities');
    for (const record of inspections) {
      await this.pool.query(
        'INSERT INTO lm_inspections (id, inspection_date, payload) VALUES ($1, $2, $3::jsonb)',
        [record.id, record.inspectionDate, JSON.stringify(record)]
      );
    }
    for (const act of activities) {
      await this.pool.query(
        'INSERT INTO lm_activities (id, event_timestamp, payload) VALUES ($1, $2, $3::jsonb)',
        [act.id, act.timestamp, JSON.stringify(act)]
      );
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export class NeonRestPersistenceStore implements PersistenceStore {
  private baseUrl: string;
  private apiToken?: string;
  private status: PersistenceStatus = {
    configured: true,
    mode: 'neon-rest',
    healthy: false,
    note: 'Probing Neon PostgREST endpoint...',
  };
  private fallback = new InMemoryPersistenceStore();

  constructor(baseUrl: string, apiToken?: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiToken = apiToken?.trim() || undefined;
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiToken) {
      headers.Authorization = `Bearer ${this.apiToken}`;
    }
    return headers;
  }

  async init(
    seedInspections: InspectionRecord[],
    seedActivities: ActivityEvent[],
    seedRules: DynamicRulesDataset
  ): Promise<PersistenceStatus> {
    await this.fallback.init(seedInspections, seedActivities, seedRules);
    try {
      const resp = await fetch(`${this.baseUrl}/lm_inspections?select=id&limit=1`, {
        method: 'GET',
        headers: this.getHeaders(),
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        this.status = {
          configured: true,
          mode: 'neon-rest',
          healthy: true,
          note: 'Neon Data API REST endpoint connected and lm_inspections table reachable.',
        };
      } else {
        this.status = {
          configured: true,
          mode: 'neon-rest',
          healthy: false,
          note: `Neon Data API reachable but returned HTTP ${resp.status}. Ensure lm_inspections / lm_activities / lm_rules_state tables and REST token exist, or provide a postgres:// DATABASE_URL.`,
          error: `HTTP ${resp.status}`,
        };
      }
    } catch (err: any) {
      this.status = {
        configured: true,
        mode: 'neon-rest',
        healthy: false,
        note: 'Neon Data API REST endpoint unreachable from server.',
        error: err?.message || 'Fetch error',
      };
    }
    return this.status;
  }

  getStatus(): PersistenceStatus {
    return this.status;
  }

  async loadInspections(): Promise<InspectionRecord[]> {
    if (!this.status.healthy) return this.fallback.loadInspections();
    const resp = await fetch(`${this.baseUrl}/lm_inspections?select=payload&order=inspection_date.desc`, {
      headers: this.getHeaders(),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return this.fallback.loadInspections();
    try {
      const rows = (await resp.json()) as Array<{ payload: InspectionRecord }>;
      return rows.length > 0 ? rows.map((r) => r.payload) : this.fallback.loadInspections();
    } catch {
      return this.fallback.loadInspections();
    }
  }

  async saveInspection(record: InspectionRecord): Promise<void> {
    await this.fallback.saveInspection(record);
    if (!this.status.healthy) return;
    await fetch(`${this.baseUrl}/lm_inspections`, {
      method: 'POST',
      headers: {
        ...this.getHeaders(),
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: record.id,
        inspection_date: record.inspectionDate,
        payload: record,
      }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  }

  async updateInspection(record: InspectionRecord): Promise<void> {
    await this.saveInspection(record);
  }

  async loadActivities(): Promise<ActivityEvent[]> {
    if (!this.status.healthy) return this.fallback.loadActivities();
    const resp = await fetch(`${this.baseUrl}/lm_activities?select=payload&order=event_timestamp.desc`, {
      headers: this.getHeaders(),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return this.fallback.loadActivities();
    try {
      const rows = (await resp.json()) as Array<{ payload: ActivityEvent }>;
      return rows.length > 0 ? rows.map((r) => r.payload) : this.fallback.loadActivities();
    } catch {
      return this.fallback.loadActivities();
    }
  }

  async saveActivity(activity: ActivityEvent): Promise<void> {
    await this.fallback.saveActivity(activity);
    if (!this.status.healthy) return;
    await fetch(`${this.baseUrl}/lm_activities`, {
      method: 'POST',
      headers: {
        ...this.getHeaders(),
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: activity.id,
        event_timestamp: activity.timestamp,
        payload: activity,
      }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  }

  async loadRulesDataset(): Promise<DynamicRulesDataset | null> {
    if (!this.status.healthy) return this.fallback.loadRulesDataset();
    const resp = await fetch(`${this.baseUrl}/lm_rules_state?id=eq.active&select=payload`, {
      headers: this.getHeaders(),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return this.fallback.loadRulesDataset();
    try {
      const rows = (await resp.json()) as Array<{ payload: DynamicRulesDataset }>;
      return rows[0]?.payload || null;
    } catch {
      return this.fallback.loadRulesDataset();
    }
  }

  async saveRulesDataset(dataset: DynamicRulesDataset): Promise<void> {
    await this.fallback.saveRulesDataset(dataset);
    if (!this.status.healthy) return;
    await fetch(`${this.baseUrl}/lm_rules_state`, {
      method: 'POST',
      headers: {
        ...this.getHeaders(),
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: 'active',
        payload: dataset,
      }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  }

  async resetSeedData(
    inspections: InspectionRecord[],
    activities: ActivityEvent[]
  ): Promise<void> {
    await this.fallback.resetSeedData(inspections, activities);
  }
}

export function createPersistenceStore(
  databaseUrl?: string,
  neonToken?: string
): PersistenceStore {
  const url = (databaseUrl || '').trim();
  if (!url) {
    return new InMemoryPersistenceStore();
  }
  if (/^postgres(ql)?:\/\//i.test(url)) {
    return new PostgresPersistenceStore(url);
  }
  if (/^https?:\/\//i.test(url)) {
    return new NeonRestPersistenceStore(url, neonToken);
  }
  return new InMemoryPersistenceStore(
    `Unsupported DATABASE_URL scheme; expected postgres:// or https:// Neon REST endpoint.`
  );
}
