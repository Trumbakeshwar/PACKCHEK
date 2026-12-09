import {
  DatasetGroundTruthMatch,
  Gs1ValidationResult,
  InspectionRecord,
  OverallVerdict,
  ScanQualityStatus,
  ScanSourceMode,
} from './metrology';

export type CameraSourceType = 'WEBCAM' | 'STREAM_URL' | 'SIM_CAM_01' | 'SIM_CAM_02' | 'SIM_CAM_03';

export type ConveyorTriggerMode = 'PHOTO_EYE' | 'CONTINUOUS_FPS' | 'MANUAL_PULSE';

export type AndonColor = 'GREEN' | 'AMBER' | 'RED';

export type OpticalFaultCode =
  | 'OPT-BLUR-01'
  | 'OPT-GLARE-02'
  | 'OPT-EXPOSURE-03'
  | 'CAM-DISCONNECT-04'
  | 'HARNESS-TIMEOUT-05';

export type ConveyorEvaluationOutcome = 'PASS' | 'LM_PCR_VIOLATION' | 'OPTICAL_UNCERTAIN';

export type RoiStabilityState = 'EMPTY' | 'MOVING' | 'STABLE';

export type LiveInspectionStatusBadge =
  | 'STANDBY'
  | 'SCANNING'
  | 'QR_DETECTED'
  | 'ANALYZING_LABEL'
  | 'PASS'
  | 'FAIL'
  | 'NEEDS_MANUAL_REVIEW';

export interface NormalizedBox {
  x: number; // 0..1 normalized left
  y: number; // 0..1 normalized top
  width: number; // 0..1 normalized width
  height: number; // 0..1 normalized height
}

export interface Point2D {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
}

export interface QrExtractedMetadata {
  payloadType:
    | 'GS1_DIGITAL_LINK'
    | 'QR_JSON_METADATA'
    | 'GS1_AI_STRING'
    | 'HTTPS_URL'
    | 'GTIN_NUMERIC'
    | 'PLAIN_TEXT';
  gtin?: string;
  batch?: string;
  mrp?: string;
  mfgDate?: string;
  expDate?: string;
  urlValid?: boolean;
  resolvedSummary?: string;
}

export interface QrLabelConsistencyCheck {
  field: 'Batch Number' | 'MRP (₹)' | 'GTIN / Product' | 'Mfg / Expiry Date';
  qrValue: string | null;
  labelValue: string | null;
  status: 'MATCHED' | 'MISMATCH' | 'QR_ONLY' | 'LABEL_ONLY' | 'UNAVAILABLE';
  note: string;
}

export interface LiveCameraInspectionSnapshot {
  timestamp: string;
  statusBadge: LiveInspectionStatusBadge;
  verdictLabel: 'COMPLIANT' | 'NON-COMPLIANT' | 'NEEDS MANUAL REVIEW' | 'SCANNING';
  roiState: RoiStabilityState;
  qrDetected: boolean;
  qrRawText: string | null;
  qrFormat: string | null;
  qrBoundingBox?: NormalizedBox;
  qrCorners?: Point2D[];
  qrMetadata?: QrExtractedMetadata;
  qrQualityNote?: string;
  gs1Validation: Gs1ValidationResult | null;
  inspectionRecord: InspectionRecord | null;
  consistencyChecks: QrLabelConsistencyCheck[];
  violations: string[];
  aiAnalysisError?: string | null;
  sourceMode?: ScanSourceMode;
  qualityStatus?: ScanQualityStatus;
  qualityHints?: string[];
  fallbackReason?: string | null;
  rawText?: string | null;
  frameFingerprint?: string | null;
  datasetMatch?: DatasetGroundTruthMatch | null;
}

