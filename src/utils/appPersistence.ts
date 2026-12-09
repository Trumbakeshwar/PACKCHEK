import { DynamicRulesDataset, InspectionRecord, SyntheticDatasetRecord } from '../types/metrology';

const DATASET_STORAGE_KEY = 'lm_pcc_active_dataset_v1';
const INSPECTIONS_STORAGE_KEY = 'lm_pcc_recent_inspections_v1';
const USER_ROLE_STORAGE_KEY = 'lm_pcc_user_role_v1';
const QC_SESSION_STORAGE_KEY = 'lm_pcc_qc_station_session_v1';
const RULES_STORAGE_KEY = 'lm_pcc_active_rules_dataset_v1';

interface StoredDatasetPayload {
  sourceLabel: string;
  records: SyntheticDatasetRecord[];
}

export function loadPersistedDataset(): StoredDatasetPayload | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(DATASET_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDatasetPayload>;
    if (!parsed || !Array.isArray(parsed.records) || parsed.records.length === 0) {
      return null;
    }
    return {
      sourceLabel: typeof parsed.sourceLabel === 'string' ? parsed.sourceLabel : 'Saved Dataset',
      records: parsed.records,
    };
  } catch {
    return null;
  }
}

export function savePersistedDataset(
  records: SyntheticDatasetRecord[],
  sourceLabel: string
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    // Cap persisted records cleanly so large 1,000-row custom CSVs stay well within localStorage quota
    const trimmed = records.slice(0, 350);
    const payload: StoredDatasetPayload = {
      sourceLabel:
        records.length > trimmed.length
          ? `${sourceLabel} (Top ${trimmed.length} cached)`
          : sourceLabel,
      records: trimmed,
    };
    window.localStorage.setItem(DATASET_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Fallback: store a smaller slice if storage quota is tight
    try {
      window.localStorage.setItem(
        DATASET_STORAGE_KEY,
        JSON.stringify({ sourceLabel, records: records.slice(0, 50) })
      );
    } catch {
      // Ignore unrecoverable quota errors
    }
  }
}

export function clearPersistedDataset(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(DATASET_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadPersistedRulesDataset(): DynamicRulesDataset | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(RULES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DynamicRulesDataset>;
    if (
      !parsed ||
      typeof parsed.version !== 'string' ||
      !Array.isArray(parsed.rules) ||
      !Array.isArray(parsed.penaltySchedule) ||
      !Array.isArray(parsed.prohibitedIngredients)
    ) {
      return null;
    }
    return parsed as DynamicRulesDataset;
  } catch {
    return null;
  }
}

export function savePersistedRulesDataset(dataset: DynamicRulesDataset): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(dataset));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearPersistedRulesDataset(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(RULES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function sanitizeInspectionForStorage(rec: InspectionRecord): InspectionRecord {
  const imageUrl =
    typeof rec.imageUrl === 'string' &&
    rec.imageUrl.startsWith('data:image') &&
    rec.imageUrl.length > 48_000
      ? ''
      : rec.imageUrl;
  return {
    ...rec,
    imageUrl,
  };
}

export function loadPersistedInspections(): InspectionRecord[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(INSPECTIONS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed as InspectionRecord[];
  } catch {
    return null;
  }
}

export function savePersistedInspections(records: InspectionRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const compact = records.slice(0, 20).map(sanitizeInspectionForStorage);
    window.localStorage.setItem(INSPECTIONS_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    try {
      const minimal = records.slice(0, 6).map((r) => ({ ...r, imageUrl: '' }));
      window.localStorage.setItem(INSPECTIONS_STORAGE_KEY, JSON.stringify(minimal));
    } catch {
      // Ignore quota failures
    }
  }
}

export function loadPersistedUserRole(): 'inspector' | 'brand' | 'controller' | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(USER_ROLE_STORAGE_KEY);
    if (raw === 'inspector' || raw === 'brand' || raw === 'controller') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export function savePersistedUserRole(role: 'inspector' | 'brand' | 'controller'): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(USER_ROLE_STORAGE_KEY, role);
  } catch {
    // Ignore storage errors
  }
}

export function clearAllDemoStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const keys = [
    DATASET_STORAGE_KEY,
    INSPECTIONS_STORAGE_KEY,
    USER_ROLE_STORAGE_KEY,
    QC_SESSION_STORAGE_KEY,
    RULES_STORAGE_KEY,
  ];
  for (const key of keys) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }
}
