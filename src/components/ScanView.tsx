import React, { useState, useRef, useEffect } from 'react';
import {
  Upload,
  Camera,
  ScanLine,
  AlertCircle,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  FileText,
  Send,
  Eye,
  FileCheck,
  Barcode,
  Globe2,
  Check,
  FlaskConical,
  Tag,
  Edit3,
  Ruler,
  ChevronDown,
  ChevronUp,
  Terminal,
} from 'lucide-react';
import { motion } from 'motion/react';
import { DynamicRulesDataset, InspectionRecord, DeclarationItem } from '../types/metrology';
import { SAMPLE_PACKAGES, SamplePackagePreset } from '../data/samplePackages';
import { INITIAL_RULES_DATASET } from '../data/rulesData';
import { CameraModal } from './CameraModal';
import { IngredientAuditCard } from './IngredientAuditCard';
import { BarcodeQrScannerCard } from './BarcodeQrScannerCard';
import {
  recalculateInspectionFromDeclarations,
  revalidateSingleDeclaration,
} from '../utils/declarationValidator';
import {
  compressImageElementToPayloadCap,
  DEFAULT_VERCEL_DATA_URL_CHAR_CAP,
} from '../utils/imageTelemetry';
import { extractApiErrorMessage, safeParseJson } from '../utils/safeFetchJson';

interface ScanViewProps {
  onScanComplete: (inspection: InspectionRecord) => void;
  onInspectionInlineUpdate?: (inspection: InspectionRecord) => void;
  onOpenNoticeModal: (inspection: InspectionRecord) => void;
  onOpenReportModal: (inspection: InspectionRecord) => void;
  currentInspection: InspectionRecord | null;
  setCurrentInspection: (inspection: InspectionRecord | null) => void;
  userRole: 'inspector' | 'brand' | 'controller';
  initialCameraOpen?: boolean;
  rulesVersion?: string;
  rulesDataset?: DynamicRulesDataset;
}