export interface LiveAutoReport {
  id: string;
  generatedAt: string;
  sequenceNumber: number;
  frameFingerprint: string | null;
  productName: string;
  brandName: string;
  category: InspectionRecord['category'];
  verdict: OverallVerdict;
  complianceScore: number | null;
  qualityStatus?: ScanQualityStatus;
  sourceMode?: ScanSourceMode;
  confidence?: number | null;
  extractedFieldsSummary: string[];
  rawText?: string | null;
  snapshotDataUrl: string;
  syncedToRepository: boolean;
  record: InspectionRecord;
}

export interface OpticalMetrics {
  brightnessMean: number; // 0 - 255
  contrastStdDev: number; // 0 - 128
  sharpnessScore: number; // 0 - 100 (Laplacian edge gradient)
  glarePercent: number; // 0 - 100 (% overexposed pixels)
  isOccluded: boolean;
  motionBlurRisk: boolean;
  recommendedShutterNote: string;
}

export interface WiringHarnessChannel {
  channelId: 'CH1' | 'CH2' | 'CH3' | 'CH4';
  label: string;
  pinSpec: string;
  voltage: string;
  status: 'CONTINUITY_OK' | 'FAULT' | 'BUSY';
  lastCheckedAt: string;
  latencyMs: number;
}

export interface ActuatorState {
  pusherState: 'IDLE' | 'EXTENDED_REJECT';
  stopperGateState: 'OPEN' | 'HOLDING_RESCAN';
  andonLight: AndonColor;
  rejectBinCount: number;
  rejectBinCapacity: number;
  totalPassed: number;
  totalUncertainRetries: number;
  lastCommandLabel: string;
  lastCommandAt: string | null;
}

export interface HardwareBridgeConfig {
  protocol: 'WEBSOCKET' | 'HTTP_WEBHOOK';
  endpointUrl: string;
  dryRunSafeMode: boolean;
  connected: boolean;
}

export interface ActuatorCommandLog {
  id: string;
  timestamp: string;
  command: 'PASS_CONTINUE' | 'TRIGGER_REJECT_DIVERTER' | 'HOLD_GATE_RESCAN' | 'ANDON_FAULT_RED';
  channel: string;
  payloadSummary: string;
  deliveryMode: 'DRY_RUN' | 'DISPATCHED' | 'FAILED';
  errorNote?: string;
}

export interface OpticalFaultAlert {
  id: string;
  code: OpticalFaultCode;
  severity: 'WARNING' | 'CRITICAL';
  title: string;
  recommendedAction: string;
  cameraSource: string;
  timestamp: string;
  snapshotDataUrl?: string;
  acknowledged: boolean;
  resolved: boolean;
}

export interface OperatorMessage {
  id: string;
  timestamp: string;
  sender: 'LINE_AI_WATCHDOG' | 'OPERATOR' | 'SUPERVISOR';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  faultCode?: OpticalFaultCode;
  text: string;
  snapshotDataUrl?: string;
  acknowledged: boolean;
  resolved: boolean;
}

export interface ConveyorInspectionEvent {
  id: string;
  timestamp: string;
  sequenceNumber: number;
  cameraSource: string;
  productName: string;
  brandName: string;
  category: InspectionRecord['category'];
  batchNumber: string;
  barcode: string;
  decodedBarcodeRaw?: string;
  decodedSymbology?: string;
  qrScanSource?: 'LIVE_DECODE' | 'SIMULATED_QR_DECODE' | 'AI_VISION' | 'NOT_DETECTED';
  consistencyMismatchCount?: number;
  outcome: ConveyorEvaluationOutcome;
  verdict: OverallVerdict;
  complianceScore: number | null;
  potentialFineInr: number;
  violationsSummary: string[];
  actuatorActionTaken: string;
  retryAttempts: number;
  opticalMetrics: OpticalMetrics;
  snapshotDataUrl: string;
  frameFingerprint?: string | null;
  syncedToRepository: boolean;
  escalatedToAlerts: boolean;
  repositoryInspectionId?: string;
  recordDraft: InspectionRecord;
}
