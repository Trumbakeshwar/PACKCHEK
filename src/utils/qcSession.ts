export interface QcStationSession {
  inspectorId: string;
  inspectorName: string;
  email: string;
  station: string;
  role: 'inspector' | 'brand' | 'controller';
  mode: 'DEMO' | 'SERVER_VERIFIED';
  signedInAt: string;
}

export const ASSEMBLY_LINE_STATIONS = [
  'Conveyor Line 01 - FMCG',
  'Conveyor Line 02 - Packaged Foods',
  'Conveyor Line 03 - Cosmetics & Personal Care',
  'Conveyor Line 04 - Pharmaceuticals & Health',
  'Conveyor Line 05 - Electronics Packaging',
] as const;

const QC_SESSION_STORAGE_KEY = 'lm_pcc_qc_station_session_v1';

export function loadQcStationSession(): QcStationSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(QC_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QcStationSession>;
    if (!parsed || typeof parsed.inspectorId !== 'string' || typeof parsed.station !== 'string') {
      return null;
    }
    return {
      inspectorId: parsed.inspectorId,
      inspectorName: parsed.inspectorName || 'QC Station Inspector',
      email: parsed.email || 'inspector@lmpcr.gov.in',
      station: parsed.station,
      role:
        parsed.role === 'brand' || parsed.role === 'controller' ? parsed.role : 'inspector',
      mode: parsed.mode === 'SERVER_VERIFIED' ? 'SERVER_VERIFIED' : 'DEMO',
      signedInAt: parsed.signedInAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveQcStationSession(session: QcStationSession): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(QC_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}

export function clearQcStationSession(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(QC_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