export const ScanView: React.FC<ScanViewProps> = ({
  onScanComplete,
  onInspectionInlineUpdate,
  onOpenNoticeModal,
  onOpenReportModal,
  currentInspection,
  setCurrentInspection,
  userRole,
  initialCameraOpen = false,
  rulesVersion = 'LMPCR-2011.2026.1',
  rulesDataset = INITIAL_RULES_DATASET,
}) => {
  const [selectedImage, setSelectedImage] = useState<string | null>(
    currentInspection ? currentInspection.imageUrl : null
  );
  const [productHint, setProductHint] = useState('');
  const [categoryHint, setCategoryHint] = useState<InspectionRecord['category'] | ''>('');
  const [isScanning, setIsScanning] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(initialCameraOpen);
  const [scanStep, setScanStep] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanFailure, setScanFailure] = useState<{ reason: string } | null>(null);
  const [lastScanPayload, setLastScanPayload] = useState<{ image: string; nameHint?: string } | null>(
    null
  );
  const [hoveredDeclarationId, setHoveredDeclarationId] = useState<string | null>(null);
  const [selectedDeclarationId, setSelectedDeclarationId] = useState<string | null>(null);
  const [auditPerspective, setAuditPerspective] = useState<'ingredients' | 'declarations' | 'all'>('ingredients');
  const [isDragOver, setIsDragOver] = useState(false);

  // Multi-stage scan sweep choreography (~900ms total)
  const [scanSweepKey, setScanSweepKey] = useState<number>(0);
  const [showSweepBeam, setShowSweepBeam] = useState(false);

  // Inline OCR text editing state
  const [editingDeclId, setEditingDeclId] = useState<string | null>(null);
  const [editingDeclText, setEditingDeclText] = useState<string>('');
  const [showRawOcrPanel, setShowRawOcrPanel] = useState<boolean>(false);

  // Interactive GSTIN verification state
  const [manualGstinInput, setManualGstinInput] = useState<string>(
    currentInspection?.gstAnalysis?.gstin || ''
  );
  const [isVerifyingGst, setIsVerifyingGst] = useState<boolean>(false);
  const [gstVerifyError, setGstVerifyError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const triggerScanChoreography = () => {
    setScanSweepKey((k) => k + 1);
    setShowSweepBeam(true);
    setTimeout(() => setShowSweepBeam(false), 520);
  };

  useEffect(() => {
    if (currentInspection?.imageUrl) {
      setSelectedImage(currentInspection.imageUrl);
    }
    setManualGstinInput(currentInspection?.gstAnalysis?.gstin || '');
    setGstVerifyError(null);
    if (currentInspection) {
      if (currentInspection.ingredientAnalysis?.hasIllegalOrBannedIngredient) {
        setAuditPerspective('ingredients');
      } else {
        setAuditPerspective('declarations');
      }
    }
  }, [currentInspection?.id]);

  // Load a preset sample package
  const handleLoadSample = (sample: SamplePackagePreset) => {
    setSelectedImage(sample.labelImageUrl);
    setProductHint(sample.name);
    setCategoryHint(sample.category);
    setCurrentInspection(sample.mockInspection);
    setEditingDeclId(null);
    setScanFailure(null);
    if (sample.mockInspection.ingredientAnalysis?.hasIllegalOrBannedIngredient) {
      setAuditPerspective('ingredients');
    } else {
      setAuditPerspective('declarations');
    }
    setErrorMsg(null);
    triggerScanChoreography();
  };

  const processImageFile = (file: File) => {
    const isAvifByExt = /\.avif$/i.test(file.name);
    if (!file.type.startsWith('image/') && !isAvifByExt) {
      setErrorMsg('Please select a valid image file (JPEG, PNG, WebP, AVIF).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      let dataUrl = event.target?.result as string;
      if (isAvifByExt && dataUrl?.startsWith('data:application/octet-stream;base64,')) {
        dataUrl = dataUrl.replace('data:application/octet-stream;base64,', 'data:image/avif;base64,');
      }
      setSelectedImage(dataUrl);
      setProductHint('');
      setCategoryHint('');
      setErrorMsg(null);
      runScan(dataUrl, file.name.replace(/\.[^/.]+$/, ''), '');
    };
    reader.readAsDataURL(file);
  };

  // Handle file upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processImageFile(file);
    e.target.value = '';
  };

  // Lightweight client optical probe, AVIF->PNG normalization for Vision compatibility, and barcode pre-decode
  const probeClientImageAndBarcode = (
    dataUrl: string
  ): Promise<{
    opticalMetrics?: {
      brightnessMean: number;
      contrastStdDev: number;
      sharpnessScore: number;
      glarePercent: number;
    };
    scanImageDataUrl: string;
    clientBarcode?: string;
  }> => {
    if (
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      !dataUrl.startsWith('data:image/') ||
      (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || ''))
    ) {
      return Promise.resolve({ scanImageDataUrl: dataUrl });
    }
    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve({ scanImageDataUrl: dataUrl }), 650);
      try {
        const img = new Image();
        img.onload = async () => {
          clearTimeout(timeout);
          try {
            const maxSide = 320;
            const natW = img.naturalWidth || 16;
            const natH = img.naturalHeight || 16;
            const scale = Math.min(1, maxSide / Math.max(natW, natH));
            const w = Math.max(16, Math.round(natW * scale));
            const h = Math.max(16, Math.round(natH * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve({ scanImageDataUrl: dataUrl });
            ctx.drawImage(img, 0, 0, w, h);
            const data = ctx.getImageData(0, 0, w, h).data;
            let sum = 0;
            let sumSq = 0;
            let glare = 0;
            let edges = 0;
            let count = 0;
            const step = 2;
            const stride = w * 4;
            for (let y = 0; y < h - step; y += step) {
              for (let x = 0; x < w - step; x += step) {
                const idx = y * stride + x * 4;
                const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
                const lumR =
                  0.299 * data[idx + step * 4] +
                  0.587 * data[idx + step * 4 + 1] +
                  0.114 * data[idx + step * 4 + 2];
                const lumD =
                  0.299 * data[idx + step * stride] +
                  0.587 * data[idx + step * stride + 1] +
                  0.114 * data[idx + step * stride + 2];
                sum += lum;
                sumSq += lum * lum;
                if (lum > 245) glare++;
                edges += Math.abs(lum - lumR) + Math.abs(lum - lumD);
                count++;
              }
            }
            const opticalMetrics =
              count > 0
                ? {
                    brightnessMean: Math.round(sum / count),
                    contrastStdDev: Math.round(
                      Math.sqrt(Math.max(0, sumSq / count - (sum / count) ** 2))
                    ),
                    sharpnessScore: Math.min(100, Math.round((edges / count / 28) * 100)),
                    glarePercent: Math.round((glare / count) * 1000) / 10,
                  }
                : undefined;

            // Normalize AVIF -> PNG or compress oversized photos (>2.4MB data URL) so Vercel 4.5MB limit is never hit
            let scanImageDataUrl = dataUrl;
            const needsAvifConversion = /^data:image\/avif/i.test(dataUrl);
            const needsPayloadCompression = dataUrl.length > DEFAULT_VERCEL_DATA_URL_CHAR_CAP;
            if ((needsAvifConversion || needsPayloadCompression) && natW > 0 && natH > 0) {
              scanImageDataUrl = compressImageElementToPayloadCap(img, natW, natH, dataUrl, {
                maxSide: needsPayloadCompression ? 1600 : 1920,
                preferPngIfUnderCap: needsAvifConversion && !needsPayloadCompression,
                maxDataUrlChars: DEFAULT_VERCEL_DATA_URL_CHAR_CAP,
              });
            }

            // Decode EAN-13 / QR barcodes client-side from image so Vision 429 still preserves GTIN
            let clientBarcode: string | undefined;
            try {
              const { BrowserMultiFormatReader } = await import('@zxing/browser');
              const reader = new BrowserMultiFormatReader();
              const decoded = await reader.decodeFromImageUrl(scanImageDataUrl);
              const raw = decoded?.getText()?.trim();
              if (raw) clientBarcode = raw;
            } catch {
              // Ignore if no barcode is visible in frame
            }

            resolve({ opticalMetrics, scanImageDataUrl, clientBarcode });
          } catch {
            resolve({ scanImageDataUrl: dataUrl });
          }
        };
        img.onerror = () => {
          clearTimeout(timeout);
          resolve({ scanImageDataUrl: dataUrl });
        };
        img.src = dataUrl;
      } catch {
        clearTimeout(timeout);
        resolve({ scanImageDataUrl: dataUrl });
      }
    });
  };

  // Execute scan against server /api/scan
  const runScan = async (imgData: string, nameHint?: string, overrideCategoryHint?: string) => {
    setIsScanning(true);
    setErrorMsg(null);
    setScanFailure(null);
    setLastScanPayload({ image: imgData, nameHint });
    setEditingDeclId(null);
    setScanStep('Preprocessing label geometry and normalizing luminance contrast...');

    const step1Timer = setTimeout(() => {
      setScanStep(`Vision Engine extracting declarations (${rulesVersion})...`);
    }, 650);
    const step2Timer = setTimeout(() => {
      setScanStep('Auditing against amended LMPCR 2011, Jan Vishwas 2023 & FSSAI schedules...');
    }, 1300);

    try {
      const probe = await probeClientImageAndBarcode(imgData);
      const effectiveCategoryHint =
        overrideCategoryHint !== undefined ? overrideCategoryHint : categoryHint;
      const response = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: probe.scanImageDataUrl,
          productNameHint: (overrideCategoryHint === '' ? undefined : productHint) || nameHint || undefined,
          ...(effectiveCategoryHint ? { categoryHint: effectiveCategoryHint } : {}),
          locationHint: 'Field Enforcement Verification',
          ...(probe.opticalMetrics ? { opticalMetrics: probe.opticalMetrics } : {}),
          ...(probe.clientBarcode ? { clientBarcode: probe.clientBarcode } : {}),
          ...(rulesDataset?.syncStatus === 'MANUAL_AMENDMENT' ? { customRuleset: rulesDataset } : {}),
        }),
      });

      const payload = await safeParseJson<Record<string, any>>(response);

      if (!response.ok || payload?.status === 'ANALYSIS_FAILED') {
        const failureReason = extractApiErrorMessage(response, payload);
        setCurrentInspection(null);
        setScanFailure({ reason: failureReason });
        return;
      }

      if (payload?.inspection) {
        const mergedInspection: InspectionRecord = {
          ...payload.inspection,
          sourceMode: payload.sourceMode ?? payload.inspection.sourceMode,
          qualityStatus: payload.qualityStatus ?? payload.inspection.qualityStatus,
          qualityHints: payload.qualityHints ?? payload.inspection.qualityHints,
          fallbackReason: payload.fallbackReason ?? payload.inspection.fallbackReason,
          visionStatus: payload.visionStatus ?? payload.inspection.visionStatus,
          retryAfterMs: payload.retryAfterMs ?? payload.inspection.retryAfterMs,
          gstAnalysis: payload.gstAnalysis ?? payload.inspection.gstAnalysis,
          rawText: payload.rawText ?? payload.inspection.rawText,
          imageTelemetry: payload.imageTelemetry ?? payload.inspection.imageTelemetry,
          validationResult: payload.validationResult ?? payload.inspection.validationResult,
        };
        setCurrentInspection(mergedInspection);
        onScanComplete(mergedInspection);
        if (mergedInspection.ingredientAnalysis?.hasIllegalOrBannedIngredient) {
          setAuditPerspective('ingredients');
        } else {
          setAuditPerspective('declarations');
        }
        triggerScanChoreography();
      } else {
        setCurrentInspection(null);
        setScanFailure({ reason: 'Server returned an empty inspection payload.' });
      }
    } catch (err: any) {
      console.error('Scan error:', err);
      setCurrentInspection(null);
      setScanFailure({
        reason: err?.message || 'Network failure while contacting /api/scan.',
      });
    } finally {
      clearTimeout(step1Timer);
      clearTimeout(step2Timer);
      setIsScanning(false);
      setScanStep('');
    }
  };

  // Inline OCR text correction with dynamic LMPCR 2011 re-validation
  const handleSaveInlineDeclaration = (dec: DeclarationItem) => {
    if (!currentInspection) return;
    const updatedDec = revalidateSingleDeclaration(dec, editingDeclText);
    const updatedDeclarations = currentInspection.declarations.map((d) =>
      d.id === dec.id ? updatedDec : d
    );
    const updatedRecord = recalculateInspectionFromDeclarations(
      currentInspection,
      updatedDeclarations,
      rulesDataset
    );
    setCurrentInspection(updatedRecord);
    if (onInspectionInlineUpdate) {
      onInspectionInlineUpdate(updatedRecord);
    }
    setEditingDeclId(null);
  };

  const handleVerifyManualGstin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentInspection) return;
    const candidate = manualGstinInput.trim().toUpperCase();
    if (!candidate) {
      setGstVerifyError('Enter a 15-character GSTIN to verify.');
      return;
    }

    setIsVerifyingGst(true);
    setGstVerifyError(null);
    try {
      const resp = await fetch('/api/gst/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gstin: candidate,
          inspectionId: currentInspection.id,
          brandName: currentInspection.brandName,
          fssaiLicense: currentInspection.fssaiLicense,
        }),
      });
      const payload = await safeParseJson<Record<string, any>>(resp);
      if (!resp.ok || !payload?.verification) {
        setGstVerifyError(extractApiErrorMessage(resp, payload, 'Failed to verify GSTIN.'));
        return;
      }

      const updatedRecord: InspectionRecord = {
        ...currentInspection,
        gstAnalysis: payload.verification,
      };
      setManualGstinInput(payload.verification.gstin || candidate);
      setCurrentInspection(updatedRecord);
      if (onInspectionInlineUpdate) {
        onInspectionInlineUpdate(updatedRecord);
      }
    } catch (err: any) {
      setGstVerifyError(err?.message || 'Network error while verifying GSTIN.');
    } finally {
      setIsVerifyingGst(false);
    }
  };

  const activeInspection = currentInspection;

  const renderDeclarationRow = (dec: DeclarationItem, idx: number) => {
    const isHovered = hoveredDeclarationId === dec.id;
    const isSelected = selectedDeclarationId === dec.id;
    const isEditing = editingDeclId === dec.id;

    return (
      <motion.div
        key={`${scanSweepKey}-${dec.id}`}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: 0.2,
          delay: Math.min(idx * 0.055, 0.45),
          ease: [0.22, 1, 0.36, 1],
        }}
        onMouseEnter={() => setHoveredDeclarationId(dec.id)}
        onMouseLeave={() => setHoveredDeclarationId(null)}
        onClick={() => setSelectedDeclarationId(dec.id)}
        className={`p-3.5 rounded-lg border transition-colors cursor-pointer ${
          isSelected || isHovered
            ? 'border-[#1B3B6F] bg-[#F7F6F2] ring-1 ring-[#1B3B6F]'
            : 'border-[#E2DFD7] bg-[#FFFFFF] hover:border-[#C7C3B9]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            {dec.status === 'COMPLIANT' ? (
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
            ) : dec.status === 'WARNING' ? (
              <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
            ) : dec.status === 'NOT_VERIFIABLE' ? (
              <AlertCircle className="w-4 h-4 text-[#5A606A] shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-mono font-bold text-[#1B3B6F] bg-[#EEF2F7] px-1.5 py-0.5 rounded border border-[#D4DFEE]">
                  {dec.ruleCode}
                </span>
                <span className="text-xs font-bold text-[#16181D]">{dec.ruleTitle}</span>
              </div>
              {/* Font-Height & Readability Diagnostic Micro-Strip */}
              <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] font-mono tabular-nums text-[#5A606A]">
                <span className="inline-flex items-center gap-1">
                  <Ruler className="w-3 h-3" />
                  Height: {dec.fontSizeMmEstimated ?? '—'} mm / req{' '}
                  {dec.minFontSizeRequiredMm ?? '—'} mm
                </span>
                <span>Legibility: {dec.legibilityScore}%</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isEditing) {
                  setEditingDeclId(null);
                } else {
                  setEditingDeclId(dec.id);
                  setEditingDeclText(dec.extractedText || '');
                }
              }}
              title="Edit extracted OCR text & re-validate rule live"
              className="px-2 py-0.5 rounded border border-[#E2DFD7] bg-[#F7F6F2] hover:bg-[#EFECE4] text-[10px] font-semibold text-[#16181D] flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              {isEditing ? 'Cancel' : 'Edit OCR'}
            </button>
            <span
              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded uppercase tracking-wider border ${
                dec.status === 'COMPLIANT'
                  ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                  : dec.status === 'WARNING'
                  ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                  : dec.status === 'NOT_VERIFIABLE'
                  ? 'bg-[#F7F6F2] text-[#5A606A] border-[#E2DFD7]'
                  : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
              }`}
            >
              {dec.status === 'COMPLIANT'
                ? 'Compliant'
                : dec.status === 'WARNING'
                ? 'Warning'
                : dec.status === 'NOT_VERIFIABLE'
                ? 'Not Verifiable'
                : 'Violation'}
            </span>
          </div>
        </div>

        {isEditing ? (
          <div
            className="mt-2.5 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              value={editingDeclText}
              onChange={(e) => setEditingDeclText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveInlineDeclaration(dec);
                }
              }}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-[#1B3B6F] bg-white text-[#16181D] focus:outline-none"
            />
            <div className="flex items-center justify-between text-[10px] text-[#5A606A]">
              <span>Correcting OCR text immediately re-evaluates statutory compliance.</span>
              <button
                type="button"
                onClick={() => handleSaveInlineDeclaration(dec)}
                className="px-2.5 py-1 rounded bg-[#1B3B6F] hover:bg-[#152E58] text-white font-semibold cursor-pointer"
              >
                Apply &amp; Re-Verify
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-2 text-xs font-mono bg-[#F7F6F2] p-2 rounded border border-[#E2DFD7] text-[#16181D]">
            {dec.extractedText || '[Not Detected]'}
          </div>
        )}

        {dec.violationReason && (
          <p className="mt-1.5 text-[11px] text-[#B91C1C] font-medium">
            {dec.violationReason}
          </p>
        )}
      </motion.div>
    );
  };

  const renderProvenanceBadge = (insp: InspectionRecord) => {
    const analysedTime = insp.analysedAt
      ? new Date(insp.analysedAt).toLocaleString('en-IN')
      : new Date(insp.inspectionDate).toLocaleString('en-IN');

    if (insp.source === 'SAMPLE_DEMO') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]">
          DEMO DATA – not a real inspection
        </span>
      );
    }
    if (insp.source === 'GEMINI') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#EEF2F7] text-[#1B3B6F] border border-[#D4DFEE]">
          AI analysed ({insp.modelName || 'gemini'}, {analysedTime})
          {typeof insp.confidence === 'number' ? ` · ${insp.confidence}% conf.` : ''}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#F7F6F2] text-[#5A606A] border border-[#E2DFD7]">
        Manual verification ({analysedTime})
      </span>
    );
  };

  const renderPackagingVerdictCard = () => {
    if (!activeInspection) return null;
    const isIncomplete = activeInspection.verdict === 'INCOMPLETE';
    return (
      <div
        className={`rounded-lg border p-5 ${
          activeInspection.verdict === 'COMPLIANT'
            ? 'bg-[#F0FDF4] border-[#BBF7D0]'
            : activeInspection.verdict === 'MINOR_NON_COMPLIANCE' || isIncomplete
            ? 'bg-[#FFFBEB] border-[#FDE68A]'
            : 'bg-[#FEF2F2] border-[#FECACA]'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2DFD7]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                  activeInspection.verdict === 'COMPLIANT'
                    ? 'bg-[#15803D] text-white'
                    : activeInspection.verdict === 'MINOR_NON_COMPLIANCE' || isIncomplete
                    ? 'bg-[#B45309] text-white'
                    : 'bg-[#B91C1C] text-white'
                }`}
              >
                {activeInspection.verdict === 'COMPLIANT'
                  ? 'Rule Compliant'
                  : activeInspection.verdict === 'MINOR_NON_COMPLIANCE'
                  ? 'Minor Irregularity'
                  : isIncomplete
                  ? 'INCOMPLETE / NOT VERIFIABLE'
                  : 'Statutory Violation'}
              </span>
              {renderProvenanceBadge(activeInspection)}
              <span className="text-xs text-[#5A606A] font-mono tabular-nums">
                Ref: {activeInspection.id}
              </span>
            </div>
            <h3 className="text-base font-bold text-[#16181D] mt-1">
              {activeInspection.productName}
            </h3>
            <p className="text-xs text-[#5A606A] font-medium">{activeInspection.brandName}</p>
          </div>

          <div className="text-right">
            {activeInspection.complianceScore !== null ? (
              <>
                <div className="flex items-baseline gap-1 justify-end font-mono tabular-nums">
                  <span className="text-3xl font-extrabold text-[#16181D]">
                    {activeInspection.complianceScore}
                  </span>
                  <span className="text-xs text-[#5A606A]">/100</span>
                </div>
                <span className="text-[11px] font-semibold text-[#5A606A]">
                  LMPCR Compliance Score
                </span>
              </>
            ) : (
              <>
                <div className="font-mono font-bold text-lg text-[#B45309]">NOT VERIFIABLE</div>
                <span className="text-[11px] font-semibold text-[#5A606A]">
                  Missing mandatory declarations
                </span>
              </>
            )}
          </div>
        </div>

        <div className="mt-3 text-xs text-[#16181D] space-y-2">
          <p>{activeInspection.inspectorNotes}</p>
          {isIncomplete &&
            activeInspection.missingRequiredRules &&
            activeInspection.missingRequiredRules.length > 0 && (
              <div className="p-2.5 bg-white rounded border border-[#FDE68A] text-[#92400E] space-y-1">
                <div className="font-bold">Missing or Unextracted Mandatory Declarations:</div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  {activeInspection.missingRequiredRules.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </div>
            )}
          {activeInspection.violationsCount > 0 && (
            <div className="p-2.5 bg-white rounded border border-[#FECACA] text-[#B91C1C] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Notice Actionable:</span> Liable under{' '}
                {activeInspection.applicableSections.join(' & ')} of Legal Metrology Act, 2009.
                Estimated penalty:{' '}
                <span className="font-mono tabular-nums font-bold">
                  ₹ {activeInspection.potentialFineInr.toLocaleString('en-IN')}
                </span>{' '}
                (requires verification against official sources).
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-[#E2DFD7] flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => onOpenReportModal(activeInspection)}
            className="px-3.5 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            View &amp; Export Audit Report
          </button>

          {activeInspection.violationsCount > 0 && userRole !== 'brand' && (
            <button
              onClick={() => onOpenNoticeModal(activeInspection)}
              className="px-3.5 py-2 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Escalate &amp; Issue Notice
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Workbench Strip & Presets */}
      <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#E2DFD7]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <ScanLine className="w-4 h-4 text-[#1B3B6F]" />
              <h2 className="text-base font-bold text-[#16181D]">
                Label &amp; Product Compliance Inspection Workbench
              </h2>
              <span className="text-[10px] font-mono tabular-nums font-bold text-[#1B3B6F] bg-[#EEF2F7] px-2 py-0.5 rounded border border-[#D4DFEE]">
                Ruleset {rulesVersion}
              </span>
            </div>
            <p className="text-xs text-[#5A606A] mt-1">
              Drop packaging artwork, upload a photo, or capture via camera to evaluate LMPCR 2011 declarations, font heights, formulation safety, and GS1 barcode alignment.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept="image/*,.avif"
              className="hidden"
            />
            <button
              onClick={() => setIsCameraOpen(true)}
              disabled={isScanning}
              className="px-3.5 py-2 bg-[#FFFFFF] hover:bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7] rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5 text-[#1B3B6F]" />
              Live Camera Scan
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isScanning}
              className="px-3.5 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Package Image
            </button>
            {selectedImage && (
              <button
                onClick={() => runScan(selectedImage)}
                disabled={isScanning}
                className="px-3.5 py-2 bg-[#F7F6F2] hover:bg-[#EFECE4] text-[#16181D] border border-[#E2DFD7] rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                Re-Scan
              </button>
            )}
          </div>
        </div>

        {/* Drag-and-drop dropzone + 1-Click Retail Presets */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) processImageFile(dropped);
          }}
          className={`rounded-md border border-dashed p-3 transition-colors ${
            isDragOver ? 'border-[#1B3B6F] bg-[#EEF2F7]/50' : 'border-[#E2DFD7] bg-[#FAF9F6]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 text-xs">
            <span className="font-semibold text-[#16181D]">
              Quick-Test Indian Retail Packaging Presets (or drag &amp; drop a label image here):
            </span>
            <span className="text-[11px] font-mono text-[#5A606A]">
              Click any SKU to run sweep verification
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
            {SAMPLE_PACKAGES.map((sample) => (
              <button
                key={sample.id}
                onClick={() => handleLoadSample(sample)}
                className={`p-2 rounded-md border text-left transition-colors cursor-pointer bg-[#FFFFFF] ${
                  selectedImage === sample.labelImageUrl
                    ? 'border-[#1B3B6F] ring-1 ring-[#1B3B6F]'
                    : 'border-[#E2DFD7] hover:border-[#B8B3A7]'
                }`}
              >
                <div className="flex items-center gap-2">
                  {sample.labelImageUrl ? (
                    <img
                      src={sample.labelImageUrl}
                      alt={sample.name}
                      className="w-8 h-8 rounded object-cover border border-[#E2DFD7] shrink-0"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded border border-[#E2DFD7] bg-[#F7F6F2] shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold text-[#16181D] truncate">{sample.name}</p>
                    <p className="text-[10px] text-[#5A606A] truncate">{sample.brand}</p>
                  </div>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[#5A606A] truncate">{sample.category.split('&')[0]}</span>
                  <span
                    className={`font-bold ${
                      sample.hasViolations ? 'text-[#B91C1C]' : 'text-[#15803D]'
                    }`}
                  >
                    {sample.hasViolations ? 'VIOLATION' : 'COMPLIANT'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Integrated GS1 Barcode & QR Registration Scanner & Spec Alignment Utility */}
      <BarcodeQrScannerCard
        activeInspection={activeInspection}
        activeImage={selectedImage}
        onSelectMatchedInspection={(insp) => {
          setSelectedImage(insp.imageUrl);
          setProductHint(insp.productName);
          setCategoryHint(insp.category);
          setCurrentInspection(insp);
          setErrorMsg(null);
          triggerScanChoreography();
        }}
      />

      {/* Structured Analysis Failed Banner with Retry */}
      {scanFailure && (
        <div
          role="alert"
          className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#B91C1C] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block">Analysis failed</span>
              <span className="text-[#991B1B]">{scanFailure.reason}</span>
            </div>
          </div>
          {lastScanPayload && (
            <button
              type="button"
              onClick={() => runScan(lastScanPayload.image, lastScanPayload.nameHint)}
              disabled={isScanning}
              className="px-3 py-1.5 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-md text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Analysis
            </button>
          )}
        </div>
      )}

      {/* Error Message */}
      {errorMsg && (
        <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#B91C1C] flex items-start gap-3">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span className="font-bold">Scan Error:</span> {errorMsg}
          </div>
        </div>
      )}

      {/* Scanning In Progress State */}
      {isScanning && (
        <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-8 text-center space-y-3">
          <div className="relative w-12 h-12 mx-auto flex items-center justify-center">
            <div className="absolute inset-0 rounded-full border-3 border-[#E2DFD7] border-t-[#1B3B6F] animate-spin" />
            <ScanLine className="w-5 h-5 text-[#1B3B6F]" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#16181D]">
              Analyzing Packaging Under Legal Metrology Rules, 2011
            </h3>
            <p className="text-xs text-[#5A606A] font-mono mt-1">{scanStep}</p>
          </div>
        </div>
      )}

      {/* Split-Pane Inspection Workbench: 55% Left Evidence / 45% Right Checklist */}
      {activeInspection && !isScanning && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column (6 spans ~50-55%): Interactive Package Image + Readability Diagnostics */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-4 lg:sticky lg:top-20 space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-[#E2DFD7]">
                <span className="text-xs font-bold text-[#16181D] flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[#1B3B6F]" />
                  Principal Display Panel &amp; Region Overlay
                </span>
                <span className="text-[11px] text-[#5A606A] font-mono tabular-nums">
                  {activeInspection.batchNumber || 'Batch Active'}
                </span>
              </div>

              {/* Image Container with Laser Scan Sweep & Staggered Bounding Boxes */}
              <div className="relative w-full rounded-md overflow-hidden border border-[#E2DFD7] bg-[#16181D] aspect-4/3 max-h-[460px] flex items-center justify-center">
                {activeInspection.imageUrl ? (
                  <img
                    src={activeInspection.imageUrl}
                    alt={activeInspection.productName}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-xs font-mono text-white/60">No package preview captured</span>
                )}

                {showSweepBeam && (
                  <div
                    key={scanSweepKey}
                    className="animate-scan-sweep absolute left-0 right-0 h-0.5 bg-[#1B3B6F] shadow-[0_0_12px_2px_rgba(27,59,111,0.85)] z-30 pointer-events-none"
                  />
                )}

                {activeInspection.declarations.map((dec, idx) => {
                  if (!dec.boundingBox) return null;
                  const isHovered = hoveredDeclarationId === dec.id;
                  const isSelected = selectedDeclarationId === dec.id;
                  const isNonCompliant = dec.status === 'NON_COMPLIANT';
                  const isWarning = dec.status === 'WARNING';

                  const borderColor = isNonCompliant
                    ? 'border-[#B91C1C]'
                    : isWarning
                    ? 'border-[#B45309]'
                    : 'border-[#15803D]';

                  const bgColor = isNonCompliant
                    ? 'bg-[#B91C1C]/15'
                    : isWarning
                    ? 'bg-[#B45309]/15'
                    : 'bg-[#15803D]/15';

                  return (
                    <motion.div
                      key={`${scanSweepKey}-${dec.id}`}
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: isHovered || isSelected ? 1 : 0.85, scale: 1 }}
                      transition={{
                        duration: 0.18,
                        delay: Math.min(idx * 0.055, 0.45),
                      }}
                      style={{
                        top: `${dec.boundingBox.top}%`,
                        left: `${dec.boundingBox.left}%`,
                        width: `${dec.boundingBox.width}%`,
                        height: `${dec.boundingBox.height}%`,
                      }}
                      onMouseEnter={() => setHoveredDeclarationId(dec.id)}
                      onMouseLeave={() => setHoveredDeclarationId(null)}
                      onClick={() => setSelectedDeclarationId(dec.id)}
                      className={`absolute border-2 ${borderColor} ${bgColor} transition-shadow cursor-pointer rounded-xs ${
                        isHovered || isSelected ? 'ring-2 ring-white shadow-md z-20' : ''
                      }`}
                    >
                      <span className="absolute -top-5 left-0 text-[9px] font-mono font-bold bg-[#16181D] text-white px-1.5 py-0.5 rounded-xs whitespace-nowrap">
                        {dec.ruleCode.split('&')[0]}
                      </span>
                    </motion.div>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex items-center justify-between text-[11px] text-[#5A606A]">
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#15803D] inline-block" />
                    Compliant
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#B91C1C] inline-block" />
                    Violation
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#B45309] inline-block" />
                    Borderline / Font
                  </span>
                </div>
                <span className="text-[10px] font-mono">Click or hover region to inspect</span>
              </div>

              {/* Metadata & Readability Summary Strip */}
              <div className="pt-3 border-t border-[#E2DFD7] grid grid-cols-2 gap-2 text-xs">
                <div className="p-2 rounded bg-[#F7F6F2] border border-[#E2DFD7]">
                  <span className="text-[10px] text-[#5A606A] block">Barcode / GTIN</span>
                  <span className="font-mono tabular-nums font-bold text-[#16181D]">
                    {activeInspection.barcode || 'Not visible on scanned face'}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#F7F6F2] border border-[#E2DFD7]">
                  <span className="text-[10px] text-[#5A606A] block">Enforcement Circle</span>
                  <span className="font-medium text-[#16181D] truncate block">
                    {activeInspection.jurisdiction}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#F7F6F2] border border-[#E2DFD7]">
                  <span className="text-[10px] text-[#5A606A] block">Inspection Officer</span>
                  <span className="font-medium text-[#16181D] truncate block">
                    {activeInspection.inspectorName}
                  </span>
                </div>
                <div className="p-2 rounded bg-[#F7F6F2] border border-[#E2DFD7]">
                  <span className="text-[10px] text-[#5A606A] block">Avg Label Legibility</span>
                  <span className="font-mono tabular-nums font-bold text-[#16181D]">
                    {Math.round(
                      activeInspection.declarations.reduce((s, d) => s + d.legibilityScore, 0) /
                        Math.max(activeInspection.declarations.length, 1)
                    )}
                    %
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column (6 spans): Audit Perspectives & Rule-by-Rule Inspector */}
          <div className="lg:col-span-6 space-y-4">
            {/* Provenance Banner for Active Record */}
            <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {renderProvenanceBadge(activeInspection)}
                {activeInspection.sourceMode && (
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7]">
                    mode: {activeInspection.sourceMode}
                  </span>
                )}
                {activeInspection.qualityStatus && (
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                      activeInspection.qualityStatus === 'ok'
                        ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                        : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                    }`}
                  >
                    quality: {activeInspection.qualityStatus}
                  </span>
                )}
                {activeInspection.visionStatus === 'RATE_LIMITED_VISION' && (
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded border bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]">
                    RATE_LIMITED_VISION
                  </span>
                )}
                <span className="text-[11px] font-mono text-[#5A606A]">
                  Ref: {activeInspection.id}
                </span>
              </div>
              <span className="text-[10px] font-mono text-[#5A606A]">
                Ruleset {activeInspection.rulesVersionApplied || rulesVersion}
              </span>
            </div>

            {/* GSTIN Verification & FSSAI Summary Strip */}
            <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-3.5 text-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#16181D]">
                  GSTIN Registration &amp; Regulatory Licensing Verification
                </span>
                {activeInspection.gstAnalysis && (
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                      activeInspection.gstAnalysis.verificationStatus === 'VERIFIED' ||
                      activeInspection.gstAnalysis.verificationStatus === 'ACTIVE_CHECKSUM_ONLY'
                        ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                        : activeInspection.gstAnalysis.verificationStatus ===
                          'NOT_PRINTED_ON_PACK_FACE'
                        ? 'bg-[#F7F6F2] text-[#5A606A] border-[#E2DFD7]'
                        : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                    }`}
                  >
                    {activeInspection.gstAnalysis.gstin ||
                      activeInspection.gstAnalysis.verificationStatus.replace(/_/g, ' ')}
                  </span>
                )}
              </div>

              {activeInspection.gstAnalysis && (
                <p className="text-[11px] text-[#5A606A]">
                  <strong className="text-[#16181D]">GSTIN Check:</strong>{' '}
                  {activeInspection.gstAnalysis.summary}
                  {activeInspection.gstAnalysis.legalName
                    ? ` · Legal Entity: ${activeInspection.gstAnalysis.legalName} (${activeInspection.gstAnalysis.registrationStatus})`
                    : ''}
                </p>
              )}

              {activeInspection.fssaiLicense && (
                <p className="text-[11px] font-mono text-[#15803D]">
                  FSSAI Lic. No.: {activeInspection.fssaiLicense} (
                  {activeInspection.fssaiValid ? '14-digit format valid ✓' : 'Check 14-digit format'})
                </p>
              )}

              <form onSubmit={handleVerifyManualGstin} className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={manualGstinInput}
                  onChange={(e) => setManualGstinInput(e.target.value.toUpperCase())}
                  placeholder="Enter 15-char GSTIN (e.g. 27AAACA5603Q1ZI)"
                  aria-label="15-character GSTIN"
                  maxLength={20}
                  className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs font-mono uppercase rounded border border-[#E2DFD7] bg-[#F7F6F2] text-[#16181D] focus:outline-none focus:border-[#1B3B6F] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={isVerifyingGst}
                  className="px-3 py-1.5 rounded bg-[#1B3B6F] hover:bg-[#152E58] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isVerifyingGst ? 'Verifying…' : 'Verify GSTIN'}
                </button>
              </form>

              {gstVerifyError && (
                <p className="text-[11px] text-[#B91C1C] font-medium">{gstVerifyError}</p>
              )}
            </div>

            {/* Quality Diagnostics & Hints Card (surfaced when quality is degraded or fallback triggered) */}
            {(activeInspection.qualityStatus && activeInspection.qualityStatus !== 'ok') ||
            activeInspection.fallbackReason ||
            (activeInspection.qualityHints && activeInspection.qualityHints.length > 0) ? (
              <div
                className={`rounded-lg border p-3.5 text-xs space-y-2 ${
                  activeInspection.qualityStatus && activeInspection.qualityStatus !== 'ok'
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                    : 'bg-[#F7F6F2] border-[#E2DFD7] text-[#16181D]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Capture Quality &amp; OCR Telemetry
                      {activeInspection.qualityStatus ? ` (${activeInspection.qualityStatus})` : ''}
                    </span>
                  </div>
                  {activeInspection.imageTelemetry && (
                    <span className="text-[10px] font-mono">
                      {activeInspection.imageTelemetry.width && activeInspection.imageTelemetry.height
                        ? `${activeInspection.imageTelemetry.width}×${activeInspection.imageTelemetry.height}px · `
                        : ''}
                      {(activeInspection.imageTelemetry.byteSize / 1024).toFixed(1)} KB
                    </span>
                  )}
                </div>

                {activeInspection.fallbackReason && (
                  <p className="text-[11px] font-mono">
                    <strong>Fallback Reason:</strong> {activeInspection.fallbackReason}
                  </p>
                )}

                {activeInspection.qualityHints && activeInspection.qualityHints.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {activeInspection.qualityHints.map((hint, idx) => (
                      <li key={idx}>{hint}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            {/* Collapsible Raw OCR Transcript & Parsed Fields Drawer */}
            {(activeInspection.rawText !== undefined || activeInspection.sourceMode) && (
              <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7]">
                <button
                  type="button"
                  onClick={() => setShowRawOcrPanel((prev) => !prev)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-[#16181D] hover:bg-[#FAF9F6] cursor-pointer rounded-lg"
                >
                  <span className="flex items-center gap-2">
                    <Terminal className="w-3.5 h-3.5 text-[#1B3B6F]" />
                    Raw OCR Text &amp; Parsed Fields
                    <span className="text-[10px] font-mono text-[#5A606A]">
                      ({activeInspection.declarations.filter((d) => d.isDetected).length}/
                      {activeInspection.declarations.length} parsed)
                    </span>
                  </span>
                  {showRawOcrPanel ? (
                    <ChevronUp className="w-4 h-4 text-[#5A606A]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#5A606A]" />
                  )}
                </button>
                {showRawOcrPanel && (
                  <div className="px-3.5 pb-3.5 pt-1 border-t border-[#E2DFD7] space-y-2.5 text-xs">
                    <div>
                      <span className="text-[10px] font-mono uppercase text-[#5A606A] block mb-1">
                        Extracted Raw OCR Transcript
                      </span>
                      <pre className="p-2.5 rounded bg-[#16181D] text-[#E2DFD7] font-mono text-[11px] whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                        {activeInspection.rawText || '[No raw OCR text captured from image]'}
                      </pre>
                    </div>
                    <div>
                      <span className="text-[10px] font-mono uppercase text-[#5A606A] block mb-1">
                        Parsed Legal Metrology Fields
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px]">
                        {activeInspection.declarations.map((d) => (
                          <div
                            key={`raw-fld-${d.id}`}
                            className="p-2 rounded bg-[#FAF9F6] border border-[#E2DFD7]"
                          >
                            <div className="font-bold text-[#1B3B6F]">{d.ruleCode}</div>
                            <div className="text-[#16181D] break-words">
                              {d.extractedText || '[Unverified / Missing]'}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Audit Perspective Selector Bar */}
            <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="text-xs font-bold text-[#16181D]">Statutory Audit Perspective</div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F6F2] rounded-md border border-[#E2DFD7] text-[11px] font-semibold">
                <button
                  onClick={() => setAuditPerspective('ingredients')}
                  className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer flex items-center gap-1.5 ${
                    auditPerspective === 'ingredients'
                      ? 'bg-[#B91C1C] text-white'
                      : 'text-[#5A606A] hover:text-[#16181D]'
                  }`}
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  1. Ingredients &amp; Fines
                </button>

                <button
                  onClick={() => setAuditPerspective('declarations')}
                  className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer flex items-center gap-1.5 ${
                    auditPerspective === 'declarations'
                      ? 'bg-[#1B3B6F] text-white'
                      : 'text-[#5A606A] hover:text-[#16181D]'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5" />
                  2. Packaging &amp; Rules
                </button>

                <button
                  onClick={() => setAuditPerspective('all')}
                  className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer flex items-center gap-1.5 ${
                    auditPerspective === 'all'
                      ? 'bg-[#15803D] text-white'
                      : 'text-[#5A606A] hover:text-[#16181D]'
                  }`}
                >
                  <FileCheck className="w-3.5 h-3.5" />
                  3. All Criteria
                </button>
              </div>
            </div>

            {/* Perspective 1: Strict Ingredients-Only */}
            {auditPerspective === 'ingredients' && (
              <div className="space-y-4">
                <div className="p-3 bg-[#FFFBEB] rounded-lg border border-[#FDE68A] text-xs text-[#92400E] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold uppercase text-[10px] bg-[#B45309] text-white px-2 py-0.5 rounded mr-2">
                      Formulation Only
                    </span>
                    <span className="text-[11px]">
                      Evaluated solely on banned additives &amp; chemical safety; packaging typography is excluded.
                    </span>
                  </div>
                  <button
                    onClick={() => setAuditPerspective('declarations')}
                    className="text-[11px] font-bold text-[#1B3B6F] underline shrink-0 cursor-pointer"
                  >
                    View Label Rules &rarr;
                  </button>
                </div>

                {activeInspection.ingredientAnalysis && (
                  <IngredientAuditCard
                    analysis={activeInspection.ingredientAnalysis}
                    complianceScore={activeInspection.complianceScore}
                    productName={activeInspection.productName}
                    category={activeInspection.category}
                    rulesDataset={rulesDataset}
                  />
                )}

                <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#5A606A]">
                    <span className="font-bold text-[#16181D] block">Enforcement Action:</span>
                    <span>
                      {activeInspection.ingredientAnalysis?.hasIllegalOrBannedIngredient
                        ? 'Formulation contains banned substances liable to Section 15 seizure.'
                        : 'Formulation 100% legal. No chemical or adulteration penalties applicable.'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onOpenReportModal(activeInspection)}
                      className="px-3.5 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white rounded-md text-xs font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Audit Report
                    </button>

                    {activeInspection.ingredientAnalysis?.hasIllegalOrBannedIngredient &&
                      userRole !== 'brand' && (
                        <button
                          onClick={() => onOpenNoticeModal(activeInspection)}
                          className="px-3.5 py-2 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-md text-xs font-semibold flex items-center gap-2 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Issue Notice
                        </button>
                      )}
                  </div>
                </div>
              </div>
            )}

            {/* Perspective 2: Packaging Declarations */}
            {auditPerspective === 'declarations' && (
              <div className="space-y-4">
                {renderPackagingVerdictCard()}

                {activeInspection.barcodeDetails && (
                  <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-4 space-y-3">
                    <div className="flex items-center justify-between pb-2.5 border-b border-[#E2DFD7]">
                      <div className="flex items-center gap-2">
                        <Barcode className="w-4 h-4 text-[#1B3B6F]" />
                        <span className="text-xs font-bold text-[#16181D]">
                          Extracted Barcode Symbology
                        </span>
                      </div>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7]">
                        {activeInspection.barcodeDetails.format}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="p-2.5 rounded bg-[#F7F6F2] border border-[#E2DFD7]">
                        <span className="text-[#5A606A] block text-[10px] uppercase font-semibold">
                          Code
                        </span>
                        <span className="font-mono tabular-nums font-bold text-[#16181D]">
                          {activeInspection.barcodeDetails.code}
                        </span>
                      </div>
                      <div className="p-2.5 rounded bg-[#F7F6F2] border border-[#E2DFD7]">
                        <span className="text-[#5A606A] block text-[10px] uppercase font-semibold">
                          GS1 Allocation
                        </span>
                        <span className="font-semibold text-[#16181D] flex items-center gap-1 mt-0.5">
                          <Globe2 className="w-3.5 h-3.5 text-[#1B3B6F]" />
                          {activeInspection.barcodeDetails.gs1Country}
                        </span>
                      </div>
                      <div className="p-2.5 rounded bg-[#F7F6F2] border border-[#E2DFD7]">
                        <span className="text-[#5A606A] block text-[10px] uppercase font-semibold">
                          Checksum
                        </span>
                        <span className="font-semibold text-[#15803D] flex items-center gap-1 mt-0.5">
                          <Check className="w-3.5 h-3.5" />
                          Verified
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-4 space-y-3">
                  <div className="flex items-center justify-between pb-2.5 border-b border-[#E2DFD7]">
                    <div>
                      <h3 className="text-sm font-bold text-[#16181D]">
                        Mandatory Declarations Audit (LMPCR 2011)
                      </h3>
                      <p className="text-[11px] text-[#5A606A]">
                        Rule 6 &amp; Rule 12 verification · Edit extracted OCR text inline to re-verify
                      </p>
                    </div>
                    <span className="text-xs text-[#5A606A] font-mono tabular-nums">
                      {activeInspection.declarations.filter((d) => d.status === 'COMPLIANT').length}{' '}
                      of {activeInspection.declarations.length} Passed
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {activeInspection.declarations.map((dec, idx) =>
                      renderDeclarationRow(dec, idx)
                    )}
                  </div>
                </div>

                {activeInspection.aiSuggestions && activeInspection.aiSuggestions.length > 0 && (
                  <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#1B3B6F]">
                        AI Suggestions (Non-Authoritative Extraction Notes)
                      </span>
                      <span className="text-[10px] font-mono text-[#5A606A]">Advisory Only</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-[#5A606A]">
                      {activeInspection.aiSuggestions.map((sug, i) => (
                        <li key={i}>{sug}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Perspective 3: Combined All Criteria */}
            {auditPerspective === 'all' && (
              <div className="space-y-4">
                {activeInspection.ingredientAnalysis?.hasIllegalOrBannedIngredient && (
                  <IngredientAuditCard
                    analysis={activeInspection.ingredientAnalysis}
                    complianceScore={activeInspection.complianceScore}
                    productName={activeInspection.productName}
                    category={activeInspection.category}
                    rulesDataset={rulesDataset}
                  />
                )}

                {renderPackagingVerdictCard()}

                {activeInspection.ingredientAnalysis &&
                  !activeInspection.ingredientAnalysis.hasIllegalOrBannedIngredient && (
                    <IngredientAuditCard
                      analysis={activeInspection.ingredientAnalysis}
                      complianceScore={activeInspection.complianceScore}
                      productName={activeInspection.productName}
                      category={activeInspection.category}
                      rulesDataset={rulesDataset}
                    />
                  )}

                <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-4 space-y-3">
                  <div className="flex items-center justify-between pb-2.5 border-b border-[#E2DFD7]">
                    <div>
                      <h3 className="text-sm font-bold text-[#16181D]">
                        Mandatory Declarations Audit (LMPCR 2011)
                      </h3>
                      <p className="text-[11px] text-[#5A606A]">
                        Rule 6 &amp; Rule 12 verification with font height &amp; inline OCR editing
                      </p>
                    </div>
                    <span className="text-xs text-[#5A606A] font-mono tabular-nums">
                      {activeInspection.declarations.filter((d) => d.status === 'COMPLIANT').length}{' '}
                      of {activeInspection.declarations.length} Passed
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {activeInspection.declarations.map((dec, idx) =>
                      renderDeclarationRow(dec, idx)
                    )}
                  </div>
                </div>

                {activeInspection.aiSuggestions && activeInspection.aiSuggestions.length > 0 && (
                  <div className="bg-[#FFFFFF] rounded-lg border border-[#E2DFD7] p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#1B3B6F]">
                        AI Suggestions (Non-Authoritative Extraction Notes)
                      </span>
                      <span className="text-[10px] font-mono text-[#5A606A]">Advisory Only</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-[#5A606A]">
                      {activeInspection.aiSuggestions.map((sug, i) => (
                        <li key={i}>{sug}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Camera Live Capture Modal */}
      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={(dataUrl) => {
          setSelectedImage(dataUrl);
          setProductHint('');
          setCategoryHint('');
          runScan(dataUrl, 'Camera Pack Capture', '');
        }}
      />
    </div>
  );
};
