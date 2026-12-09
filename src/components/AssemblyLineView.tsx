import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Camera,
  Play,
  Pause,
  Zap,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Radio,
  Cable,
  Sliders,
  Send,
  Trash2,
  RefreshCw,
  Eye,
  Database,
  BellRing,
  FileText,
  Sparkles,
  Wifi,
  WifiOff,
  Lock,
  Check,
  MessageSquare,
  Upload,
  ExternalLink,
  AlertCircle,
  QrCode,
  Download,
  FileSpreadsheet,
} from 'lucide-react';
import {
  ActivityEvent,
  DynamicRulesDataset,
  Gs1ValidationResult,
  InspectionRecord,
  SyntheticDatasetRecord,
} from '../types/metrology';
import type {
  ActuatorCommandLog,
  ActuatorState,
  AndonColor,
  CameraSourceType,
  ConveyorInspectionEvent,
  ConveyorTriggerMode,
  HardwareBridgeConfig,
  LiveAutoReport,
  LiveCameraInspectionSnapshot,
  LiveInspectionStatusBadge,
  NormalizedBox,
  OperatorMessage,
  OpticalFaultAlert,
  OpticalFaultCode,
  OpticalMetrics,
  Point2D,
  RoiStabilityState,
  WiringHarnessChannel,
} from '../types/conveyor';
import {
  analyzeCanvasOpticalHealth,
  CONVEYOR_PACKAGE_TEMPLATES,
  drawSimulatedConveyorFrame,
  evaluateConveyorFrame,
  evaluateRealCameraConveyorFrame,
} from '../utils/conveyorOpticalAnalyzer';
import {
  matchScanAgainstDataset,
  PRELOADED_LEGAL_METROLOGY_DATASET,
  syntheticRecordToConveyorSpec,
} from '../data/legalMetrologyDataset';
import {
  decodeBarcodeOrQrFromCanvas,
  DecodedSymbologyResult,
} from '../utils/barcodeScanner';
import {
  computeCanvasFrameFingerprint,
  hasFrameChangedSignificantly,
} from '../utils/frameFingerprint';
import type { VisionWorkerRequest, VisionWorkerResponse } from '../workers/qrVisionWorker';
import { LiveInspectionDetailPanel } from './LiveInspectionDetailPanel';
import { useToast } from './ToastProvider';
import { compressCanvasToPayloadCap } from '../utils/imageTelemetry';
import { extractApiErrorMessage, safeParseJson } from '../utils/safeFetchJson';

interface AssemblyLineViewProps {
  addonEnabled: boolean;
  setAddonEnabled: (enabled: boolean) => void;
  rulesDataset: DynamicRulesDataset;
  onSyncInspectionToApp: (
    inspection: InspectionRecord,
    activity?: ActivityEvent,
    escalate?: boolean
  ) => void;
  onOpenReportModal: (inspection: InspectionRecord) => void;
  userRole: 'inspector' | 'brand' | 'controller';
  complianceDataset?: SyntheticDatasetRecord[];
  pendingDatasetSimId?: string | null;
  onClearPendingDatasetSim?: () => void;
}

const CANVAS_W = 640;
const CANVAS_H = 290;

// Central Region of Interest (ROI) in normalized [0..1] media coordinates
const ROI_NORM: NormalizedBox = { x: 0.16, y: 0.12, width: 0.68, height: 0.76 };

interface DrawRect {
  offsetX: number;
  offsetY: number;
  drawW: number;
  drawH: number;
}

interface LiveOverlayState {
  roiState: RoiStabilityState;
  statusBadge: LiveInspectionStatusBadge;
  qrBox?: NormalizedBox;
  qrCorners?: Point2D[];
  qrLabel?: string;
  qrSeenAt: number;
  isViolation: boolean;
  labelBoxes: Array<{
    ruleCode: string;
    box: { top: number; left: number; width: number; height: number };
    compliant: boolean;
  }>;
}

function drawMediaContain(
  ctx: CanvasRenderingContext2D,
  media: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): DrawRect {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, dstW, dstH);
  if (!srcW || !srcH) return { offsetX: 0, offsetY: 0, drawW: dstW, drawH: dstH };
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  const ox = (dstW - dw) / 2;
  const oy = (dstH - dh) / 2;
  ctx.drawImage(media, ox, oy, dw, dh);
  return { offsetX: ox, offsetY: oy, drawW: dw, drawH: dh };
}

function renderSourceToScratchCanvas(
  scratch: HTMLCanvasElement,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxDim = 1280,
  cropNorm?: NormalizedBox
): boolean {
  if (!srcW || !srcH) return false;
  const sx = cropNorm ? Math.max(0, Math.floor(cropNorm.x * srcW)) : 0;
  const sy = cropNorm ? Math.max(0, Math.floor(cropNorm.y * srcH)) : 0;
  const sw = cropNorm ? Math.max(1, Math.min(srcW - sx, Math.floor(cropNorm.width * srcW))) : srcW;
  const sh = cropNorm ? Math.max(1, Math.min(srcH - sy, Math.floor(cropNorm.height * srcH))) : srcH;

  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  scratch.width = Math.max(1, Math.round(sw * scale));
  scratch.height = Math.max(1, Math.round(sh * scale));
  const octx = scratch.getContext('2d', { willReadFrequently: true });
  if (!octx) return false;
  octx.fillStyle = '#ffffff';
  octx.fillRect(0, 0, scratch.width, scratch.height);
  octx.drawImage(source, sx, sy, sw, sh, 0, 0, scratch.width, scratch.height);
  return true;
}

/**
 * Draws the live computer-vision overlay on top of the active camera canvas:
 * 1) Central alignment ROI box with corner brackets
 * 2) Real-time QR / Barcode quad & bounding box (green/red)
 * 3) Label declaration bounding boxes when extracted by Gemini Vision
 * 4) Top-left live status badge
 */
function drawCanvasVisionOverlay(
  ctx: CanvasRenderingContext2D,
  rect: DrawRect,
  overlay: LiveOverlayState,
  isLiveCameraMode: boolean
) {
  const { offsetX, offsetY, drawW, drawH } = rect;
  const now = Date.now();
  const qrFresh = now - overlay.qrSeenAt < 1800;

  // 1. Central ROI Alignment Guide Box
  const rx = offsetX + ROI_NORM.x * drawW;
  const ry = offsetY + ROI_NORM.y * drawH;
  const rw = ROI_NORM.width * drawW;
  const rh = ROI_NORM.height * drawH;

  const roiColor =
    overlay.statusBadge === 'FAIL'
      ? '#ef4444'
      : overlay.statusBadge === 'PASS' || qrFresh
      ? '#10b981'
      : overlay.statusBadge === 'ANALYZING_LABEL' || overlay.roiState === 'MOVING'
      ? '#f59e0b'
      : isLiveCameraMode
      ? '#38bdf8'
      : 'rgba(148, 163, 184, 0.45)';

  ctx.save();
  ctx.strokeStyle = roiColor;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.setLineDash([]);

  // Corner brackets on ROI
  const bLen = 14;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(rx, ry + bLen);
  ctx.lineTo(rx, ry);
  ctx.lineTo(rx + bLen, ry);
  // Top-right
  ctx.moveTo(rx + rw - bLen, ry);
  ctx.lineTo(rx + rw, ry);
  ctx.lineTo(rx + rw, ry + bLen);
  // Bottom-right
  ctx.moveTo(rx + rw, ry + rh - bLen);
  ctx.lineTo(rx + rw, ry + rh);
  ctx.lineTo(rx + rw - bLen, ry + rh);
  // Bottom-left
  ctx.moveTo(rx + bLen, ry + rh);
  ctx.lineTo(rx, ry + rh);
  ctx.lineTo(rx, ry + rh - bLen);
  ctx.stroke();

  // ROI guide label
  ctx.font = 'bold 10px monospace';
  const roiTag = isLiveCameraMode
    ? `ALIGNMENT ROI · ${overlay.roiState}`
    : 'GANTRY INSPECTION ROI';
  const tagW = ctx.measureText(roiTag).width + 10;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fillRect(rx + 6, ry + 6, tagW, 16);
  ctx.fillStyle = roiColor;
  ctx.fillText(roiTag, rx + 11, ry + 17);

  // 2. Real-time QR / Barcode Bounding Polygon & Box
  if (qrFresh && (overlay.qrCorners?.length || overlay.qrBox)) {
    const qrColor = overlay.isViolation ? '#ef4444' : '#10b981';
    ctx.strokeStyle = qrColor;
    ctx.lineWidth = 2.5;

    if (overlay.qrCorners && overlay.qrCorners.length >= 3) {
      ctx.beginPath();
      overlay.qrCorners.forEach((pt, idx) => {
        const px = offsetX + pt.x * drawW;
        const py = offsetY + pt.y * drawH;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = overlay.isViolation
        ? 'rgba(239, 68, 68, 0.14)'
        : 'rgba(16, 185, 129, 0.14)';
      ctx.fill();
    } else if (overlay.qrBox) {
      const qx = offsetX + overlay.qrBox.x * drawW;
      const qy = offsetY + overlay.qrBox.y * drawH;
      const qw = overlay.qrBox.width * drawW;
      const qh = overlay.qrBox.height * drawH;
      ctx.strokeRect(qx, qy, qw, qh);
    }

    if (overlay.qrLabel) {
      const anchorX =
        offsetX + (overlay.qrBox?.x ?? overlay.qrCorners?.[0]?.x ?? 0.2) * drawW;
      const anchorY = Math.max(
        18,
        offsetY + (overlay.qrBox?.y ?? overlay.qrCorners?.[0]?.y ?? 0.2) * drawH - 6
      );
      const lblW = Math.min(260, ctx.measureText(overlay.qrLabel).width + 12);
      ctx.fillStyle = qrColor;
      ctx.fillRect(anchorX, anchorY - 14, lblW, 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(overlay.qrLabel.slice(0, 38), anchorX + 5, anchorY - 3);
    }
  }

  // 3. Label Declaration Bounding Boxes (from Gemini Vision)
  for (const item of overlay.labelBoxes.slice(0, 8)) {
    const bx = offsetX + (item.box.left / 100) * drawW;
    const by = offsetY + (item.box.top / 100) * drawH;
    const bw = (item.box.width / 100) * drawW;
    const bh = (item.box.height / 100) * drawH;
    ctx.strokeStyle = item.compliant ? 'rgba(16, 185, 129, 0.85)' : 'rgba(239, 68, 68, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, by, bw, bh);
  }

  // 4. Top-Left Live Status Badge Pill
  const badgeText =
    overlay.statusBadge === 'ANALYZING_LABEL'
      ? 'ANALYZING LABEL...'
      : overlay.statusBadge === 'PASS'
      ? 'PASS · COMPLIANT'
      : overlay.statusBadge === 'FAIL'
      ? 'FAIL · NON-COMPLIANT'
      : overlay.statusBadge === 'NEEDS_MANUAL_REVIEW'
      ? 'NEEDS MANUAL REVIEW'
      : overlay.statusBadge === 'QR_DETECTED'
      ? 'QR DETECTED'
      : overlay.statusBadge === 'SCANNING'
      ? 'SCANNING...'
      : 'STANDBY';
  const badgeColor =
    overlay.statusBadge === 'PASS'
      ? '#15803d'
      : overlay.statusBadge === 'FAIL'
      ? '#b91c1c'
      : overlay.statusBadge === 'ANALYZING_LABEL'
      ? '#1d4ed8'
      : overlay.statusBadge === 'QR_DETECTED'
      ? '#047857'
      : overlay.statusBadge === 'NEEDS_MANUAL_REVIEW'
      ? '#b45309'
      : '#334155';

  ctx.font = 'bold 11px monospace';
  const pillW = ctx.measureText(badgeText).width + 18;
  ctx.fillStyle = badgeColor;
  ctx.fillRect(10, 10, pillW, 22);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(badgeText, 19, 25);
  ctx.restore();
}

export const AssemblyLineView: React.FC<AssemblyLineViewProps> = ({
  addonEnabled,
  setAddonEnabled,
  rulesDataset,
  onSyncInspectionToApp,
  onOpenReportModal,
  complianceDataset,
  pendingDatasetSimId,
  onClearPendingDatasetSim,
}) => {
  const { showToast } = useToast();
  const activeDataset = complianceDataset && complianceDataset.length > 0
    ? complianceDataset
    : PRELOADED_LEGAL_METROLOGY_DATASET;
  const [selectedDatasetSimId, setSelectedDatasetSimId] = useState<string>('');
  // Camera & Conveyor Config
  const [cameraSource, setCameraSource] = useState<CameraSourceType>('SIM_CAM_01');
  const [streamUrl, setStreamUrl] = useState<string>('http://localhost:8081/video_feed.mjpg');
  const [webcamActive, setWebcamActive] = useState(false);
  const [isConnectingWebcam, setIsConnectingWebcam] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraErrorCode, setCameraErrorCode] = useState<
    'PERMISSION_DENIED' | 'NOT_FOUND' | 'IN_USE' | 'UNSUPPORTED' | 'OTHER' | null
  >(null);
  const [cameraPermissionState, setCameraPermissionState] = useState<
    'granted' | 'prompt' | 'denied' | 'unknown'
  >('unknown');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [localMediaFeed, setLocalMediaFeed] = useState<{
    type: 'video' | 'image';
    url: string;
    name: string;
  } | null>(null);

  const [isConveyorRunning, setIsConveyorRunning] = useState(false);
  const [triggerMode, setTriggerMode] = useState<ConveyorTriggerMode>('PHOTO_EYE');
  const [beltSpeedMPerMin, setBeltSpeedMPerMin] = useState<number>(24);
  const [targetLineRatePpm, setTargetLineRatePpm] = useState<number>(32);
  const [grabberFps, setGrabberFps] = useState<number>(1.5);
  const [autoEscalateCritical, setAutoEscalateCritical] = useState<boolean>(false);
  const [useServerAiAudit, setUseServerAiAudit] = useState<boolean>(false);

  // Fault Injection / Optical Health State
  const [injectedFault, setInjectedFault] = useState<OpticalFaultCode | null>(null);
  const [liveOpticalMetrics, setLiveOpticalMetrics] = useState<OpticalMetrics>({
    brightnessMean: 142,
    contrastStdDev: 48,
    sharpnessScore: 88,
    glarePercent: 1.2,
    isOccluded: false,
    motionBlurRisk: false,
    recommendedShutterNote: 'Nominal optical sync (1/1000s shutter locked)',
  });
  const [retryStatusText, setRetryStatusText] = useState<string | null>(null);

  // Actuator & Wiring Harness State
  const [actuatorState, setActuatorState] = useState<ActuatorState>({
    pusherState: 'IDLE',
    stopperGateState: 'OPEN',
    andonLight: 'GREEN',
    rejectBinCount: 0,
    rejectBinCapacity: 50,
    totalPassed: 0,
    totalUncertainRetries: 0,
    lastCommandLabel: 'IDLE — Awaiting Conveyor Start',
    lastCommandAt: null,
  });

  const [harnessChannels, setHarnessChannels] = useState<WiringHarnessChannel[]>(() => {
    const now = new Date().toISOString();
    return [
      {
        channelId: 'CH1',
        label: 'Photo-Eye Optical Trigger',
        pinSpec: 'PIN 1-2 · PNP',
        voltage: '24.0 V DC',
        status: 'CONTINUITY_OK',
        lastCheckedAt: now,
        latencyMs: 2,
      },
      {
        channelId: 'CH2',
        label: 'Camera Power / PoE+ Sync',
        pinSpec: 'PIN 3-4 · RJ45/PoE',
        voltage: '48.0 V DC',
        status: 'CONTINUITY_OK',
        lastCheckedAt: now,
        latencyMs: 4,
      },
      {
        channelId: 'CH3',
        label: 'Pneumatic Diverter Valve',
        pinSpec: 'PIN 5-6 · Solenoid',
        voltage: '24.0 V DC',
        status: 'CONTINUITY_OK',
        lastCheckedAt: now,
        latencyMs: 8,
      },
      {
        channelId: 'CH4',
        label: 'Andon Beacon Stack Light',
        pinSpec: 'PIN 7-8 · Relay Out',
        voltage: '24.0 V DC',
        status: 'CONTINUITY_OK',
        lastCheckedAt: now,
        latencyMs: 3,
      },
    ];
  });

  const [bridgeConfig, setBridgeConfig] = useState<HardwareBridgeConfig>({
    protocol: 'HTTP_WEBHOOK',
    endpointUrl: 'Server-managed PLC_BRIDGE_URL',
    dryRunSafeMode: true,
    connected: false,
  });
  const [liveActuationConfirmed, setLiveActuationConfirmed] = useState(false);
  const [pendingLiveConfirmation, setPendingLiveConfirmation] = useState(false);
  const [serverBridgeStatus, setServerBridgeStatus] = useState<{
    configured: boolean;
    dryRunDefault: boolean;
    endpointOrigin: string | null;
    ssrfAllowed: boolean;
    safetyNote: string;
  } | null>(null);
  const [commandLogs, setCommandLogs] = useState<ActuatorCommandLog[]>([]);

  // Optical Fault Alert & Operator Message Console State
  const [activeFaultAlert, setActiveFaultAlert] = useState<OpticalFaultAlert | null>(null);
  const [operatorMessages, setOperatorMessages] = useState<OperatorMessage[]>([
    {
      id: 'MSG-INIT-1',
      timestamp: new Date().toISOString(),
      sender: 'LINE_AI_WATCHDOG',
      severity: 'INFO',
      text: 'Assembly Line AI Optical Watchdog initialized. Anti-false-reject debounce (2-frame retry) and Wiring Harness CH1–CH4 continuity guard active.',
      acknowledged: true,
      resolved: true,
    },
  ]);
  const [customOperatorText, setCustomOperatorText] = useState('');
  const [customOperatorSeverity, setCustomOperatorSeverity] =
    useState<OperatorMessage['severity']>('WARNING');

  // Conveyor Inspection Log, Auto Reports & Dual-Pipeline Live State
  const [conveyorEvents, setConveyorEvents] = useState<ConveyorInspectionEvent[]>([]);
  const [autoReports, setAutoReports] = useState<LiveAutoReport[]>([]);
  const [autoInspectPaused, setAutoInspectPaused] = useState<boolean>(false);
  const [syncingIds, setSyncingIds] = useState<Record<string, boolean>>({});
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [aiAuditingId, setAiAuditingId] = useState<string | null>(null);
  const [autoVisionEnabled, setAutoVisionEnabled] = useState<boolean>(true);
  const [isAnalyzingLabel, setIsAnalyzingLabel] = useState<boolean>(false);
  const [cameraHardwareInfo, setCameraHardwareInfo] = useState<string | null>(null);
  const [liveInspectionSnapshot, setLiveInspectionSnapshot] =
    useState<LiveCameraInspectionSnapshot | null>(null);
  const [lastDecodedQr, setLastDecodedQr] = useState<{
    rawText: string;
    formatName: string;
    verifiedAt: string;
    gs1Summary?: string;
    registeredProduct?: string;
  } | null>(null);

  // Refs for animation, webcam, canvas, off-thread Vision Worker, and debounce locks
  const isMountedRef = useRef<boolean>(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamImgRef = useRef<HTMLImageElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const workerBusyRef = useRef<boolean>(false);
  const workerFrameIdRef = useRef<number>(1);
  const workerScratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const nativeScratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const roiCropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isAnalyzingLabelRef = useRef<boolean>(false);
  const lastVisionTriggerAtRef = useRef<number>(0);
  const latestGrabberFpsRef = useRef<number>(grabberFps);
  const lastAnalyzedFingerprintRef = useRef<{
    fp: string;
    completedAt: number;
    hadAiResult: boolean;
  } | null>(null);
  const lastReportedFingerprintRef = useRef<string | null>(null);

  const liveOverlayRef = useRef<LiveOverlayState>({
    roiState: 'EMPTY',
    statusBadge: 'STANDBY',
    qrSeenAt: 0,
    isViolation: false,
    labelBoxes: [],
  });

  const beltOffsetRef = useRef<number>(0);
  const pkgXRef = useRef<number>(-120);
  const pkgIdxRef = useRef<number>(0);
  const sensorTriggeredForCurrentPkgRef = useRef<boolean>(false);
  const seqRef = useRef<number>(1);
  const lastFrameTimeRef = useRef<number>(performance.now());
  const retryInProgressRef = useRef<boolean>(false);
  const evalInFlightRef = useRef<boolean>(false);
  const lastQrCooldownRef = useRef<{ key: string; at: number } | null>(null);
  const lastNoQrLogAtRef = useRef<number>(0);
  const retryTimeoutRef = useRef<number | null>(null);
  const pusherTimeoutRef = useRef<number | null>(null);
  const faultTimeoutRef = useRef<number | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localImgRef = useRef<HTMLImageElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    latestGrabberFpsRef.current = grabberFps;
  }, [grabberFps]);

  useEffect(() => {
    isMountedRef.current = true;
    fetch('/api/conveyor/bridge-config', { credentials: 'include' })
      .then(async (r) => (r.ok ? await safeParseJson(r) : null))
      .then((cfg) => {
        if (isMountedRef.current && cfg) {
          setServerBridgeStatus(cfg as any);
        }
      })
      .catch(() => {});
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Cleanup webcam & websocket on unmount or source switch
  const stopWebcam = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setWebcamActive(false);
    setCameraHardwareInfo(null);
    liveOverlayRef.current = {
      roiState: 'EMPTY',
      statusBadge: 'STANDBY',
      qrSeenAt: 0,
      isViolation: false,
      labelBoxes: [],
    };
  }, []);

  const refreshVideoDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setVideoDevices(cams);
      if (cams.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(cams[0].deviceId);
      }
    } catch {
      // Ignore enumerate failure before permission
    }
  }, [selectedDeviceId]);

  // Check camera permission state when switching to WEBCAM
  useEffect(() => {
    if (cameraSource !== 'WEBCAM') return;
    refreshVideoDevices();
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          setCameraPermissionState(status.state);
          status.onchange = () => setCameraPermissionState(status.state);
        })
        .catch(() => setCameraPermissionState('unknown'));
    }
  }, [cameraSource, refreshVideoDevices]);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      stopWebcam();
      if (retryTimeoutRef.current !== null) {
        window.clearTimeout(retryTimeoutRef.current);
        retryTimeoutRef.current = null;
      }
      if (pusherTimeoutRef.current !== null) {
        window.clearTimeout(pusherTimeoutRef.current);
        pusherTimeoutRef.current = null;
      }
      if (faultTimeoutRef.current !== null) {
        window.clearTimeout(faultTimeoutRef.current);
        faultTimeoutRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      // Explicitly shrink and release scratch canvas GPU/CPU backing stores
      [workerScratchCanvasRef, nativeScratchCanvasRef, roiCropCanvasRef].forEach((ref) => {
        if (ref.current) {
          ref.current.width = 0;
          ref.current.height = 0;
          ref.current = null;
        }
      });
    };
  }, [stopWebcam]);

  useEffect(() => {
    return () => {
      if (localMediaFeed?.url) {
        URL.revokeObjectURL(localMediaFeed.url);
      }
    };
  }, [localMediaFeed]);

  const startWebcam = async (overrideDeviceId?: string) => {
    setCameraError(null);
    setCameraErrorCode(null);
    setIsConnectingWebcam(true);
    stopWebcam();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setIsConnectingWebcam(false);
      setCameraErrorCode('UNSUPPORTED');
      setCameraError(
        'Browser MediaDevices API is unavailable in this context (requires HTTPS or localhost). Use a local video/image feed or Simulated Cam-01..03.'
      );
      return;
    }

    const targetDeviceId = typeof overrideDeviceId === 'string' ? overrideDeviceId : selectedDeviceId;

    const tryGetStream = async (): Promise<MediaStream> => {
      const hdConstraints: MediaStreamConstraints = {
        video: targetDeviceId
          ? {
              deviceId: { exact: targetDeviceId },
              width: { ideal: 1920, min: 1280 },
              height: { ideal: 1080, min: 720 },
              frameRate: { ideal: 30 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920, min: 1280 },
              height: { ideal: 1080, min: 720 },
              frameRate: { ideal: 30 },
            },
        audio: false,
      };
      try {
        return await navigator.mediaDevices.getUserMedia(hdConstraints);
      } catch (primaryErr: any) {
        if (
          primaryErr?.name === 'OverconstrainedError' ||
          primaryErr?.name === 'ConstraintNotSatisfiedError'
        ) {
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: targetDeviceId
                ? { deviceId: { exact: targetDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
                : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: false,
            });
          } catch {
            return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          }
        }
        throw primaryErr;
      }
    };

    try {
      const stream = await tryGetStream();
      mediaStreamRef.current = stream;
      setCameraPermissionState('granted');
      setLocalMediaFeed(null);

      // Apply continuous autofocus if supported by camera hardware
      const videoTrack = stream.getVideoTracks()[0];
      let hwDesc = '';
      if (videoTrack) {
        try {
          const caps = (videoTrack.getCapabilities?.() || {}) as Record<string, any>;
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            await videoTrack.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as any],
            });
          }
          const settings = videoTrack.getSettings?.() || {};
          const resText =
            settings.width && settings.height ? `${settings.width}×${settings.height}` : 'HD Stream';
          const afText =
            Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')
              ? 'Continuous AF'
              : 'Auto Exposure';
          hwDesc = `${resText} · ${afText}`;
        } catch {
          const settings = videoTrack.getSettings?.() || {};
          hwDesc = settings.width && settings.height ? `${settings.width}×${settings.height}` : '';
        }
      }
      setCameraHardwareInfo(hwDesc || null);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      await refreshVideoDevices();
      setWebcamActive(true);
      setCameraSource('WEBCAM');
      // Auto-start hands-free continuous inspection immediately when webcam connects
      lastAnalyzedFingerprintRef.current = null;
      lastReportedFingerprintRef.current = null;
      lastQrCooldownRef.current = null;
      lastVisionTriggerAtRef.current = 0;
      setAutoVisionEnabled(true);
      setAutoInspectPaused(false);
      setTriggerMode('CONTINUOUS_FPS');
      setIsConveyorRunning(true);
      showToast('Camera Connected', {
        description: hwDesc ? `Live feed active (${hwDesc})` : 'Live optical inspection active',
        variant: 'success',
      });
    } catch (err: any) {
      const name = err?.name || '';
      const msg = (err?.message || '').toLowerCase();
      setWebcamActive(false);

      if (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'SecurityError' ||
        msg.includes('permission') ||
        msg.includes('denied')
      ) {
        setCameraPermissionState('denied');
        setCameraErrorCode('PERMISSION_DENIED');
        setCameraError(
          'Browser or preview iframe blocked camera access ("Permission denied"). Click the camera/lock icon in your browser address bar to allow camera access, open the app URL in a standalone browser tab, or upload a local video/package photo below.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraErrorCode('NOT_FOUND');
        setCameraError(
          'No USB webcam or built-in camera detected on this device. Connect a camera or load a local video/image feed to test real-time optical inspection.'
        );
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setCameraErrorCode('IN_USE');
        setCameraError(
          'Camera hardware is currently in use by another tab or desktop application. Close the other camera stream and click Retry.'
        );
      } else {
        setCameraErrorCode('OTHER');
        setCameraError(err?.message || 'Unable to connect to browser/USB camera.');
      }
    } finally {
      setIsConnectingWebcam(false);
    }
  };

  const handleLoadLocalMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopWebcam();
    setCameraError(null);
    setCameraErrorCode(null);
    const objectUrl = URL.createObjectURL(file);
    const isVideo = file.type.startsWith('video/');
    setLocalMediaFeed({
      type: isVideo ? 'video' : 'image',
      url: objectUrl,
      name: file.name,
    });
    setLastDecodedQr(null);
    lastQrCooldownRef.current = null;
    lastAnalyzedFingerprintRef.current = null;
    lastReportedFingerprintRef.current = null;
    lastVisionTriggerAtRef.current = 0;
    setCameraSource('WEBCAM');
    if (isVideo) {
      setAutoVisionEnabled(true);
      setAutoInspectPaused(false);
      setTriggerMode('CONTINUOUS_FPS');
      setIsConveyorRunning(true);
    }
    e.target.value = '';
  };

  // Dispatch hardware command (Dry-run safe OR server-enforced /api/conveyor/actuator / WS)
  const dispatchActuatorCommand = useCallback(
    async (
      command: ActuatorCommandLog['command'],
      channel: string,
      payload: Record<string, unknown>
    ) => {
      const nowIso = new Date().toISOString();
      const logEntry: ActuatorCommandLog = {
        id: `CMD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: nowIso,
        command,
        channel,
        payloadSummary: JSON.stringify(payload),
        deliveryMode: bridgeConfig.dryRunSafeMode ? 'DRY_RUN' : 'DISPATCHED',
      };

      if (!bridgeConfig.dryRunSafeMode) {
        if (!liveActuationConfirmed) {
          logEntry.deliveryMode = 'FAILED';
          logEntry.errorNote = 'Live actuation requires explicit operator confirmation.';
        } else if (bridgeConfig.protocol === 'HTTP_WEBHOOK') {
          try {
            const resp = await fetch('/api/conveyor/actuator', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({
                command,
                channel,
                dryRun: false,
                confirmLiveActuation: true,
                payload,
              }),
            });
            const data = await safeParseJson<Record<string, any>>(resp);
            if (!resp.ok || data?.deliveryMode === 'FAILED' || data?.deliveryMode === 'NOT_CONFIGURED') {
              logEntry.deliveryMode = 'FAILED';
              logEntry.errorNote = extractApiErrorMessage(resp, data, `HTTP ${resp.status}`);
            }
          } catch (err: any) {
            logEntry.deliveryMode = 'FAILED';
            logEntry.errorNote = err?.message || 'PLC bridge server endpoint unreachable';
          }
        } else {
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ command, channel, timestamp: nowIso, ...payload }));
          } else {
            logEntry.deliveryMode = 'FAILED';
            logEntry.errorNote = 'WebSocket bridge not connected';
          }
        }
      }

      setCommandLogs((prev) => [logEntry, ...prev].slice(0, 30));
    },
    [bridgeConfig.dryRunSafeMode, bridgeConfig.protocol, liveActuationConfirmed]
  );

  // Connect / Disconnect WebSocket or Server HTTP Hardware Bridge
  const toggleBridgeConnection = () => {
    if (bridgeConfig.connected) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setBridgeConfig((prev) => ({ ...prev, connected: false }));
      return;
    }

    if (bridgeConfig.dryRunSafeMode) {
      setBridgeConfig((prev) => ({ ...prev, connected: true }));
      return;
    }

    if (bridgeConfig.protocol === 'WEBSOCKET') {
      try {
        const parsed = new URL(bridgeConfig.endpointUrl);
        if ((parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') || parsed.username || parsed.password) {
          setCameraError('WebSocket endpoint must use ws:// or wss:// without embedded credentials.');
          return;
        }
        const ws = new WebSocket(bridgeConfig.endpointUrl);
        ws.onopen = () => {
          setBridgeConfig((prev) => ({ ...prev, connected: true }));
        };
        ws.onerror = () => {
          setBridgeConfig((prev) => ({ ...prev, connected: false }));
          setCameraError(
            `Could not connect to hardware bridge at ${parsed.origin}. Enable Dry-Run Safe Mode for browser simulation.`
          );
        };
        ws.onclose = () => {
          setBridgeConfig((prev) => ({ ...prev, connected: false }));
        };
        wsRef.current = ws;
      } catch (err: any) {
        setCameraError(err?.message || 'Invalid WebSocket endpoint URL.');
      }
    } else {
      setBridgeConfig((prev) => ({ ...prev, connected: true }));
    }
  };

  // Sync a confirmed conveyor violation event to existing Repository / Alerts
  const handleSyncToRepository = useCallback(
    async (event: ConveyorInspectionEvent, escalate: boolean) => {
      if (!isMountedRef.current) return;
      setSyncingIds((prev) => ({ ...prev, [event.id]: true }));
      setSyncNotice(null);

      const postSync = async (): Promise<Response> => {
        return fetch('/api/conveyor/inspections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            inspection: event.recordDraft,
            escalate,
          }),
        });
      };

      try {
        let res: Response | null = null;
        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (!isMountedRef.current) return;
          try {
            res = await postSync();
            break;
          } catch (networkErr) {
            lastErr = networkErr;
            if (attempt < 2) {
              await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
            }
          }
        }

        if (!res) {
          if (isMountedRef.current) {
            const msg = lastErr instanceof Error ? lastErr.message : 'Network unreachable';
            setSyncNotice(
              `Could not sync ${event.productName} (#${event.sequenceNumber}) to portal backend (${msg}). Click Sync / Escalate on the row to retry.`
            );
          }
          return;
        }

        const data = await safeParseJson<Record<string, any>>(res);
        if (!isMountedRef.current) return;

        if (res.ok && data?.inspection) {
          onSyncInspectionToApp(data.inspection, data.activity, escalate);
          setConveyorEvents((prev) =>
            prev.map((ev) =>
              ev.id === event.id
                ? {
                    ...ev,
                    syncedToRepository: true,
                    escalatedToAlerts: escalate || ev.escalatedToAlerts,
                    repositoryInspectionId: data.inspection.id,
                    recordDraft: data.inspection,
                  }
                : ev
            )
          );
        } else if (res.status === 401 || res.status === 403) {
          setSyncNotice(
            'Authentication required to save or escalate conveyor inspections: click "Sign In" in the top bar (Inspector or Controller role).'
          );
        } else {
          setSyncNotice(
            extractApiErrorMessage(res, data, `Sync returned HTTP ${res.status}. Please retry.`)
          );
        }
      } finally {
        if (isMountedRef.current) {
          setSyncingIds((prev) => ({ ...prev, [event.id]: false }));
        }
      }
    },
    [onSyncInspectionToApp]
  );

  // Reuse a single scratch canvas for native-resolution extraction (prevents DOM/memory leaks)
  const getNativeScratchCanvas = useCallback((): HTMLCanvasElement => {
    if (!nativeScratchCanvasRef.current) {
      nativeScratchCanvasRef.current = document.createElement('canvas');
    }
    return nativeScratchCanvasRef.current;
  }, []);

  const getRoiCropCanvas = useCallback((): HTMLCanvasElement => {
    if (!roiCropCanvasRef.current) {
      roiCropCanvasRef.current = document.createElement('canvas');
    }
    return roiCropCanvasRef.current;
  }, []);

  // Extract native-resolution capture canvas + optional ROI label crop (1:1 aspect ratio preserved)
  const captureSourceFrameCanvas = useCallback(
    (
      previewCanvas: HTMLCanvasElement,
      includeRoiDataUrl = false
    ): {
      captureCanvas: HTMLCanvasElement;
      roiCropDataUrl: string | null;
      isLiveFeed: boolean;
      hasLiveMedia: boolean;
    } => {
      const isLiveFeed = cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL';
      const scratch = getNativeScratchCanvas();
      const roiCanvas = includeRoiDataUrl ? getRoiCropCanvas() : null;
      const labelCropBox: NormalizedBox = { x: 0.1, y: 0.08, width: 0.8, height: 0.84 };

      const extractMedia = (
        media: CanvasImageSource,
        srcW: number,
        srcH: number
      ): { captureCanvas: HTMLCanvasElement; roiCropDataUrl: string | null } | null => {
        if (!renderSourceToScratchCanvas(scratch, media, srcW, srcH, 1280)) return null;
        let roiCropDataUrl: string | null = null;
        if (roiCanvas && renderSourceToScratchCanvas(roiCanvas, media, srcW, srcH, 1280, labelCropBox)) {
          const url = compressCanvasToPayloadCap(roiCanvas);
          if (url.startsWith('data:image')) roiCropDataUrl = url;
        }
        return { captureCanvas: scratch, roiCropDataUrl };
      };

      if (cameraSource === 'WEBCAM') {
        if (
          webcamActive &&
          videoRef.current &&
          videoRef.current.readyState >= 2 &&
          videoRef.current.videoWidth > 0
        ) {
          const res = extractMedia(
            videoRef.current,
            videoRef.current.videoWidth,
            videoRef.current.videoHeight
          );
          if (res) return { ...res, isLiveFeed: true, hasLiveMedia: true };
        }
        if (
          localMediaFeed?.type === 'video' &&
          localVideoRef.current &&
          localVideoRef.current.readyState >= 2 &&
          localVideoRef.current.videoWidth > 0
        ) {
          const res = extractMedia(
            localVideoRef.current,
            localVideoRef.current.videoWidth,
            localVideoRef.current.videoHeight
          );
          if (res) return { ...res, isLiveFeed: true, hasLiveMedia: true };
        }
        if (
          localMediaFeed?.type === 'image' &&
          localImgRef.current &&
          localImgRef.current.complete &&
          localImgRef.current.naturalWidth > 0
        ) {
          const res = extractMedia(
            localImgRef.current,
            localImgRef.current.naturalWidth,
            localImgRef.current.naturalHeight
          );
          if (res) return { ...res, isLiveFeed: true, hasLiveMedia: true };
        }
        return {
          captureCanvas: previewCanvas,
          roiCropDataUrl: null,
          isLiveFeed: true,
          hasLiveMedia: false,
        };
      }

      if (cameraSource === 'STREAM_URL') {
        if (
          streamImgRef.current &&
          streamImgRef.current.complete &&
          streamImgRef.current.naturalWidth > 0
        ) {
          try {
            const res = extractMedia(
              streamImgRef.current,
              streamImgRef.current.naturalWidth,
              streamImgRef.current.naturalHeight
            );
            if (res) {
              res.captureCanvas.getContext('2d')?.getImageData(0, 0, 1, 1);
              return { ...res, isLiveFeed: true, hasLiveMedia: true };
            }
          } catch {
            return {
              captureCanvas: previewCanvas,
              roiCropDataUrl: null,
              isLiveFeed: true,
              hasLiveMedia: false,
            };
          }
        }
        return {
          captureCanvas: previewCanvas,
          roiCropDataUrl: null,
          isLiveFeed: true,
          hasLiveMedia: false,
        };
      }

      return {
        captureCanvas: previewCanvas,
        roiCropDataUrl: null,
        isLiveFeed: false,
        hasLiveMedia: true,
      };
    },
    [cameraSource, getNativeScratchCanvas, getRoiCropCanvas, localMediaFeed, webcamActive]
  );

  // Trigger synchronized Dual-Pipeline evaluation (QR/GS1 + Debounced ROI Vision AI + Actuators)
  const captureAndEvaluateFrame = useCallback(
    async (
      retryAttempt = 0,
      forcedPkgSpecIndex?: number,
      isAutoTrigger = false,
      preDecoded?: DecodedSymbologyResult | null,
      forceVisionAi = false,
      forcedDatasetRecord?: SyntheticDatasetRecord | null
    ) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      if (retryAttempt === 0 && evalInFlightRef.current && !forcedDatasetRecord) return;

      const isForcedDatasetSim = Boolean(forcedDatasetRecord);
      const sourceInfo = isForcedDatasetSim
        ? {
            captureCanvas: canvas,
            roiCropDataUrl: null,
            isLiveFeed: false,
            hasLiveMedia: true,
          }
        : captureSourceFrameCanvas(canvas, true);
      const { captureCanvas, roiCropDataUrl, isLiveFeed, hasLiveMedia } = sourceInfo;

      if (isForcedDatasetSim && forcedDatasetRecord) {
        const simCtx = canvas.getContext('2d', { willReadFrequently: true });
        if (simCtx) {
          pkgXRef.current = CANVAS_W * 0.5;
          drawSimulatedConveyorFrame(
            simCtx,
            canvas.width,
            canvas.height,
            'SIM_CAM_01',
            beltOffsetRef.current,
            syntheticRecordToConveyorSpec(forcedDatasetRecord),
            CANVAS_W * 0.5,
            injectedFault
          );
        }
      }

      if (isLiveFeed && !hasLiveMedia) {
        if (!isAutoTrigger) {
          setSyncNotice(
            cameraSource === 'STREAM_URL'
              ? 'IP/MJPEG stream is unavailable or blocked by CORS. Provide a CORS-enabled stream URL or upload a video/photo under Browser Webcam.'
              : 'No live camera or uploaded video/photo active. Click "Connect Camera", "Upload Video/Photo", or switch to Simulated Cam-01..03.'
          );
        }
        return;
      }

      const captureCtx = captureCanvas.getContext('2d', { willReadFrequently: true });
      if (!captureCtx) return;

      evalInFlightRef.current = true;
      let scheduledRetry = false;

      try {
        const metrics = analyzeCanvasOpticalHealth(
          captureCtx,
          captureCanvas.width,
          captureCanvas.height,
          beltSpeedMPerMin,
          injectedFault
        );
        if (isMountedRef.current) setLiveOpticalMetrics(metrics);

        const camLabel =
          cameraSource === 'WEBCAM'
            ? localMediaFeed
              ? `Media Feed (${localMediaFeed.name.slice(0, 20)})`
              : 'USB/Webcam Live'
            : cameraSource === 'STREAM_URL'
            ? 'IP/MJPEG Stream'
            : cameraSource === 'SIM_CAM_02'
            ? 'Cam-02 Side MRP/Batch'
            : cameraSource === 'SIM_CAM_03'
            ? 'Cam-03 Optical Health'
            : 'Cam-01 Top-Down Label';

        // Check harness CH3 fault as well
        const harnessFault = harnessChannels.some((ch) => ch.status === 'FAULT')
          ? ('HARNESS-TIMEOUT-05' as OpticalFaultCode)
          : null;
        const effectiveForcedFault = injectedFault || harnessFault;

        const opticalProblemDetected =
          Boolean(effectiveForcedFault) ||
          metrics.glarePercent > 28 ||
          metrics.isOccluded ||
          metrics.brightnessMean < 35 ||
          metrics.sharpnessScore < 28 ||
          metrics.motionBlurRisk;

        // Anti-false-reject debounce: retry up to 2 times before firing alert / optical_uncertain hold
        if (opticalProblemDetected && retryAttempt < 2) {
          retryInProgressRef.current = true;
          scheduledRetry = true;
          setRetryStatusText(`Optical guard active — Re-Scan Retry ${retryAttempt + 1}/2...`);
          setActuatorState((prev) => ({
            ...prev,
            stopperGateState: 'HOLDING_RESCAN',
            andonLight: 'AMBER',
            lastCommandLabel: `HOLD_GATE_RESCAN (Retry ${retryAttempt + 1}/2)`,
            lastCommandAt: new Date().toISOString(),
          }));
          if (retryTimeoutRef.current !== null) {
            window.clearTimeout(retryTimeoutRef.current);
          }
          retryTimeoutRef.current = window.setTimeout(() => {
            retryTimeoutRef.current = null;
            evalInFlightRef.current = false;
            if (!isMountedRef.current) return;
            captureAndEvaluateFrame(
              retryAttempt + 1,
              forcedPkgSpecIndex,
              isAutoTrigger,
              preDecoded,
              forceVisionAi
            );
          }, 280);
          return;
        }

        retryInProgressRef.current = false;
        if (isMountedRef.current) setRetryStatusText(null);

        // Pipeline A: Multi-pass CLAHE + jsQR + ZXing decode
        const decoded: DecodedSymbologyResult | null =
          preDecoded !== undefined
            ? preDecoded
            : forcedDatasetRecord
            ? {
                rawText: forcedDatasetRecord.expected_qr_payload,
                formatName: 'QR_CODE',
                payloadMetadata: {
                  payloadType: 'GS1_DIGITAL_LINK',
                  gtin: forcedDatasetRecord.sku_gtin,
                  mrp: forcedDatasetRecord.mrp_declared,
                  urlValid: true,
                },
                contrastPass: 'JSQR_RAW',
              }
            : await decodeBarcodeOrQrFromCanvas(captureCanvas);

        if (!isMountedRef.current) return;

        if (decoded) {
          liveOverlayRef.current = {
            ...liveOverlayRef.current,
            qrBox: decoded.boundingBox,
            qrCorners: decoded.corners,
            qrLabel: `${decoded.formatName} · ${decoded.payloadMetadata?.payloadType || 'CODE'}`,
            qrSeenAt: Date.now(),
            statusBadge: 'QR_DETECTED',
          };
        }

        const frameFingerprint = computeCanvasFrameFingerprint(captureCanvas);
        const frameChanged = hasFrameChangedSignificantly(
          lastAnalyzedFingerprintRef.current?.fp,
          frameFingerprint,
          0.14
        );

        if (frameChanged) {
          // Product or camera scene changed: invalidate stale QR cooldown & overlays immediately
          lastQrCooldownRef.current = null;
          liveOverlayRef.current = {
            ...liveOverlayRef.current,
            labelBoxes: [],
            statusBadge: 'SCANNING',
          };
        }

        // Deduplicate stationary auto-triggers during continuous live camera runs
        const fpsIntervalMs = Math.max(
          200,
          Math.round(1000 / Math.max(0.25, latestGrabberFpsRef.current))
        );
        if (isAutoTrigger && isLiveFeed && !forceVisionAi) {
          const nowMs = Date.now();
          if (decoded) {
            const key = `${decoded.formatName}:${decoded.rawText}`;
            if (
              !frameChanged &&
              lastQrCooldownRef.current &&
              lastQrCooldownRef.current.key === key &&
              nowMs - lastQrCooldownRef.current.at < Math.max(fpsIntervalMs, 3500)
            ) {
              return;
            }
            lastQrCooldownRef.current = { key, at: nowMs };
          } else if (!frameChanged && lastAnalyzedFingerprintRef.current?.hadAiResult) {
            // Identical frame already analyzed cleanly — avoid redundant API calls & duplicate reports
            return;
          } else if (!frameChanged && nowMs - lastNoQrLogAtRef.current < fpsIntervalMs) {
            return;
          } else {
            lastNoQrLogAtRef.current = nowMs;
          }
        }

        // Lazy JPEG encoding only after cooldown/deduplication confirms this frame will be evaluated
        const rawSnap =
          captureCanvas.width > 0 && captureCanvas.height > 0
            ? compressCanvasToPayloadCap(captureCanvas)
            : '';
        const snapshotDataUrl = rawSnap.startsWith('data:image') ? rawSnap : '';

        // Initial GS1 lookup for product hints (skip external call for offline/forced dataset sims)
        let gs1Validation: Gs1ValidationResult | null = null;
        if (decoded && !forcedDatasetRecord) {
          try {
            const gs1Res = await fetch('/api/gs1/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ rawCode: decoded.rawText }),
            });
            if (gs1Res.ok) {
              const gs1Json = await safeParseJson<Record<string, any>>(gs1Res);
              gs1Validation =
                gs1Json?.validation ??
                (gs1Json && typeof gs1Json.extractedGtin === 'string'
                  ? (gs1Json as unknown as Gs1ValidationResult)
                  : null);
            }
          } catch {
            // Optional when offline
          }

          if (isMountedRef.current) {
            setLastDecodedQr({
              rawText: decoded.rawText,
              formatName: decoded.formatName,
              verifiedAt: new Date().toISOString(),
              gs1Summary: gs1Validation?.summary,
              registeredProduct: gs1Validation?.registeredSpec?.registeredProductName,
            });
          }
        } else if (frameChanged && isMountedRef.current) {
          setLastDecodedQr(null);
        }

        const seq = seqRef.current++;
        let evalResult: ReturnType<typeof evaluateConveyorFrame> & {
          consistencyChecks?: LiveCameraInspectionSnapshot['consistencyChecks'];
          violations?: string[];
        };
        let aiAnalysisError: string | null = null;

        if (isLiveFeed) {
          let aiInspection: InspectionRecord | null = null;
          const shouldRunVisionAi =
            (forceVisionAi || autoVisionEnabled || useServerAiAudit) &&
            !opticalProblemDetected &&
            Boolean(roiCropDataUrl || snapshotDataUrl);

          const visionCooldownElapsed =
            forceVisionAi ||
            frameChanged ||
            Date.now() - lastVisionTriggerAtRef.current >= fpsIntervalMs;

          // Debounced non-overlapping Vision/LLM lock (isAnalyzingLabelRef prevents queuing)
          if (shouldRunVisionAi && visionCooldownElapsed && !isAnalyzingLabelRef.current) {
            isAnalyzingLabelRef.current = true;
            lastVisionTriggerAtRef.current = Date.now();
            liveOverlayRef.current = {
              ...liveOverlayRef.current,
              statusBadge: 'ANALYZING_LABEL',
            };
            if (isMountedRef.current) setIsAnalyzingLabel(true);

            try {
              const aiRes = await fetch('/api/scan', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                  image: roiCropDataUrl || snapshotDataUrl,
                  productNameHint: gs1Validation?.registeredSpec?.registeredProductName,
                  categoryHint: gs1Validation?.registeredSpec?.registeredCategory,
                  locationHint: `Assembly Line #1 · ${camLabel}`,
                  frameFingerprint: frameFingerprint || undefined,
                  opticalMetrics: {
                    brightnessMean: metrics.brightnessMean,
                    contrastStdDev: metrics.contrastStdDev,
                    sharpnessScore: metrics.sharpnessScore,
                    glarePercent: metrics.glarePercent,
                    motionBlurRisk: metrics.motionBlurRisk,
                  },
                }),
              });
              const aiJson = await safeParseJson<Record<string, any>>(aiRes);
              if (aiRes.ok && aiJson?.inspection) {
                aiInspection = {
                  ...aiJson.inspection,
                  sourceMode: aiJson.sourceMode ?? aiJson.inspection.sourceMode,
                  qualityStatus: aiJson.qualityStatus ?? aiJson.inspection.qualityStatus,
                  qualityHints: aiJson.qualityHints ?? aiJson.inspection.qualityHints,
                  fallbackReason: aiJson.fallbackReason ?? aiJson.inspection.fallbackReason,
                  rawText: aiJson.rawText ?? aiJson.inspection.rawText,
                  frameFingerprint:
                    aiJson.frameFingerprint ?? aiJson.inspection.frameFingerprint ?? frameFingerprint,
                  imageTelemetry: aiJson.imageTelemetry ?? aiJson.inspection.imageTelemetry,
                  validationResult: aiJson.validationResult ?? aiJson.inspection.validationResult,
                };

                // Re-verify GS1 with the extracted physical label declarations for full cross-check
                if (decoded) {
                  try {
                    const reverify = await fetch('/api/gs1/verify', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      credentials: 'include',
                      body: JSON.stringify({
                        rawCode: decoded.rawText,
                        inspection: aiInspection,
                      }),
                    });
                    if (reverify.ok) {
                      const revJson = await safeParseJson<Record<string, any>>(reverify);
                      if (revJson?.validation) gs1Validation = revJson.validation;
                    }
                  } catch {
                    // Keep initial GS1 result
                  }
                }
              } else {
                aiAnalysisError = extractApiErrorMessage(
                  aiRes,
                  aiJson,
                  `Label Vision AI returned HTTP ${aiRes.status}`
                );
              }
            } catch (err: any) {
              aiAnalysisError = err?.message || 'Network error reaching /api/scan';
            } finally {
              isAnalyzingLabelRef.current = false;
              if (isMountedRef.current) setIsAnalyzingLabel(false);
            }
          }

          if (frameFingerprint) {
            lastAnalyzedFingerprintRef.current = {
              fp: frameFingerprint,
              completedAt: Date.now(),
              hadAiResult: Boolean(aiInspection),
            };
          }

          const liveEval = evaluateRealCameraConveyorFrame({
            metrics,
            decoded,
            gs1Validation,
            aiInspection,
            rulesDataset,
            cameraLabel: camLabel,
            snapshotDataUrl: roiCropDataUrl || snapshotDataUrl,
            sequenceNumber: seq,
            retryAttempts: retryAttempt,
            forcedFault: effectiveForcedFault,
          });
          evalResult = liveEval;

          const nextBadge: LiveInspectionStatusBadge =
            liveEval.outcome === 'PASS'
              ? 'PASS'
              : liveEval.outcome === 'LM_PCR_VIOLATION'
              ? 'FAIL'
              : 'NEEDS_MANUAL_REVIEW';

          const labelBoxes = (liveEval.record.declarations || [])
            .filter((d) => d.boundingBox)
            .map((d) => ({
              ruleCode: d.ruleCode,
              box: d.boundingBox!,
              compliant: d.status !== 'NON_COMPLIANT',
            }));

          liveOverlayRef.current = {
            ...liveOverlayRef.current,
            statusBadge: nextBadge,
            isViolation: liveEval.outcome === 'LM_PCR_VIOLATION',
            labelBoxes,
          };

          if (isMountedRef.current) {
            const derivedQualityStatus =
              aiInspection?.qualityStatus ||
              (opticalProblemDetected
                ? 'blur-or-glare'
                : !aiInspection && !decoded
                ? 'low-text'
                : 'ok');
            const derivedQualityHints =
              aiInspection?.qualityHints && aiInspection.qualityHints.length > 0
                ? aiInspection.qualityHints
                : opticalProblemDetected && liveEval.faultAlert
                ? [liveEval.faultAlert.recommendedAction]
                : !aiInspection && !decoded
                ? [
                    'No QR/barcode or OCR label declarations extracted yet. Hold the declaration panel steady inside the ROI box.',
                  ]
                : [];
            const mrpDecl = liveEval.record.declarations.find((d) =>
              d.ruleCode.toLowerCase().includes('rule 6(1)(e)')
            );
            const qtyDecl = liveEval.record.declarations.find((d) =>
              d.ruleCode.toLowerCase().includes('rule 6(1)(c)')
            );
            const datasetMatch = matchScanAgainstDataset(
              {
                skuGtin:
                  gs1Validation?.extractedGtin ||
                  decoded?.payloadMetadata?.gtin ||
                  liveEval.record.barcode,
                productName: liveEval.record.productName,
                qrRawText: decoded?.rawText || null,
                declaredMrp: mrpDecl?.extractedText || null,
                declaredNetQuantity: qtyDecl?.extractedText || null,
                isLiveViolation: liveEval.outcome === 'LM_PCR_VIOLATION',
              },
              activeDataset
            );

            setLiveInspectionSnapshot({
              timestamp: new Date().toISOString(),
              statusBadge: nextBadge,
              verdictLabel:
                liveEval.outcome === 'PASS'
                  ? 'COMPLIANT'
                  : liveEval.outcome === 'LM_PCR_VIOLATION'
                  ? 'NON-COMPLIANT'
                  : 'NEEDS MANUAL REVIEW',
              roiState: liveOverlayRef.current.roiState,
              qrDetected: Boolean(decoded),
              qrRawText: decoded?.rawText || null,
              qrFormat: decoded?.formatName || null,
              qrBoundingBox: decoded?.boundingBox,
              qrCorners: decoded?.corners,
              qrMetadata: decoded?.payloadMetadata,
              qrQualityNote: decoded
                ? `${decoded.contrastPass || 'CLAHE'} · Sharpness ${metrics.sharpnessScore}%`
                : undefined,
              gs1Validation,
              inspectionRecord: liveEval.record,
              consistencyChecks: liveEval.consistencyChecks,
              violations: liveEval.violations,
              aiAnalysisError,
              sourceMode: aiInspection?.sourceMode,
              qualityStatus: derivedQualityStatus,
              qualityHints: derivedQualityHints,
              fallbackReason: aiInspection?.fallbackReason ?? null,
              rawText: aiInspection?.rawText ?? null,
              frameFingerprint: frameFingerprint || null,
              datasetMatch,
            });
          }
        } else {
          const activeDatasetRecord =
            forcedDatasetRecord ||
            (selectedDatasetSimId
              ? activeDataset.find((r) => r.product_id === selectedDatasetSimId) || null
              : null);
          const pkgSpec = activeDatasetRecord
            ? syntheticRecordToConveyorSpec(activeDatasetRecord)
            : CONVEYOR_PACKAGE_TEMPLATES[
                typeof forcedPkgSpecIndex === 'number'
                  ? forcedPkgSpecIndex % CONVEYOR_PACKAGE_TEMPLATES.length
                  : pkgIdxRef.current % CONVEYOR_PACKAGE_TEMPLATES.length
              ];
          const simEval = evaluateConveyorFrame(
            metrics,
            pkgSpec,
            rulesDataset,
            activeDatasetRecord ? `Dataset Sim (${activeDatasetRecord.product_id})` : camLabel,
            snapshotDataUrl,
            seq,
            retryAttempt,
            effectiveForcedFault
          );
          const simViolations = simEval.record.declarations
            .filter((d) => d.status === 'NON_COMPLIANT')
            .map((d) => `${d.ruleCode}: ${d.violationReason || 'Non-compliant'}`);
          evalResult = {
            ...simEval,
            consistencyChecks: [],
            violations: simViolations,
          };

          const simBadge: LiveInspectionStatusBadge =
            simEval.outcome === 'PASS'
              ? 'PASS'
              : simEval.outcome === 'LM_PCR_VIOLATION'
              ? 'FAIL'
              : 'NEEDS_MANUAL_REVIEW';
          liveOverlayRef.current = {
            ...liveOverlayRef.current,
            statusBadge: simBadge,
            isViolation: simEval.outcome === 'LM_PCR_VIOLATION',
            labelBoxes: [],
          };

          const simDatasetMatch = matchScanAgainstDataset(
            {
              skuGtin: pkgSpec.barcode,
              productName: pkgSpec.productName,
              qrRawText: decoded?.rawText || pkgSpec.expectedQrPayload || null,
              declaredMrp: pkgSpec.mrpText,
              declaredNetQuantity: pkgSpec.netQtyText,
              isLiveViolation: simEval.outcome === 'LM_PCR_VIOLATION',
            },
            activeDataset
          );

          if (isMountedRef.current) {
            setLiveInspectionSnapshot({
              timestamp: new Date().toISOString(),
              statusBadge: simBadge,
              verdictLabel:
                simEval.outcome === 'PASS'
                  ? 'COMPLIANT'
                  : simEval.outcome === 'LM_PCR_VIOLATION'
                  ? 'NON-COMPLIANT'
                  : 'NEEDS MANUAL REVIEW',
              roiState: 'STABLE',
              qrDetected: Boolean(decoded),
              qrRawText: decoded?.rawText || null,
              qrFormat: decoded?.formatName || null,
              qrBoundingBox: decoded?.boundingBox,
              qrCorners: decoded?.corners,
              qrMetadata: decoded?.payloadMetadata,
              qrQualityNote: decoded ? `${decoded.contrastPass || 'SIM'} · 100%` : undefined,
              gs1Validation,
              inspectionRecord: simEval.record,
              consistencyChecks: [],
              violations: simViolations,
              aiAnalysisError: null,
              datasetMatch: simDatasetMatch,
            });
          }
        }

        if (!isMountedRef.current) return;
        const nowIso = new Date().toISOString();

        if (evalResult.outcome === 'OPTICAL_UNCERTAIN' && evalResult.faultAlert) {
          setActiveFaultAlert(evalResult.faultAlert);
          setActuatorState((prev) => ({
            ...prev,
            stopperGateState: 'HOLDING_RESCAN',
            andonLight: evalResult.faultAlert?.severity === 'CRITICAL' ? 'RED' : 'AMBER',
            totalUncertainRetries: prev.totalUncertainRetries + 1,
            lastCommandLabel: evalResult.actuatorAction,
            lastCommandAt: nowIso,
          }));
          dispatchActuatorCommand('HOLD_GATE_RESCAN', 'CH1+CH4', {
            faultCode: evalResult.faultAlert.code,
            reason: evalResult.faultAlert.title,
          });
          setOperatorMessages((prev) => [
            {
              id: `MSG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              timestamp: nowIso,
              sender: 'LINE_AI_WATCHDOG',
              severity: evalResult.faultAlert!.severity,
              faultCode: evalResult.faultAlert!.code,
              text: `[${evalResult.faultAlert!.code}] ${evalResult.faultAlert!.title} — ${evalResult.faultAlert!.recommendedAction}`,
              snapshotDataUrl,
              acknowledged: false,
              resolved: false,
            },
            ...prev,
          ]);
        } else if (evalResult.outcome === 'OPTICAL_UNCERTAIN') {
          setActuatorState((prev) => ({
            ...prev,
            stopperGateState: 'HOLDING_RESCAN',
            andonLight: 'AMBER',
            totalUncertainRetries: prev.totalUncertainRetries + 1,
            lastCommandLabel: evalResult.actuatorAction,
            lastCommandAt: nowIso,
          }));
          dispatchActuatorCommand('HOLD_GATE_RESCAN', 'CH1', {
            reason: evalResult.actuatorAction,
            decodedQr: decoded?.rawText || null,
          });
        } else if (evalResult.outcome === 'LM_PCR_VIOLATION') {
          setActuatorState((prev) => ({
            ...prev,
            pusherState: 'EXTENDED_REJECT',
            stopperGateState: 'OPEN',
            andonLight: 'RED',
            rejectBinCount: prev.rejectBinCount + 1,
            lastCommandLabel: evalResult.actuatorAction,
            lastCommandAt: nowIso,
          }));
          dispatchActuatorCommand('TRIGGER_REJECT_DIVERTER', 'CH3', {
            product: evalResult.record.productName,
            violations: evalResult.record.violationsCount,
            fineInr: evalResult.record.potentialFineInr,
          });
          if (pusherTimeoutRef.current !== null) {
            window.clearTimeout(pusherTimeoutRef.current);
          }
          pusherTimeoutRef.current = window.setTimeout(() => {
            pusherTimeoutRef.current = null;
            if (isMountedRef.current) {
              setActuatorState((prev) => ({ ...prev, pusherState: 'IDLE' }));
            }
          }, 650);
        } else {
          setActuatorState((prev) => ({
            ...prev,
            pusherState: 'IDLE',
            stopperGateState: 'OPEN',
            andonLight: 'GREEN',
            totalPassed: prev.totalPassed + 1,
            lastCommandLabel: evalResult.actuatorAction,
            lastCommandAt: nowIso,
          }));
          dispatchActuatorCommand('PASS_CONTINUE', 'CH4', {
            product: evalResult.record.productName,
            qr: decoded?.rawText || null,
          });
        }

        const qrScanSource: ConveyorInspectionEvent['qrScanSource'] = !decoded
          ? isLiveFeed && evalResult.record.source === 'GEMINI'
            ? 'AI_VISION'
            : 'NOT_DETECTED'
          : isLiveFeed
          ? 'LIVE_DECODE'
          : 'SIMULATED_QR_DECODE';

        const mismatchCount = (evalResult.consistencyChecks || []).filter(
          (c) => c.status === 'MISMATCH'
        ).length;

        const eventItem: ConveyorInspectionEvent = {
          id: `CEV-${Date.now()}-${seq}`,
          timestamp: nowIso,
          sequenceNumber: seq,
          cameraSource: camLabel,
          productName: evalResult.record.productName,
          brandName: evalResult.record.brandName,
          category: evalResult.record.category,
          batchNumber: evalResult.record.batchNumber || (isLiveFeed ? 'UNEXTRACTED' : 'BATCH-LINE'),
          barcode: evalResult.record.barcode || decoded?.rawText || '',
          decodedBarcodeRaw: decoded?.rawText,
          decodedSymbology: decoded?.formatName,
          qrScanSource,
          consistencyMismatchCount: mismatchCount,
          outcome: evalResult.outcome,
          verdict: evalResult.record.verdict,
          complianceScore: evalResult.record.complianceScore,
          potentialFineInr: evalResult.record.potentialFineInr,
          violationsSummary:
            evalResult.violations && evalResult.violations.length > 0
              ? evalResult.violations
              : evalResult.record.declarations
                  .filter((d) => d.status === 'NON_COMPLIANT')
                  .map((d) => `${d.ruleCode}: ${d.violationReason}`),
          actuatorActionTaken: evalResult.actuatorAction,
          retryAttempts: retryAttempt,
          opticalMetrics: metrics,
          snapshotDataUrl,
          frameFingerprint: frameFingerprint || null,
          syncedToRepository: false,
          escalatedToAlerts: false,
          recordDraft: {
            ...evalResult.record,
            frameFingerprint: frameFingerprint || evalResult.record.frameFingerprint || null,
          },
        };

        setConveyorEvents((prev) => [eventItem, ...prev].slice(0, 40));

        // Automatic structured inspection report generation for completed inspections
        const shouldCreateAutoReport =
          !isAutoTrigger ||
          forceVisionAi ||
          !isLiveFeed ||
          frameChanged ||
          !lastReportedFingerprintRef.current ||
          hasFrameChangedSignificantly(lastReportedFingerprintRef.current, frameFingerprint, 0.14);

        if (shouldCreateAutoReport) {
          const finalRecord: InspectionRecord = eventItem.recordDraft;
          const extractedFieldsSummary = finalRecord.declarations
            .filter((d) => d.isDetected && d.extractedText)
            .map((d) => `${d.ruleCode}: ${d.extractedText!.slice(0, 48)}`);

          const autoReport: LiveAutoReport = {
            id: `RPT-AUTO-${Date.now()}-${seq}`,
            generatedAt: nowIso,
            sequenceNumber: seq,
            frameFingerprint: frameFingerprint || null,
            productName: finalRecord.productName,
            brandName: finalRecord.brandName,
            category: finalRecord.category,
            verdict: finalRecord.verdict,
            complianceScore: finalRecord.complianceScore,
            qualityStatus: finalRecord.qualityStatus,
            sourceMode: finalRecord.sourceMode,
            confidence: finalRecord.confidence,
            extractedFieldsSummary,
            rawText: finalRecord.rawText ?? null,
            snapshotDataUrl,
            syncedToRepository: true,
            record: finalRecord,
          };

          setAutoReports((prev) => [autoReport, ...prev].slice(0, 50));
          if (frameFingerprint) {
            lastReportedFingerprintRef.current = frameFingerprint;
          }

          const autoActivity: ActivityEvent = {
            id: `ACT-AUTO-${finalRecord.id}-${seq}`,
            type: 'SCAN',
            timestamp: nowIso,
            inspectionId: finalRecord.id,
            productName: finalRecord.productName,
            brandName: finalRecord.brandName,
            actor: finalRecord.inspectorName,
            title: `Auto-Report Generated (${finalRecord.category})`,
            description:
              finalRecord.verdict === 'INCOMPLETE'
                ? `Auto-captured ${finalRecord.productName} (${finalRecord.missingRequiredRules?.length || 0} fields unverified)`
                : `Auto-inspected ${finalRecord.productName} · ${finalRecord.verdict}`,
            verdict: finalRecord.verdict,
            complianceScore: finalRecord.complianceScore,
            fineInr: finalRecord.potentialFineInr,
          };

          onSyncInspectionToApp(
            finalRecord,
            autoActivity,
            autoEscalateCritical && evalResult.outcome === 'LM_PCR_VIOLATION'
          );
        }

        // Auto-escalate critical violations to backend persistence when enabled (skipped for simulated dataset runs)
        if (autoEscalateCritical && evalResult.outcome === 'LM_PCR_VIOLATION' && !forcedDatasetRecord) {
          handleSyncToRepository(eventItem, true);
        }
      } finally {
        if (!scheduledRetry) {
          evalInFlightRef.current = false;
        }
      }
    },
    [
      activeDataset,
      autoEscalateCritical,
      autoVisionEnabled,
      beltSpeedMPerMin,
      cameraSource,
      captureSourceFrameCanvas,
      dispatchActuatorCommand,
      handleSyncToRepository,
      harnessChannels,
      injectedFault,
      localMediaFeed,
      onSyncInspectionToApp,
      rulesDataset,
      selectedDatasetSimId,
      useServerAiAudit,
    ]
  );

  const handleSimulateFromDataset = useCallback(
    (productId: string) => {
      if (!productId) {
        setSelectedDatasetSimId('');
        return;
      }
      const record = activeDataset.find((r) => r.product_id === productId);
      if (!record) return;

      setSelectedDatasetSimId(record.product_id);
      if (cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL') {
        stopWebcam();
        setCameraSource('SIM_CAM_01');
      }
      setLastDecodedQr({
        rawText: record.expected_qr_payload,
        formatName: 'QR_CODE',
        verifiedAt: new Date().toISOString(),
        gs1Summary: `Dataset Ground Truth: ${record.ground_truth_status}`,
        registeredProduct: record.product_name,
      });
      void captureAndEvaluateFrame(0, undefined, false, undefined, false, record);
    },
    [activeDataset, cameraSource, captureAndEvaluateFrame, stopWebcam]
  );

  useEffect(() => {
    if (!addonEnabled || !pendingDatasetSimId) return;
    handleSimulateFromDataset(pendingDatasetSimId);
    onClearPendingDatasetSim?.();
  }, [addonEnabled, handleSimulateFromDataset, onClearPendingDatasetSim, pendingDatasetSimId]);

  // Off-Thread Web Worker Initialization (runs CLAHE QR decoding + ROI stability off main thread)
  useEffect(() => {
    if (!addonEnabled || typeof Worker === 'undefined') return;
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('../workers/qrVisionWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      worker = null;
    }
    if (!worker) return;
    workerRef.current = worker;

    worker.onmessage = (ev: MessageEvent<VisionWorkerResponse>) => {
      workerBusyRef.current = false;
      if (!isMountedRef.current) return;
      const res = ev.data;

      liveOverlayRef.current = {
        ...liveOverlayRef.current,
        roiState: res.roiState,
        ...(res.decoded
          ? {
              qrBox: res.decoded.boundingBox,
              qrCorners: res.decoded.corners,
              qrLabel: `${res.decoded.formatName} · ${
                res.decoded.payloadMetadata?.payloadType || 'CODE'
              }`,
              qrSeenAt: Date.now(),
            }
          : {}),
      };

      const isLiveFeed = cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL';
      if (res.decoded) {
        setLastDecodedQr((prev) =>
          prev && prev.rawText === res.decoded!.rawText
            ? prev
            : {
                rawText: res.decoded!.rawText,
                formatName: res.decoded!.formatName,
                verifiedAt: new Date().toISOString(),
              }
        );
      }

      if (!isConveyorRunning || autoInspectPaused || retryInProgressRef.current || evalInFlightRef.current) return;

      if (isLiveFeed) {
        const nowMs = Date.now();
        const fpChanged = hasFrameChangedSignificantly(
          lastAnalyzedFingerprintRef.current?.fp,
          res.frameFingerprint,
          0.14
        );
        if (res.decoded) {
          const key = `${res.decoded.formatName}:${res.decoded.rawText}`;
          const cooldownExpired =
            fpChanged ||
            !lastQrCooldownRef.current ||
            lastQrCooldownRef.current.key !== key ||
            nowMs - lastQrCooldownRef.current.at >= 3500;
          if (cooldownExpired) {
            captureAndEvaluateFrame(0, undefined, true, res.decoded, false);
          }
        } else if (
          (res.sceneJustStabilized || fpChanged) &&
          autoVisionEnabled &&
          !isAnalyzingLabelRef.current
        ) {
          const fpsIntervalMs = Math.max(
            200,
            Math.round(1000 / Math.max(0.25, latestGrabberFpsRef.current))
          );
          if (nowMs - lastVisionTriggerAtRef.current >= fpsIntervalMs) {
            captureAndEvaluateFrame(0, undefined, true, null, false);
          }
        }
      }
    };

    worker.onerror = () => {
      workerBusyRef.current = false;
    };

    return () => {
      workerBusyRef.current = false;
      workerRef.current = null;
      worker?.terminate();
    };
  }, [addonEnabled, autoInspectPaused, autoVisionEnabled, cameraSource, captureAndEvaluateFrame, isConveyorRunning]);

  // High-Frequency (~150ms) Non-Blocking Frame Transfer to Off-Thread Vision Worker
  useEffect(() => {
    const isLiveFeed = cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL';
    if (!addonEnabled || !isLiveFeed) return;

    const QR_SCAN_INTERVAL_MS = 150;

    const dispatchWorkerFrame = () => {
      if (workerBusyRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { captureCanvas, hasLiveMedia } = captureSourceFrameCanvas(canvas, false);
      if (!hasLiveMedia) return;

      // Fallback when Worker API is absent (e.g. unit tests / restricted runtimes)
      if (!workerRef.current) {
        if (isConveyorRunning && !retryInProgressRef.current && !evalInFlightRef.current) {
          decodeBarcodeOrQrFromCanvas(captureCanvas).then((decoded) => {
            if (!isMountedRef.current || !decoded) return;
            const key = `${decoded.formatName}:${decoded.rawText}`;
            const nowMs = Date.now();
            if (
              !lastQrCooldownRef.current ||
              lastQrCooldownRef.current.key !== key ||
              nowMs - lastQrCooldownRef.current.at >= 3500
            ) {
              captureAndEvaluateFrame(0, undefined, true, decoded);
            }
          });
        }
        return;
      }

      if (!workerScratchCanvasRef.current) {
        workerScratchCanvasRef.current = document.createElement('canvas');
      }
      const wScratch = workerScratchCanvasRef.current;
      if (!renderSourceToScratchCanvas(wScratch, captureCanvas, captureCanvas.width, captureCanvas.height, 800)) {
        return;
      }
      const wCtx = wScratch.getContext('2d', { willReadFrequently: true });
      if (!wCtx) return;

      const imgData = wCtx.getImageData(0, 0, wScratch.width, wScratch.height);
      const req: VisionWorkerRequest = {
        frameId: workerFrameIdRef.current++,
        width: wScratch.width,
        height: wScratch.height,
        buffer: imgData.data.buffer,
      };
      workerBusyRef.current = true;
      workerRef.current.postMessage(req, [req.buffer]);
    };

    const timer = window.setInterval(dispatchWorkerFrame, QR_SCAN_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [
    addonEnabled,
    cameraSource,
    captureAndEvaluateFrame,
    captureSourceFrameCanvas,
    isConveyorRunning,
  ]);

  // Canvas animation / live camera 60fps render loop + real-time CV overlay
  useEffect(() => {
    if (!addonEnabled) return;
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameTimeRef.current) / 1000);
      lastFrameTimeRef.current = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          let drawRect: DrawRect = {
            offsetX: 0,
            offsetY: 0,
            drawW: canvas.width,
            drawH: canvas.height,
          };
          const isLiveMode = cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL';

          if (cameraSource === 'WEBCAM' && webcamActive && videoRef.current) {
            const v = videoRef.current;
            if (v.readyState >= 2 && v.videoWidth > 0) {
              drawRect = drawMediaContain(
                ctx,
                v,
                v.videoWidth,
                v.videoHeight,
                canvas.width,
                canvas.height
              );
              if (
                liveOverlayRef.current.statusBadge === 'STANDBY' &&
                isConveyorRunning
              ) {
                liveOverlayRef.current.statusBadge = 'SCANNING';
              }
            } else {
              ctx.fillStyle = '#0f172a';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.fillStyle = '#94a3b8';
              ctx.font = 'bold 13px monospace';
              ctx.fillText('INITIALIZING USB / WEBCAM VIDEO STREAM...', 140, canvas.height / 2);
            }
          } else if (cameraSource === 'WEBCAM' && localMediaFeed) {
            if (
              localMediaFeed.type === 'video' &&
              localVideoRef.current &&
              localVideoRef.current.readyState >= 2 &&
              localVideoRef.current.videoWidth > 0
            ) {
              const lv = localVideoRef.current;
              drawRect = drawMediaContain(
                ctx,
                lv,
                lv.videoWidth,
                lv.videoHeight,
                canvas.width,
                canvas.height
              );
              if (liveOverlayRef.current.statusBadge === 'STANDBY' && isConveyorRunning) {
                liveOverlayRef.current.statusBadge = 'SCANNING';
              }
            } else if (
              localMediaFeed.type === 'image' &&
              localImgRef.current &&
              localImgRef.current.complete &&
              localImgRef.current.naturalWidth > 0
            ) {
              const img = localImgRef.current;
              drawRect = drawMediaContain(
                ctx,
                img,
                img.naturalWidth,
                img.naturalHeight,
                canvas.width,
                canvas.height
              );
              if (liveOverlayRef.current.statusBadge === 'STANDBY' && isConveyorRunning) {
                liveOverlayRef.current.statusBadge = 'SCANNING';
              }
            }
          } else if (cameraSource === 'WEBCAM') {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 2;
            ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);
            ctx.fillStyle = '#e2e8f0';
            ctx.font = 'bold 14px monospace';
            ctx.fillText('BROWSER WEBCAM / USB CAMERA — STANDBY', 125, canvas.height / 2 - 14);
            ctx.fillStyle = '#94a3b8';
            ctx.font = '12px monospace';
            ctx.fillText(
              'Click "Connect Camera" above, or click "Upload Video/Photo" for file feed',
              76,
              canvas.height / 2 + 14
            );
          } else if (
            cameraSource === 'STREAM_URL' &&
            streamImgRef.current &&
            streamImgRef.current.complete &&
            streamImgRef.current.naturalWidth > 0
          ) {
            try {
              const img = streamImgRef.current;
              drawRect = drawMediaContain(
                ctx,
                img,
                img.naturalWidth,
                img.naturalHeight,
                canvas.width,
                canvas.height
              );
            } catch {
              ctx.fillStyle = '#0f172a';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.strokeStyle = '#dc2626';
              ctx.lineWidth = 2;
              ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);
              ctx.fillStyle = '#fecaca';
              ctx.font = 'bold 14px monospace';
              ctx.fillText('IP STREAM UNREACHABLE OR CORS BLOCKED', 120, canvas.height / 2 - 10);
              ctx.fillStyle = '#94a3b8';
              ctx.font = '12px monospace';
              ctx.fillText(
                'Enable CORS headers on stream source or use Browser Webcam',
                105,
                canvas.height / 2 + 16
              );
            }
          } else if (cameraSource === 'STREAM_URL') {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = 2;
            ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);
            ctx.fillStyle = '#e2e8f0';
            ctx.font = 'bold 14px monospace';
            ctx.fillText('IP / MJPEG STREAM ENDPOINT — AWAITING FRAMES', 105, canvas.height / 2 - 14);
            ctx.fillStyle = '#94a3b8';
            ctx.font = '12px monospace';
            ctx.fillText(
              'Provide a CORS-enabled HTTP MJPEG/snapshot URL above or switch camera',
              68,
              canvas.height / 2 + 14
            );
          } else {
            // Advance simulated belt position if running
            if (isConveyorRunning && !retryInProgressRef.current) {
              const pxPerSec = beltSpeedMPerMin * 5.2;
              beltOffsetRef.current += pxPerSec * dt;
              pkgXRef.current += pxPerSec * dt;

              // Photoelectric beam crossing trigger at X = CANVAS_W / 2
              const sensorX = CANVAS_W * 0.5;
              if (
                triggerMode === 'PHOTO_EYE' &&
                !sensorTriggeredForCurrentPkgRef.current &&
                pkgXRef.current >= sensorX - 8
              ) {
                sensorTriggeredForCurrentPkgRef.current = true;
                captureAndEvaluateFrame(0, undefined, true);
              }

              if (pkgXRef.current > CANVAS_W + 140) {
                pkgXRef.current = -120;
                pkgIdxRef.current = (pkgIdxRef.current + 1) % CONVEYOR_PACKAGE_TEMPLATES.length;
                sensorTriggeredForCurrentPkgRef.current = false;
              }
            } else if (pkgXRef.current < 100) {
              pkgXRef.current = CANVAS_W * 0.5;
            }

            const pinnedDatasetRecord = selectedDatasetSimId
              ? activeDataset.find((r) => r.product_id === selectedDatasetSimId) || null
              : null;
            const activeSpec = pinnedDatasetRecord
              ? syntheticRecordToConveyorSpec(pinnedDatasetRecord)
              : CONVEYOR_PACKAGE_TEMPLATES[pkgIdxRef.current % CONVEYOR_PACKAGE_TEMPLATES.length];
            const effectiveSimFault =
              cameraSource === 'SIM_CAM_03' && !injectedFault
                ? pkgIdxRef.current % 2 === 1
                  ? 'OPT-GLARE-02'
                  : null
                : injectedFault;

            drawSimulatedConveyorFrame(
              ctx,
              canvas.width,
              canvas.height,
              cameraSource,
              beltOffsetRef.current,
              activeSpec,
              pkgXRef.current,
              effectiveSimFault
            );
          }

          drawCanvasVisionOverlay(ctx, drawRect, liveOverlayRef.current, isLiveMode);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    activeDataset,
    addonEnabled,
    beltSpeedMPerMin,
    cameraSource,
    captureAndEvaluateFrame,
    injectedFault,
    isConveyorRunning,
    localMediaFeed,
    selectedDatasetSimId,
    triggerMode,
    webcamActive,
  ]);

  // Continuous FPS Frame Grabber Interval (0.25 FPS to 5 FPS with inFlight guard)
  useEffect(() => {
    if (!addonEnabled || !isConveyorRunning || autoInspectPaused || triggerMode !== 'CONTINUOUS_FPS') {
      return;
    }
    const ms = Math.max(200, Math.round(1000 / Math.max(0.25, grabberFps)));
    const runTick = () => {
      if (!retryInProgressRef.current && !evalInFlightRef.current && !isAnalyzingLabelRef.current) {
        captureAndEvaluateFrame(0, undefined, true);
      }
    };
    const isLiveFeed = cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL';
    const initialTimer =
      isLiveFeed && !lastAnalyzedFingerprintRef.current ? setTimeout(runTick, 80) : null;
    const timer = setInterval(runTick, ms);
    return () => {
      if (initialTimer) clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [
    addonEnabled,
    autoInspectPaused,
    cameraSource,
    captureAndEvaluateFrame,
    grabberFps,
    isConveyorRunning,
    triggerMode,
  ]);

  // Periodic passive optical health readout while running (skips state updates if metrics are steady)
  useEffect(() => {
    if (!addonEnabled) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      const next = analyzeCanvasOpticalHealth(
        ctx,
        canvas.width,
        canvas.height,
        beltSpeedMPerMin,
        injectedFault
      );
      setLiveOpticalMetrics((prev) => {
        if (
          Math.abs(next.brightnessMean - prev.brightnessMean) <= 1 &&
          Math.abs(next.sharpnessScore - prev.sharpnessScore) <= 1 &&
          Math.abs(next.glarePercent - prev.glarePercent) <= 0.5 &&
          next.isOccluded === prev.isOccluded &&
          next.motionBlurRisk === prev.motionBlurRisk
        ) {
          return prev;
        }
        return next;
      });
    }, 600);
    return () => window.clearInterval(timer);
  }, [addonEnabled, beltSpeedMPerMin, injectedFault]);

  // Optional Gemini Vision Deep Audit on a captured conveyor snapshot
  const handleRunServerAiAudit = async (event: ConveyorInspectionEvent) => {
    setAiAuditingId(event.id);
    setSyncNotice(null);
    try {
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          image: event.snapshotDataUrl,
          productNameHint: event.productName,
          categoryHint: event.category,
          locationHint: `Assembly Line #1 · ${event.cameraSource}`,
          opticalMetrics: {
            brightnessMean: event.opticalMetrics.brightnessMean,
            contrastStdDev: event.opticalMetrics.contrastStdDev,
            sharpnessScore: event.opticalMetrics.sharpnessScore,
            glarePercent: event.opticalMetrics.glarePercent,
            motionBlurRisk: event.opticalMetrics.motionBlurRisk,
          },
        }),
      });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!isMountedRef.current) return;
      if (res.ok && data?.inspection) {
        const mergedRecord: InspectionRecord = {
          ...data.inspection,
          sourceMode: data.sourceMode ?? data.inspection.sourceMode,
          qualityStatus: data.qualityStatus ?? data.inspection.qualityStatus,
          qualityHints: data.qualityHints ?? data.inspection.qualityHints,
          fallbackReason: data.fallbackReason ?? data.inspection.fallbackReason,
          rawText: data.rawText ?? data.inspection.rawText,
          imageTelemetry: data.imageTelemetry ?? data.inspection.imageTelemetry,
          validationResult: data.validationResult ?? data.inspection.validationResult,
        };
        onSyncInspectionToApp(mergedRecord, data.activity, false);
        setConveyorEvents((prev) =>
          prev.map((ev) =>
            ev.id === event.id
              ? {
                  ...ev,
                  syncedToRepository: true,
                  repositoryInspectionId: mergedRecord.id,
                  recordDraft: mergedRecord,
                  complianceScore: mergedRecord.complianceScore,
                  verdict: mergedRecord.verdict,
                }
              : ev
          )
        );
        setLiveInspectionSnapshot((prev) =>
          prev
            ? {
                ...prev,
                inspectionRecord: mergedRecord,
                sourceMode: mergedRecord.sourceMode,
                qualityStatus: mergedRecord.qualityStatus,
                qualityHints: mergedRecord.qualityHints,
                fallbackReason: mergedRecord.fallbackReason ?? null,
                rawText: mergedRecord.rawText ?? null,
              }
            : prev
        );
      } else {
        setSyncNotice(data?.error || `Server AI audit returned HTTP ${res.status}.`);
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        setSyncNotice(
          `Server AI deep-verify temporarily unavailable (${err?.message || 'network error'}).`
        );
      }
    } finally {
      if (isMountedRef.current) {
        setAiAuditingId(null);
      }
    }
  };

  // Manual Fault Injection Trigger
  const handleInjectFault = (code: OpticalFaultCode) => {
    setInjectedFault(code);
    if (code === 'CAM-DISCONNECT-04') {
      setHarnessChannels((prev) =>
        prev.map((ch) => (ch.channelId === 'CH2' ? { ...ch, status: 'FAULT' } : ch))
      );
    } else if (code === 'HARNESS-TIMEOUT-05') {
      setHarnessChannels((prev) =>
        prev.map((ch) => (ch.channelId === 'CH3' ? { ...ch, status: 'FAULT' } : ch))
      );
    }
    if (faultTimeoutRef.current !== null) {
      window.clearTimeout(faultTimeoutRef.current);
    }
    faultTimeoutRef.current = window.setTimeout(() => {
      faultTimeoutRef.current = null;
      if (isMountedRef.current) {
        captureAndEvaluateFrame(0);
      }
    }, 120);
  };

  const handleClearAllFaults = () => {
    setInjectedFault(null);
    setActiveFaultAlert(null);
    setRetryStatusText(null);
    setHarnessChannels((prev) =>
      prev.map((ch) => ({
        ...ch,
        status: 'CONTINUITY_OK',
        lastCheckedAt: new Date().toISOString(),
      }))
    );
    setActuatorState((prev) => ({
      ...prev,
      stopperGateState: 'OPEN',
      andonLight: 'GREEN',
      lastCommandLabel: 'FAULT CLEARED — Line Resumed',
      lastCommandAt: new Date().toISOString(),
    }));
  };

  const handleAcknowledgeMessage = (id: string) => {
    setOperatorMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, acknowledged: true } : m))
    );
    if (activeFaultAlert) {
      setActiveFaultAlert((prev) => (prev ? { ...prev, acknowledged: true } : null));
    }
  };

  const handleResolveMessage = (id: string) => {
    setOperatorMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, acknowledged: true, resolved: true } : m))
    );
    handleClearAllFaults();
  };

  const handleSendOperatorMessage = (textOverride?: string, severityOverride?: OperatorMessage['severity']) => {
    const content = (textOverride ?? customOperatorText).trim();
    if (!content) return;
    const msg: OperatorMessage = {
      id: `MSG-OP-${Date.now()}`,
      timestamp: new Date().toISOString(),
      sender: 'OPERATOR',
      severity: severityOverride || customOperatorSeverity,
      text: content,
      acknowledged: false,
      resolved: false,
    };
    setOperatorMessages((prev) => [msg, ...prev]);
    if (!textOverride) setCustomOperatorText('');
  };

  // If Standard Compliance Portal mode is active, display safe opt-in gate without altering core app
  if (!addonEnabled) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-8 max-w-3xl mx-auto my-6 space-y-5">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-slate-900 text-emerald-400 shrink-0">
            <Cable className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <div className="text-xs font-mono font-semibold text-slate-500">
              Optional Factory Module · Isolated Add-On
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              Assembly Line AI &amp; Conveyor Automation
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              The portal is currently running in <strong>Standard Compliance Portal</strong> mode. All core inspection dashboards, scanners, repositories, alerts, and rulebooks remain completely untouched. Enable the Conveyor &amp; Actuator Automation add-on to connect live line cameras, photoelectric triggers, pneumatic reject diverters, and optical fault guardrails.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="font-bold text-slate-900 block">1. Live Camera &amp; Stream</span>
            <span className="text-slate-600 text-[11px]">
              Webcam, MJPEG/RTSP relay, or Cam-01..03 simulated line feeds with photo-eye triggers.
            </span>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="font-bold text-slate-900 block">2. Actuator &amp; Harness PLC</span>
            <span className="text-slate-600 text-[11px]">
              Pneumatic reject pusher, solenoid stopper, Andon tower &amp; WebSocket/Webhook bridge.
            </span>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <span className="font-bold text-slate-900 block">3. Optical Fault Watchdog</span>
            <span className="text-slate-600 text-[11px]">
              Exposure/blur guard, 2-frame anti-false-reject debounce &amp; live operator dispatch.
            </span>
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end">
          <button
            type="button"
            onClick={() => setAddonEnabled(true)}
            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
          >
            <Zap className="w-4 h-4" />
            Enable Conveyor &amp; Actuator Automation Add-On
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Non-hidden backing video/media elements so browsers decode frames onto Canvas */}
      <video
        ref={videoRef}
        className="w-px h-px opacity-0 pointer-events-none absolute -z-10"
        autoPlay
        playsInline
        muted
      />
      {localMediaFeed?.type === 'video' && Boolean(localMediaFeed.url) && (
        <video
          ref={localVideoRef}
          src={localMediaFeed.url}
          className="w-px h-px opacity-0 pointer-events-none absolute -z-10"
          autoPlay
          loop
          playsInline
          muted
        />
      )}
      {localMediaFeed?.type === 'image' && Boolean(localMediaFeed.url) && (
        <img
          ref={localImgRef}
          src={localMediaFeed.url}
          alt="Local Package Feed"
          className="w-px h-px opacity-0 pointer-events-none absolute -z-10"
        />
      )}
      <input
        ref={mediaInputRef}
        type="file"
        accept="video/*,image/*"
        onChange={handleLoadLocalMedia}
        className="hidden"
      />
      {cameraSource === 'STREAM_URL' && streamUrl.trim().length > 0 && (
        <img
          ref={streamImgRef}
          src={streamUrl.trim()}
          crossOrigin="anonymous"
          alt="IP Stream Source"
          className="w-px h-px opacity-0 pointer-events-none absolute -z-10"
        />
      )}

      {/* Real-Time Optical Fault Alert Banner */}
      {activeFaultAlert && !activeFaultAlert.resolved && (
        <div
          className={`rounded-xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
            activeFaultAlert.severity === 'CRITICAL'
              ? 'bg-rose-50 border-rose-300 text-rose-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                activeFaultAlert.severity === 'CRITICAL' ? 'text-rose-600' : 'text-amber-600'
              }`}
            />
            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold bg-white/80 px-2 py-0.5 rounded border border-current/20">
                  {activeFaultAlert.code}
                </span>
                <span className="font-bold text-sm">{activeFaultAlert.title}</span>
                <span className="text-[11px] opacity-75">
                  · {activeFaultAlert.cameraSource} ·{' '}
                  {new Date(activeFaultAlert.timestamp).toLocaleTimeString('en-IN')}
                </span>
              </div>
              <p className="text-[11px] font-medium">
                <strong>Recommended Action:</strong> {activeFaultAlert.recommendedAction}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!activeFaultAlert.acknowledged && (
              <button
                type="button"
                onClick={() =>
                  setActiveFaultAlert((prev) => (prev ? { ...prev, acknowledged: true } : null))
                }
                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Acknowledge
              </button>
            )}
            <button
              type="button"
              onClick={handleClearAllFaults}
              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              Resolve &amp; Resume Line
            </button>
          </div>
        </div>
      )}

      {/* Top Line Telemetry & Trigger Control Strip */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
              <span>Conveyor Automation Add-On</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Ruleset {rulesDataset.version}</span>
              <span aria-hidden="true">·</span>
              <span
                className={`font-semibold ${
                  isConveyorRunning ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {isConveyorRunning ? 'Line Running' : 'Line Standby'}
              </span>
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              Assembly Line AI &amp; Automated Sortation Controller
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsConveyorRunning(!isConveyorRunning)}
              className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                isConveyorRunning
                  ? 'bg-amber-600 hover:bg-amber-500 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {isConveyorRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isConveyorRunning ? 'Pause Conveyor Line' : 'Start Conveyor Line'}
            </button>

            <button
              type="button"
              onClick={() => captureAndEvaluateFrame(0)}
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              Manual Test Pulse
            </button>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 bg-slate-100 px-3 py-2 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={autoEscalateCritical}
                onChange={(e) => setAutoEscalateCritical(e.target.checked)}
                className="accent-rose-600"
              />
              Auto-Escalate Violations
            </label>
          </div>
        </div>

        {/* Speed, Trigger Mode & Line KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1">
            <label className="font-semibold text-slate-600 block text-[11px]">
              Trigger Mode
            </label>
            <select
              value={triggerMode}
              onChange={(e) => setTriggerMode(e.target.value as ConveyorTriggerMode)}
              className="w-full px-2 py-1.5 rounded border border-slate-300 bg-white text-xs font-medium"
            >
              <option value="PHOTO_EYE">Photoelectric Sensor Trigger</option>
              <option value="CONTINUOUS_FPS">Continuous Frame Grabber (FPS)</option>
              <option value="MANUAL_PULSE">Manual Test Pulse Only</option>
            </select>
          </div>

          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1">
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>Belt Speed</span>
              <span className="font-mono tabular-nums text-slate-900">{beltSpeedMPerMin} m/min</span>
            </div>
            <input
              type="range"
              min={8}
              max={55}
              value={beltSpeedMPerMin}
              onChange={(e) => setBeltSpeedMPerMin(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
            <span className="text-[10px] text-slate-500 block">
              {beltSpeedMPerMin > 38 ? 'Exceeds 38 m/min blur guard' : 'Shutter sync nominal'}
            </span>
          </div>

          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
            <div className="flex justify-between items-center text-[11px] font-semibold text-slate-600">
              <span>
                {triggerMode === 'CONTINUOUS_FPS' || cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL'
                  ? 'Live Analysis FPS'
                  : 'Simulated Line Rate'}
              </span>
              <span className="font-mono tabular-nums text-slate-900">
                {triggerMode === 'CONTINUOUS_FPS' || cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL'
                  ? `${grabberFps} FPS (${
                      1 / grabberFps >= 1
                        ? `${(1 / grabberFps).toFixed(1)}s`
                        : `${Math.round(1000 / grabberFps)}ms`
                    })`
                  : `${targetLineRatePpm} pkg/min`}
              </span>
            </div>
            {triggerMode === 'CONTINUOUS_FPS' || cameraSource === 'WEBCAM' || cameraSource === 'STREAM_URL' ? (
              <div className="space-y-1.5">
                <input
                  type="range"
                  aria-label="Analysis Frame Rate (FPS)"
                  min={0.25}
                  max={5}
                  step={0.25}
                  value={grabberFps}
                  onChange={(e) => {
                    setGrabberFps(Number(e.target.value));
                    if (triggerMode !== 'CONTINUOUS_FPS') setTriggerMode('CONTINUOUS_FPS');
                  }}
                  className="w-full accent-blue-600"
                />
                <div className="flex flex-wrap items-center gap-1">
                  {[0.25, 0.5, 1, 2, 5].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setGrabberFps(preset);
                        if (triggerMode !== 'CONTINUOUS_FPS') setTriggerMode('CONTINUOUS_FPS');
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border cursor-pointer ${
                        grabberFps === preset
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {preset} FPS
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      if (!isConveyorRunning) {
                        setTriggerMode('CONTINUOUS_FPS');
                        setIsConveyorRunning(true);
                        setAutoInspectPaused(false);
                      } else {
                        setAutoInspectPaused((prev) => !prev);
                      }
                    }}
                    className={`ml-auto px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                      autoInspectPaused || !isConveyorRunning
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                  >
                    {autoInspectPaused || !isConveyorRunning ? 'Resume Auto' : 'Pause Auto'}
                  </button>
                </div>
              </div>
            ) : (
              <input
                type="range"
                min={10}
                max={90}
                value={targetLineRatePpm}
                onChange={(e) => setTargetLineRatePpm(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            )}
          </div>

          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-slate-600">Line Yield Telemetry</span>
            <div className="font-mono tabular-nums text-xs space-y-0.5 mt-1">
              <div className="flex justify-between">
                <span className="text-emerald-700 font-bold">Passed:</span>
                <span>{actuatorState.totalPassed}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-rose-700 font-bold">Rejected:</span>
                <span>{actuatorState.rejectBinCount}</span>
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-slate-600">Anti-False-Reject Hold</span>
            <div className="font-mono tabular-nums text-lg font-bold text-amber-700 mt-1">
              {actuatorState.totalUncertainRetries}
            </div>
            <span className="text-[10px] text-slate-500">Optical retries prevented bad drops</span>
          </div>
        </div>
      </div>

      {/* Main Workspace Split: Live Gantry Viewport + Actuator & Wiring Harness */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 7 Cols: Live Camera Feed + Optical Guardrails */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Camera className="w-4 h-4 text-emerald-600" />
                  Live Conveyor Camera &amp; Gantry Frame Processor
                </h3>
                <p className="text-[11px] text-slate-500">
                  Real-time frame capture with optical sharpness/exposure validation and LM-PCR 2011 rules check
                  {cameraHardwareInfo && cameraSource === 'WEBCAM' ? ` · ${cameraHardwareInfo}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={cameraSource}
                  onChange={(e) => {
                    const val = e.target.value as CameraSourceType;
                    if (val !== 'WEBCAM') stopWebcam();
                    setLastDecodedQr(null);
                    setLiveInspectionSnapshot(null);
                    lastQrCooldownRef.current = null;
                    lastAnalyzedFingerprintRef.current = null;
                    lastReportedFingerprintRef.current = null;
                    liveOverlayRef.current = {
                      roiState: 'EMPTY',
                      statusBadge: 'STANDBY',
                      qrSeenAt: 0,
                      isViolation: false,
                      labelBoxes: [],
                    };
                    setCameraSource(val);
                  }}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-medium"
                >
                  <option value="SIM_CAM_01">Cam-01 Top-Down Label (Sim)</option>
                  <option value="SIM_CAM_02">Cam-02 Side MRP/Batch (Sim)</option>
                  <option value="SIM_CAM_03">Cam-03 Optical Health Sensor (Sim)</option>
                  <option value="WEBCAM">Browser Webcam / USB Camera</option>
                  <option value="STREAM_URL">MJPEG / RTSP-HTTP Bridge URL</option>
                </select>

                {cameraSource === 'WEBCAM' && (
                  <>
                    {videoDevices.length > 1 && (
                      <select
                        value={selectedDeviceId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedDeviceId(nextId);
                          if (webcamActive) startWebcam(nextId);
                        }}
                        className="px-2 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-medium max-w-[160px]"
                      >
                        {videoDevices.map((dev, idx) => (
                          <option key={dev.deviceId || idx} value={dev.deviceId}>
                            {dev.label || `USB Camera ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      disabled={isConnectingWebcam}
                      onClick={() => (webcamActive ? stopWebcam() : startWebcam())}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                        webcamActive
                          ? 'bg-rose-600 text-white'
                          : 'bg-blue-600 hover:bg-blue-500 text-white'
                      }`}
                    >
                      {isConnectingWebcam
                        ? 'Connecting...'
                        : webcamActive
                        ? 'Stop Webcam'
                        : 'Connect Camera'}
                    </button>
                    <button
                      type="button"
                      onClick={() => mediaInputRef.current?.click()}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      title="Load local conveyor video clip or package image instead of live webcam"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Video/Photo
                    </button>
                  </>
                )}
              </div>
            </div>

            {cameraSource === 'WEBCAM' && localMediaFeed && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center justify-between gap-2">
                <span>
                  Active Local Camera Substitute: <strong className="font-mono">{localMediaFeed.name}</strong> ({localMediaFeed.type})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLocalMediaFeed(null);
                    setLastDecodedQr(null);
                    setLiveInspectionSnapshot(null);
                    lastQrCooldownRef.current = null;
                    liveOverlayRef.current = {
                      roiState: 'EMPTY',
                      statusBadge: 'STANDBY',
                      qrSeenAt: 0,
                      isViolation: false,
                      labelBoxes: [],
                    };
                  }}
                  className="text-emerald-800 font-semibold underline cursor-pointer shrink-0"
                >
                  Clear Feed
                </button>
              </div>
            )}

            {cameraSource === 'STREAM_URL' && (
              <div className="flex items-center gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-xs">
                <span className="font-semibold text-slate-600 shrink-0">Stream Endpoint:</span>
                <input
                  type="text"
                  value={streamUrl}
                  onChange={(e) => setStreamUrl(e.target.value)}
                  placeholder="http://localhost:8081/video_feed.mjpg"
                  className="flex-1 px-2.5 py-1 rounded border border-slate-300 bg-white font-mono text-xs"
                />
              </div>
            )}

            {cameraError && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-950 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold text-rose-900 flex items-center gap-2">
                        <span>
                          {cameraErrorCode === 'PERMISSION_DENIED'
                            ? 'Camera Permission Denied'
                            : cameraErrorCode === 'NOT_FOUND'
                            ? 'No Camera Hardware Detected'
                            : cameraErrorCode === 'IN_USE'
                            ? 'Camera Busy in Another App'
                            : 'Camera Connection Error'}
                        </span>
                        {cameraPermissionState !== 'unknown' && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-rose-100 border border-rose-300 text-rose-800">
                            permission: {cameraPermissionState}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-rose-800 leading-relaxed">{cameraError}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCameraError(null);
                      setCameraErrorCode(null);
                    }}
                    className="text-rose-700 font-semibold hover:underline cursor-pointer shrink-0 text-[11px]"
                  >
                    Dismiss
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => startWebcam()}
                    className="px-3 py-1.5 bg-rose-700 hover:bg-rose-600 text-white rounded-md text-[11px] font-bold cursor-pointer"
                  >
                    Retry Permission
                  </button>
                  {typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-white hover:bg-rose-100/60 text-rose-900 border border-rose-300 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open in New Tab to Allow Camera
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-md text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    Load Video / Package Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCameraError(null);
                      setCameraErrorCode(null);
                      const fallbackRecord = activeDataset[0];
                      if (fallbackRecord) {
                        handleSimulateFromDataset(fallbackRecord.product_id);
                        showToast('Switched to Dataset Demo Mode', {
                          description: `Loaded ${fallbackRecord.product_name} from active dataset`,
                          variant: 'info',
                        });
                      } else {
                        setCameraSource('SIM_CAM_01');
                      }
                    }}
                    className="px-3 py-1.5 bg-[#10B981] hover:bg-emerald-400 text-[#0B1120] rounded-md text-[11px] font-bold cursor-pointer"
                  >
                    Switch to Dataset Demo Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCameraError(null);
                      setCameraErrorCode(null);
                      setCameraSource('SIM_CAM_01');
                    }}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-[11px] font-semibold cursor-pointer"
                  >
                    Switch to Cam-01 (Sim)
                  </button>
                </div>
              </div>
            )}

            {/* Quick-Select Demo Bridge: Simulate / Test directly from Active Compliance Dataset */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-[#F7F6F2] border border-[#E2DFD7] text-xs">
              <div className="flex items-center gap-2 shrink-0">
                <Database className="w-3.5 h-3.5 text-[#1B3B6F]" />
                <label
                  htmlFor="dataset-sim-select"
                  className="font-semibold text-[#16181D] whitespace-nowrap"
                >
                  Simulate / Test from Dataset:
                </label>
              </div>
              <div className="flex flex-1 items-center gap-2 min-w-0">
                <select
                  id="dataset-sim-select"
                  aria-label="Simulate / Test from Dataset"
                  value={selectedDatasetSimId}
                  onChange={(e) => handleSimulateFromDataset(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-[#E2DFD7] bg-[#FFFFFF] text-xs font-medium text-[#16181D] cursor-pointer"
                >
                  <option value="">
                    Select synthetic SKU to preview label &amp; QR validation ({activeDataset.length} available)...
                  </option>
                  {activeDataset.slice(0, 100).map((rec) => (
                    <option key={`${rec.product_id}-${rec.sku_gtin}`} value={rec.product_id}>
                      [{rec.ground_truth_status}] {rec.product_id} · {rec.product_name} ({rec.mrp_declared})
                    </option>
                  ))}
                </select>
                {selectedDatasetSimId && (
                  <button
                    type="button"
                    onClick={() => setSelectedDatasetSimId('')}
                    className="px-2.5 py-1.5 rounded-md border border-[#E2DFD7] bg-[#FFFFFF] hover:bg-[#ECEAE3] text-[11px] font-semibold text-[#5A606A] cursor-pointer shrink-0"
                  >
                    Clear Pin
                  </button>
                )}
              </div>
            </div>

            {/* Live Canvas Viewport */}
            <div className="relative rounded-lg overflow-hidden border border-slate-800 bg-slate-950">
              <canvas
                ref={canvasRef}
                width={CANVAS_W}
                height={CANVAS_H}
                className="w-full h-auto block"
              />

              {isConnectingWebcam && (
                <div
                  role="status"
                  aria-label="Initializing webcam stream"
                  className="absolute inset-0 bg-[#0B1120]/90 backdrop-blur-xs flex flex-col items-center justify-center p-6 space-y-3 z-20"
                >
                  <div className="w-full max-w-xs space-y-2.5">
                    <div className="flex items-center justify-center gap-2 text-xs font-mono font-bold text-[#10B981]">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Initializing Optical Camera &amp; Autofocus...</span>
                    </div>
                    <div className="h-2.5 rounded bg-slate-800 overflow-hidden relative">
                      <div className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-emerald-500/40 to-transparent animate-hud-shimmer" />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="h-2 rounded bg-slate-800" />
                      <div className="h-2 rounded bg-slate-800" />
                      <div className="h-2 rounded bg-slate-800" />
                    </div>
                  </div>
                </div>
              )}

              {retryStatusText && (
                <div className="absolute bottom-3 left-3 right-3 bg-amber-950/90 border border-amber-500 text-amber-200 px-3 py-2 rounded-lg text-xs font-mono flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
                    {retryStatusText}
                  </span>
                  <span>Pusher Inhibited (Safe)</span>
                </div>
              )}
            </div>

            {/* Live Decoded QR / Barcode Readout */}
            <div className="p-2.5 rounded-lg bg-slate-900 text-slate-100 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <QrCode className="w-4 h-4 text-emerald-400 shrink-0" />
                {lastDecodedQr ? (
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-emerald-300">
                      [{lastDecodedQr.formatName}]
                    </span>{' '}
                    <span className="font-mono text-slate-200 break-all">
                      {lastDecodedQr.rawText}
                    </span>
                    {lastDecodedQr.registeredProduct && (
                      <span className="text-slate-400 ml-2">
                        · {lastDecodedQr.registeredProduct}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-slate-400 font-mono">
                    QR / Barcode Scanner Ready — point camera at QR/barcode or run conveyor pulse
                  </span>
                )}
              </div>
              {lastDecodedQr && (
                <span className="text-[10px] font-mono text-slate-400 shrink-0">
                  {new Date(lastDecodedQr.verifiedAt).toLocaleTimeString('en-IN')}
                </span>
              )}
            </div>

            {/* Real-Time Optical Health Telemetry Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 font-semibold block">Exposure (Luma)</span>
                <span
                  className={`font-mono tabular-nums font-bold text-sm ${
                    liveOpticalMetrics.brightnessMean < 40 || liveOpticalMetrics.brightnessMean > 220
                      ? 'text-rose-600'
                      : 'text-slate-900'
                  }`}
                >
                  {liveOpticalMetrics.brightnessMean} / 255
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 font-semibold block">Edge Sharpness</span>
                <span
                  className={`font-mono tabular-nums font-bold text-sm ${
                    liveOpticalMetrics.sharpnessScore < 30 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {liveOpticalMetrics.sharpnessScore}%
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 font-semibold block">Specular Glare</span>
                <span
                  className={`font-mono tabular-nums font-bold text-sm ${
                    liveOpticalMetrics.glarePercent > 25 ? 'text-amber-600' : 'text-slate-900'
                  }`}
                >
                  {liveOpticalMetrics.glarePercent}%
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] text-slate-500 font-semibold block">Contrast StdDev</span>
                <span className="font-mono tabular-nums font-bold text-sm text-slate-900">
                  {liveOpticalMetrics.contrastStdDev}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
              <span className="text-slate-600">
                <strong>Shutter &amp; Lighting Watchdog:</strong> {liveOpticalMetrics.recommendedShutterNote}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-400">Inject Optical Fault Test:</span>
                <button
                  type="button"
                  onClick={() => handleInjectFault('OPT-BLUR-01')}
                  className="px-2 py-1 bg-slate-100 hover:bg-amber-100 text-slate-700 rounded border border-slate-200 font-mono text-[10px] cursor-pointer"
                >
                  Motion Blur
                </button>
                <button
                  type="button"
                  onClick={() => handleInjectFault('OPT-GLARE-02')}
                  className="px-2 py-1 bg-slate-100 hover:bg-amber-100 text-slate-700 rounded border border-slate-200 font-mono text-[10px] cursor-pointer"
                >
                  Lens Glare
                </button>
                <button
                  type="button"
                  onClick={() => handleInjectFault('OPT-EXPOSURE-03')}
                  className="px-2 py-1 bg-slate-100 hover:bg-rose-100 text-slate-700 rounded border border-slate-200 font-mono text-[10px] cursor-pointer"
                >
                  Occlusion
                </button>
                {injectedFault && (
                  <button
                    type="button"
                    onClick={handleClearAllFaults}
                    className="px-2 py-1 bg-emerald-600 text-white rounded font-mono text-[10px] font-bold cursor-pointer"
                  >
                    Clear Fault
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Actuator, Stack Light, Wiring Harness & Hardware Bridge */}
        <div className="lg:col-span-5 space-y-4">
          {/* Actuator & Andon Tower */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-slate-700" />
                Actuator &amp; Andon Stack Tower
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                Zero-Intervention Sortation
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
              {/* Physical-style Stack Light Tower */}
              <div className="bg-slate-900 text-white rounded-lg p-3 flex flex-col items-center justify-between border border-slate-800">
                <span className="text-[10px] font-mono text-slate-400">ANDON TOWER</span>
                <div className="flex flex-col gap-2 my-2 bg-slate-950 p-2 rounded-md border border-slate-800">
                  {(['RED', 'AMBER', 'GREEN'] as AndonColor[]).map((color) => {
                    const active = actuatorState.andonLight === color;
                    const bgClass =
                      color === 'RED'
                        ? active
                          ? 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.85)]'
                          : 'bg-rose-950/60'
                        : color === 'AMBER'
                        ? active
                          ? 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.85)]'
                          : 'bg-amber-950/60'
                        : active
                        ? 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.85)]'
                        : 'bg-emerald-950/60';
                    return <div key={color} className={`w-7 h-7 rounded-full border border-white/10 ${bgClass}`} />;
                  })}
                </div>
                <span className="text-[11px] font-mono font-bold text-slate-200">
                  {actuatorState.andonLight}
                </span>
              </div>

              {/* Diverter & Gate Controls */}
              <div className="sm:col-span-2 flex flex-col justify-between gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] text-slate-500 block font-semibold">
                      Pneumatic Reject Diverter
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        actuatorState.pusherState === 'EXTENDED_REJECT'
                          ? 'text-rose-700'
                          : 'text-slate-900'
                      }`}
                    >
                      {actuatorState.pusherState}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActuatorState((prev) => ({
                        ...prev,
                        pusherState: 'EXTENDED_REJECT',
                        rejectBinCount: prev.rejectBinCount + 1,
                        lastCommandLabel: 'MANUAL_DIVERTER_PULSE',
                        lastCommandAt: new Date().toISOString(),
                      }));
                      dispatchActuatorCommand('TRIGGER_REJECT_DIVERTER', 'CH3', { manual: true });
                      setTimeout(
                        () => setActuatorState((prev) => ({ ...prev, pusherState: 'IDLE' })),
                        600
                      );
                    }}
                    className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded text-[11px] font-bold cursor-pointer"
                  >
                    Pulse Diverter
                  </button>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] text-slate-500 block font-semibold">
                      Solenoid Stopper Gate
                    </span>
                    <span className="font-mono font-bold text-slate-900">
                      {actuatorState.stopperGateState}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next =
                        actuatorState.stopperGateState === 'OPEN' ? 'HOLDING_RESCAN' : 'OPEN';
                      setActuatorState((prev) => ({
                        ...prev,
                        stopperGateState: next,
                        lastCommandLabel: `GATE_${next}`,
                        lastCommandAt: new Date().toISOString(),
                      }));
                      dispatchActuatorCommand('HOLD_GATE_RESCAN', 'CH1', { gateState: next });
                    }}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded text-[11px] font-semibold cursor-pointer"
                  >
                    Toggle Gate
                  </button>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] text-slate-500 block font-semibold">
                      Reject Bin Counter
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-900">
                      {actuatorState.rejectBinCount} / {actuatorState.rejectBinCapacity} units
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActuatorState((prev) => ({ ...prev, rejectBinCount: 0 }))}
                    className="px-2 py-1 text-slate-600 hover:text-rose-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Empty Bin
                  </button>
                </div>
              </div>
            </div>

            {/* Wiring Harness Continuity Matrix */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Cable className="w-3.5 h-3.5 text-slate-600" />
                  Wiring Harness Continuity (CH1–CH4)
                </span>
                <button
                  type="button"
                  onClick={() => handleInjectFault('HARNESS-TIMEOUT-05')}
                  className="text-[11px] text-rose-700 hover:underline font-semibold cursor-pointer"
                >
                  Simulate CH3 Fault
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                {harnessChannels.map((ch) => (
                  <div
                    key={ch.channelId}
                    className={`p-2 rounded border flex items-center justify-between ${
                      ch.status === 'FAULT'
                        ? 'bg-rose-50 border-rose-300 text-rose-900'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-bold block truncate">
                        {ch.channelId}: {ch.label}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {ch.pinSpec} · {ch.voltage}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[10px] font-bold shrink-0 ${
                        ch.status === 'FAULT' ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {ch.status === 'FAULT' ? 'FAULT' : 'OK'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Hardware Bridge / Webhook Config */}
            <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-blue-600" />
                  PLC / Microcontroller Hardware Bridge
                </span>
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bridgeConfig.dryRunSafeMode}
                    onChange={(e) => {
                      const nextDryRun = e.target.checked;
                      if (nextDryRun) {
                        setBridgeConfig((prev) => ({ ...prev, dryRunSafeMode: true }));
                        setLiveActuationConfirmed(false);
                        setPendingLiveConfirmation(false);
                      } else {
                        setPendingLiveConfirmation(true);
                      }
                    }}
                    className="accent-emerald-600"
                  />
                  <Lock className="w-3 h-3 text-emerald-600" />
                  Dry-Run Safe Mode
                </label>
              </div>

              {pendingLiveConfirmation && bridgeConfig.dryRunSafeMode && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-[11px] space-y-2">
                  <p className="font-semibold">
                    Confirm disabling Dry-Run Safe Mode? Real actuator signals will be dispatched to the configured PLC bridge.
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingLiveConfirmation(false)}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded text-[10px] font-semibold cursor-pointer"
                    >
                      Keep Dry-Run
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLiveActuationConfirmed(true);
                        setPendingLiveConfirmation(false);
                        setBridgeConfig((prev) => ({ ...prev, dryRunSafeMode: false }));
                      }}
                      className="px-2.5 py-1 bg-rose-600 text-white rounded text-[10px] font-bold cursor-pointer"
                    >
                      Confirm Live Actuation
                    </button>
                  </div>
                </div>
              )}

              {serverBridgeStatus && (
                <div className="text-[10px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
                  {serverBridgeStatus.safetyNote}
                </div>
              )}

              <div className="flex gap-2">
                <select
                  value={bridgeConfig.protocol}
                  onChange={(e) =>
                    setBridgeConfig((prev) => ({
                      ...prev,
                      protocol: e.target.value as HardwareBridgeConfig['protocol'],
                      endpointUrl:
                        e.target.value === 'WEBSOCKET'
                          ? 'ws://localhost:8080/line-controller'
                          : 'Server-managed PLC_BRIDGE_URL',
                    }))
                  }
                  className="px-2 py-1.5 rounded border border-slate-300 bg-white text-[11px] font-mono"
                >
                  <option value="HTTP_WEBHOOK">Server PLC Bridge</option>
                  <option value="WEBSOCKET">WebSocket</option>
                </select>
                <input
                  type="text"
                  readOnly={bridgeConfig.protocol === 'HTTP_WEBHOOK'}
                  value={
                    bridgeConfig.protocol === 'HTTP_WEBHOOK'
                      ? serverBridgeStatus?.endpointOrigin || 'Server PLC_BRIDGE_URL (not configured)'
                      : bridgeConfig.endpointUrl
                  }
                  onChange={(e) =>
                    setBridgeConfig((prev) => ({ ...prev, endpointUrl: e.target.value }))
                  }
                  className={`flex-1 px-2.5 py-1.5 rounded border border-slate-300 font-mono text-[11px] ${
                    bridgeConfig.protocol === 'HTTP_WEBHOOK' ? 'bg-slate-50 text-slate-600' : 'bg-white'
                  }`}
                />
                <button
                  type="button"
                  onClick={toggleBridgeConnection}
                  className={`px-3 py-1.5 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                    bridgeConfig.connected
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  {bridgeConfig.connected ? (
                    <>
                      <Wifi className="w-3 h-3" /> Linked
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-3 h-3" /> Link
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Side-by-Side / Live Detailed Legal Metrology & QR Audit Panel */}
      <LiveInspectionDetailPanel
        snapshot={liveInspectionSnapshot}
        isAnalyzingLabel={isAnalyzingLabel}
        autoVisionEnabled={autoVisionEnabled}
        onToggleAutoVision={(enabled) => setAutoVisionEnabled(enabled)}
        onTriggerManualAudit={() => captureAndEvaluateFrame(0, undefined, false, undefined, true)}
        onOpenReportModal={onOpenReportModal}
      />

      {/* Auto-Generated Session Inspection Reports (created automatically on every unique frame audit) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Auto-Generated Inspection Reports
              </h3>
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-mono text-[10px] font-bold">
                {autoReports.length} Report{autoReports.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Generated automatically whenever a live camera or conveyor inspection completes, synced into the session Repository.
            </p>
          </div>

          {autoReports.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const headers = [
                    'Report ID',
                    'Timestamp',
                    'Product Name',
                    'Category',
                    'Verdict',
                    'Score',
                    'Quality',
                    'Mode',
                    'Extracted Fields',
                  ];
                  const rows = autoReports.map((r) => [
                    r.id,
                    r.generatedAt,
                    `"${r.productName.replace(/"/g, '""')}"`,
                    `"${r.category.replace(/"/g, '""')}"`,
                    r.verdict,
                    r.complianceScore ?? 'N/A',
                    r.qualityStatus || 'ok',
                    r.sourceMode || 'live',
                    `"${r.extractedFieldsSummary.join(' | ').replace(/"/g, '""')}"`,
                  ]);
                  const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `auto_inspection_reports_${new Date().toISOString().slice(0, 10)}.csv`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export All CSV
              </button>
              <button
                type="button"
                onClick={() => setAutoReports([])}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:text-rose-700 cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {autoReports.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No automatic inspection reports generated yet. Connect a live webcam or run the conveyor stream to generate reports automatically.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {autoReports.map((rpt) => (
              <div
                key={rpt.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {rpt.snapshotDataUrl ? (
                    <img
                      src={rpt.snapshotDataUrl}
                      alt={rpt.productName}
                      className="w-14 h-10 rounded object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-10 rounded border border-slate-200 bg-slate-100 shrink-0" />
                  )}
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-xs text-slate-900">{rpt.productName}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700">
                        {rpt.category}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${
                          rpt.verdict === 'COMPLIANT'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : rpt.verdict === 'SERIOUS_VIOLATION'
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {rpt.verdict}
                      </span>
                      {rpt.qualityStatus && (
                        <span className="text-[10px] font-mono text-slate-500">
                          quality: {rpt.qualityStatus}
                        </span>
                      )}
                      {rpt.sourceMode && (
                        <span className="text-[10px] font-mono text-slate-500">
                          mode: {rpt.sourceMode}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 flex flex-wrap items-center gap-2">
                      <span>{rpt.id}</span>
                      <span>·</span>
                      <span>{new Date(rpt.generatedAt).toLocaleTimeString('en-IN')}</span>
                      {rpt.frameFingerprint && (
                        <>
                          <span>·</span>
                          <span>fp:{rpt.frameFingerprint.slice(0, 8)}</span>
                        </>
                      )}
                      {typeof rpt.complianceScore === 'number' && (
                        <>
                          <span>·</span>
                          <span>Score {rpt.complianceScore}%</span>
                        </>
                      )}
                    </div>
                    {rpt.extractedFieldsSummary.length > 0 && (
                      <div className="text-[10px] text-slate-600 truncate max-w-2xl font-mono">
                        {rpt.extractedFieldsSummary.join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenReportModal(rpt.record)}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    View Report
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const dataStr =
                        'data:text/json;charset=utf-8,' +
                        encodeURIComponent(JSON.stringify(rpt, null, 2));
                      const a = document.createElement('a');
                      a.setAttribute('href', dataStr);
                      a.setAttribute('download', `${rpt.id}.json`);
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                    }}
                    className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Real-Time Operator Messaging Console & Actuator Dispatch Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Operator Message Console (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                Real-Time Operator Fault Dispatch &amp; Acknowledgment Console
              </h3>
              <p className="text-[11px] text-slate-500">
                Optical fault dispatches, attached frame snapshots, and supervisor overrides
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {operatorMessages.filter((m) => !m.acknowledged).length} Unacknowledged
            </span>
          </div>

          {/* Quick-send fault templates */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500 font-medium">Quick Dispatch:</span>
            {[
              'Clean Camera Dome Glass (OPT-EXPOSURE)',
              'Adjust Overhead LED Ring Light Intensity',
              'Verify CH3 Pneumatic Air Line (6 bar)',
              'Pause Line for Gantry Calibration',
            ].map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => handleSendOperatorMessage(tpl, 'WARNING')}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded border border-slate-200 cursor-pointer"
              >
                {tpl}
              </button>
            ))}
          </div>

          {/* Custom message composer */}
          <div className="flex gap-2">
            <select
              value={customOperatorSeverity}
              onChange={(e) => setCustomOperatorSeverity(e.target.value as OperatorMessage['severity'])}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="INFO">INFO</option>
              <option value="WARNING">WARNING</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>
            <input
              type="text"
              value={customOperatorText}
              onChange={(e) => setCustomOperatorText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSendOperatorMessage();
              }}
              placeholder="Dispatch real-time instruction to line operator or supervisor..."
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
            />
            <button
              type="button"
              onClick={() => handleSendOperatorMessage()}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Dispatch
            </button>
          </div>

          {/* Feed */}
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {operatorMessages.map((msg) => (
              <div key={msg.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                <div className="flex items-start gap-3 min-w-0">
                  {msg.snapshotDataUrl && (
                    <img
                      src={msg.snapshotDataUrl}
                      alt="Fault frame snapshot"
                      className="w-16 h-11 rounded object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                      <span
                        className={`font-bold ${
                          msg.severity === 'CRITICAL'
                            ? 'text-rose-700'
                            : msg.severity === 'WARNING'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {msg.severity}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600">{msg.sender}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500">
                        {new Date(msg.timestamp).toLocaleTimeString('en-IN')}
                      </span>
                    </div>
                    <p className="text-slate-800 font-medium">{msg.text}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!msg.acknowledged && (
                    <button
                      type="button"
                      onClick={() => handleAcknowledgeMessage(msg.id)}
                      className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded text-[10px] font-semibold cursor-pointer"
                    >
                      Acknowledge
                    </button>
                  )}
                  {!msg.resolved ? (
                    <button
                      type="button"
                      onClick={() => handleResolveMessage(msg.id)}
                      className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[10px] font-bold cursor-pointer"
                    >
                      Resolve
                    </button>
                  ) : (
                    <span className="text-[10px] font-mono text-emerald-700 flex items-center gap-0.5">
                      <Check className="w-3 h-3" /> Resolved
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* PLC Actuator Command Log (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">
              Hardware Bridge Command Log
            </h3>
            <span className="text-[10px] font-mono text-slate-500">
              {bridgeConfig.dryRunSafeMode ? 'Dry-Run Mode' : 'Live Bridge'}
            </span>
          </div>

          {commandLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              No actuator pulses dispatched yet. Start conveyor or press Manual Test Pulse.
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-[11px] font-mono">
              {commandLogs.map((log) => (
                <div key={log.id} className="py-2 space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">
                      {log.command} ({log.channel})
                    </span>
                    <span
                      className={`text-[10px] font-bold ${
                        log.deliveryMode === 'FAILED'
                          ? 'text-rose-700'
                          : log.deliveryMode === 'DISPATCHED'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {log.deliveryMode}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {new Date(log.timestamp).toLocaleTimeString('en-IN')} · {log.payloadSummary}
                    {log.errorNote ? ` (${log.errorNote})` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live Conveyor Inspection Log & 1-Click Sync to Repository / Alerts */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Real-Time Conveyor Sortation &amp; LM-PCR 2011 Inspection Log
            </h3>
            <p className="text-xs text-slate-500">
              Sync confirmed conveyor violations to the Inspection Repository or escalate directly to Authority Alerts
            </p>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={useServerAiAudit}
              onChange={(e) => setUseServerAiAudit(e.target.checked)}
              className="accent-emerald-600"
            />
            Show Server AI Deep-Verify Action
          </label>
        </div>

        {syncNotice && (
          <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3 text-xs text-amber-900">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              {syncNotice}
            </span>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-[11px] font-semibold text-amber-800 hover:underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Seq / Frame</th>
                <th className="py-2.5 px-4">Product &amp; Batch</th>
                <th className="py-2.5 px-4">Optical Quality</th>
                <th className="py-2.5 px-4">Outcome &amp; Violations</th>
                <th className="py-2.5 px-4">Actuator Action</th>
                <th className="py-2.5 px-4 text-right">Portal Integration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {conveyorEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Click <strong>Start Conveyor Line</strong> or <strong>Manual Test Pulse</strong> to inspect packages in real time.
                  </td>
                </tr>
              ) : (
                conveyorEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        {ev.snapshotDataUrl ? (
                          <img
                            src={ev.snapshotDataUrl}
                            alt={ev.productName}
                            className="w-12 h-8 rounded object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-8 rounded border border-slate-200 bg-slate-100 shrink-0" />
                        )}
                        <div className="font-mono text-[11px]">
                          <div className="font-bold text-slate-900">#{ev.sequenceNumber}</div>
                          <div className="text-slate-400">
                            {new Date(ev.timestamp).toLocaleTimeString('en-IN')}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{ev.productName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {ev.brandName} · {ev.batchNumber}
                      </div>
                      {(ev.decodedBarcodeRaw || ev.barcode) && (
                        <div className="text-[10px] font-mono text-emerald-700 truncate max-w-[260px]">
                          {ev.decodedSymbology ? `${ev.decodedSymbology}: ` : 'Code: '}
                          {ev.decodedBarcodeRaw || ev.barcode}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-4 font-mono text-[11px] tabular-nums">
                      <div>Sharpness: {ev.opticalMetrics.sharpnessScore}%</div>
                      <div className="text-slate-500">
                        Luma: {ev.opticalMetrics.brightnessMean} · Glare: {ev.opticalMetrics.glarePercent}%
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5 font-bold text-[11px]">
                        {ev.outcome === 'PASS' ? (
                          <span className="text-emerald-700 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> PASS ({ev.complianceScore}%)
                          </span>
                        ) : ev.outcome === 'OPTICAL_UNCERTAIN' ? (
                          <span className="text-amber-700 flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" /> OPTICAL_UNCERTAIN (Retries:{' '}
                            {ev.retryAttempts})
                          </span>
                        ) : (
                          <span className="text-rose-700 flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5" /> LM_PCR_VIOLATION (₹
                            {ev.potentialFineInr.toLocaleString('en-IN')})
                          </span>
                        )}
                      </div>
                      {ev.violationsSummary.length > 0 && (
                        <div className="text-[10px] text-rose-700 mt-0.5 max-w-xs truncate">
                          {ev.violationsSummary.join(' · ')}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                      {ev.actuatorActionTaken}
                    </td>

                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenReportModal(ev.recordDraft)}
                          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                          title="Preview Statutory Report"
                        >
                          <FileText className="w-4 h-4" />
                        </button>

                        {useServerAiAudit && (
                          <button
                            type="button"
                            disabled={aiAuditingId === ev.id}
                            onClick={() => handleRunServerAiAudit(ev)}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Sparkles className="w-3 h-3 text-emerald-600" />
                            {aiAuditingId === ev.id ? 'Auditing...' : 'AI Deep Audit'}
                          </button>
                        )}

                        {ev.outcome !== 'OPTICAL_UNCERTAIN' && (
                          <button
                            type="button"
                            disabled={ev.syncedToRepository || syncingIds[ev.id]}
                            onClick={() => handleSyncToRepository(ev, false)}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                              ev.syncedToRepository
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-900 hover:bg-slate-800 text-white'
                            }`}
                          >
                            <Database className="w-3 h-3" />
                            {ev.syncedToRepository ? 'Synced' : 'Save to Repo'}
                          </button>
                        )}

                        {ev.outcome === 'LM_PCR_VIOLATION' && (
                          <button
                            type="button"
                            disabled={ev.escalatedToAlerts || syncingIds[ev.id]}
                            onClick={() => handleSyncToRepository(ev, true)}
                            className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                              ev.escalatedToAlerts
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-rose-600 hover:bg-rose-500 text-white'
                            }`}
                          >
                            <BellRing className="w-3 h-3" />
                            {ev.escalatedToAlerts ? 'Escalated' : 'Escalate Alert'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
