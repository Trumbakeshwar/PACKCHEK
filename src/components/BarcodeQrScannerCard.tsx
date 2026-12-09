import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Barcode,
  QrCode,
  Camera,
  Upload,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Globe2,
  Database,
  RefreshCw,
  ExternalLink,
  AlertCircle,
  Check,
  ShieldCheck,
  ArrowRight,
  X,
} from 'lucide-react';
import { IScannerControls } from '@zxing/browser';
import { Gs1ValidationResult, InspectionRecord } from '../types/metrology';
import { extractApiErrorMessage, safeParseJson } from '../utils/safeFetchJson';
import {
  createMultiFormatReader,
  createQrSvgDataUrl,
  decodeBarcodeOrQrFromFile,
  decodeBarcodeOrQrFromImageUrl,
} from '../utils/barcodeScanner';

interface BarcodeQrScannerCardProps {
  activeInspection: InspectionRecord | null;
  activeImage: string | null;
  onSelectMatchedInspection: (inspection: InspectionRecord) => void;
}

const QUICK_GS1_SAMPLES = [
  {
    label: 'EAN-13 Aligned (Cookies)',
    code: '8909876543210',
    tag: 'Mod-10 Valid',
  },
  {
    label: 'GS1 Digital Link QR (Chilli)',
    code: 'https://id.gs1.org/01/08904567890123/10/KSR2609/17/270630',
    tag: 'QR AI (01)(10)(17)',
  },
  {
    label: 'Import Origin Mismatch (Charger)',
    code: '6971234567895',
    tag: 'GS1 China vs Label',
  },
  {
    label: 'Overpricing Mismatch (Water 1L)',
    code: '8906001234567',
    tag: 'MRP ₹30 vs ₹20',
  },
];

export const BarcodeQrScannerCard: React.FC<BarcodeQrScannerCardProps> = ({
  activeInspection,
  activeImage,
  onSelectMatchedInspection,
}) => {
  const [codeInput, setCodeInput] = useState<string>(activeInspection?.barcode || '8901234567891');
  const [isVerifying, setIsVerifying] = useState(false);
  const [validation, setValidation] = useState<Gs1ValidationResult | null>(null);
  const [matchedDbInspection, setMatchedDbInspection] = useState<InspectionRecord | null>(null);
  const [decodeNote, setDecodeNote] = useState<string | null>(null);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [scannerErrorIsPerm, setScannerErrorIsPerm] = useState(false);

  // Live Camera Barcode/QR Scanner state
  const [isLiveCamOpen, setIsLiveCamOpen] = useState(false);
  const [isStartingCam, setIsStartingCam] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const codeFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastVerifiedKeyRef = useRef<string>('');

  const stopLiveCam = useCallback(() => {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // ignore stop error
      }
      controlsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsLiveCamOpen(false);
    setIsStartingCam(false);
  }, []);

  useEffect(() => {
    return () => {
      stopLiveCam();
    };
  }, [stopLiveCam]);

  const verifyCodeAgainstDatabase = useCallback(
    async (rawCode: string, inspectionOverride?: InspectionRecord | null) => {
      const cleaned = rawCode.trim();
      if (!cleaned) {
        setScannerError('Enter or scan a valid barcode (EAN-13/UPC-A) or QR code string.');
        return;
      }

      setIsVerifying(true);
      setScannerError(null);
      setScannerErrorIsPerm(false);

      const inspToCompare =
        inspectionOverride !== undefined ? inspectionOverride : activeInspection;

      try {
        const res = await fetch('/api/gs1/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rawCode: cleaned,
            inspectionId: inspToCompare?.id,
            inspection: inspToCompare || undefined,
          }),
        });
        const data = await safeParseJson<Record<string, any>>(res);
        if (!res.ok || !data) {
          throw new Error(extractApiErrorMessage(res, data, `GS1 verification failed (${res.status})`));
        }
        setValidation(data.validation);
        setMatchedDbInspection(data.matchedInspection || null);
      } catch (err: any) {
        setScannerError(err?.message || 'Unable to verify GS1 registration.');
      } finally {
        setIsVerifying(false);
      }
    },
    [activeInspection]
  );

  // Auto-verify whenever the active inspected package changes
  useEffect(() => {
    if (!activeInspection?.barcode) return;
    const key = `${activeInspection.id}:${activeInspection.barcode}:${activeInspection.complianceScore}`;
    if (lastVerifiedKeyRef.current === key) return;
    lastVerifiedKeyRef.current = key;
    setCodeInput(activeInspection.barcode);
    verifyCodeAgainstDatabase(activeInspection.barcode, activeInspection);
  }, [activeInspection, verifyCodeAgainstDatabase]);

  const startLiveBarcodeCam = async () => {
    stopLiveCam();
    setScannerError(null);
    setScannerErrorIsPerm(false);
    setDecodeNote(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScannerErrorIsPerm(true);
      setScannerError(
        'Camera API is unavailable in this context. Upload a barcode/QR image or enter a GTIN/GS1 string directly.'
      );
      return;
    }

    setIsLiveCamOpen(true);
    setIsStartingCam(true);

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (primaryErr: any) {
        if (
          primaryErr?.name === 'OverconstrainedError' ||
          primaryErr?.name === 'ConstraintNotSatisfiedError'
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw primaryErr;
        }
      }

      streamRef.current = stream;
      if (!videoRef.current) {
        stopLiveCam();
        return;
      }

      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => {});

      const reader = createMultiFormatReader();
      setIsStartingCam(false);

      const controls = await reader.decodeFromStream(stream, videoRef.current, (result) => {
        if (result) {
          const decodedText = result.getText();
          setCodeInput(decodedText);
          setDecodeNote(`Decoded ${result.getBarcodeFormat()} from live camera stream`);
          stopLiveCam();
          verifyCodeAgainstDatabase(decodedText);
        }
      });
      controlsRef.current = controls;
    } catch (err: any) {
      stopLiveCam();
      const name = err?.name || '';
      const msg = (err?.message || '').toLowerCase();
      if (
        name === 'NotAllowedError' ||
        name === 'PermissionDeniedError' ||
        name === 'SecurityError' ||
        msg.includes('permission') ||
        msg.includes('denied')
      ) {
        setScannerErrorIsPerm(true);
        setScannerError(
          'Camera permission denied by browser or embedded iframe. Allow camera in browser site settings, open in a standalone tab, or upload a barcode/QR photo.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setScannerError('No camera hardware detected. Upload a barcode/QR image instead.');
      } else {
        setScannerError(err?.message || 'Unable to start barcode/QR camera scanner.');
      }
    }
  };

  const handleUploadCodeImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScannerError(null);
    setDecodeNote('Decoding barcode / QR symbology from image...');
    try {
      const decoded = await decodeBarcodeOrQrFromFile(file);
      if (decoded) {
        setCodeInput(decoded.rawText);
        setDecodeNote(`Decoded ${decoded.formatName}: ${decoded.rawText}`);
        await verifyCodeAgainstDatabase(decoded.rawText);
      } else {
        setDecodeNote(null);
        setScannerError(
          'No crisp 1D Barcode or 2D QR Code detected in the uploaded image. Try cropping closer to the barcode/QR or enter the GTIN digits directly.'
        );
      }
    } catch (err: any) {
      setDecodeNote(null);
      setScannerError(err?.message || 'Failed to decode barcode/QR image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleDecodeFromActiveLabel = async () => {
    if (!activeImage) return;
    setScannerError(null);
    setDecodeNote('Scanning active label image for embedded 1D/2D symbology...');
    try {
      const decoded = await decodeBarcodeOrQrFromImageUrl(activeImage);
      if (decoded) {
        setCodeInput(decoded.rawText);
        setDecodeNote(`Extracted ${decoded.formatName} directly from label pixels`);
        await verifyCodeAgainstDatabase(decoded.rawText);
        return;
      }
    } catch {
      // Fallback to AI-extracted barcode on activeInspection
    }

    if (activeInspection?.barcode) {
      setCodeInput(activeInspection.barcode);
      setDecodeNote(
        `Matched AI-extracted barcode (${activeInspection.barcode}) from active inspection record`
      );
      await verifyCodeAgainstDatabase(activeInspection.barcode);
    } else {
      setDecodeNote(null);
      setScannerError('No readable barcode/QR pixels found in active image.');
    }
  };

  const qrPreviewUrl = validation?.registeredSpec?.gs1DigitalLinkUrl
    ? createQrSvgDataUrl(validation.registeredSpec.gs1DigitalLinkUrl, 96)
    : validation?.extractedGtin
    ? createQrSvgDataUrl(`https://id.gs1.org/01/${validation.extractedGtin.padStart(14, '0')}`, 96)
    : '';

  const showLoadMatchedButton =
    matchedDbInspection &&
    activeInspection &&
    matchedDbInspection.id !== activeInspection.id;

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-lg bg-slate-900 text-emerald-400 shrink-0">
            <QrCode className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex flex-wrap items-center gap-2">
              GS1 Barcode &amp; QR Registration Scanner &amp; Spec Alignment
              {validation && (
                <span
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                    validation.alignmentStatus === 'ALIGNED'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : validation.alignmentStatus === 'SPEC_MISMATCH' ||
                        validation.alignmentStatus === 'INVALID_CHECKSUM'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : validation.alignmentStatus === 'REGISTERED_NO_LABEL'
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {validation.alignmentStatus.replace(/_/g, ' ')}
                </span>
              )}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Scan EAN-13, UPC-A, or GS1 Digital Link QR codes via camera, image upload, or USB scanner to validate GS1 registration and cross-check package declarations against database specifications.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={codeFileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadCodeImage}
            className="hidden"
          />
          <button
            type="button"
            onClick={isLiveCamOpen ? stopLiveCam : startLiveBarcodeCam}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              isLiveCamOpen
                ? 'bg-rose-600 text-white'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            <Camera className="w-3.5 h-3.5 text-emerald-400" />
            {isLiveCamOpen ? 'Stop Code Cam' : 'Live Barcode / QR Cam'}
          </button>

          <button
            type="button"
            onClick={() => codeFileInputRef.current?.click()}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            Decode Code Image
          </button>

          {activeImage && (
            <button
              type="button"
              onClick={handleDecodeFromActiveLabel}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Barcode className="w-3.5 h-3.5" />
              Read Active Label Code
            </button>
          )}
        </div>
      </div>

      {/* Scanner Input Bar + Quick Samples */}
      <div className="space-y-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // When manually verifying a different code from activeInspection, let backend match DB record if GTIN differs
            const shouldUseActive =
              activeInspection &&
              (codeInput.trim() === activeInspection.barcode ||
                codeInput.includes(activeInspection.barcode || '__NONE__'));
            verifyCodeAgainstDatabase(codeInput, shouldUseActive ? activeInspection : null);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Scan or enter EAN-13, UPC-A, (01) GTIN AI, or GS1 Digital Link QR URL..."
              className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:border-emerald-500 focus:outline-none text-slate-900"
            />
          </div>
          <button
            type="submit"
            disabled={isVerifying}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isVerifying ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            Validate GS1 &amp; Match Specs
          </button>
        </form>

        {/* Quick-Test GS1 Barcodes & QR Payloads */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-500 font-semibold mr-1">Quick GS1 Test Codes:</span>
          {QUICK_GS1_SAMPLES.map((sample) => (
            <button
              key={sample.code}
              type="button"
              onClick={() => {
                setCodeInput(sample.code);
                setDecodeNote(`Loaded quick test: ${sample.label}`);
                // Compare against activeInspection only if barcode aligns, else lookup matching DB spec
                const matchesActive =
                  activeInspection &&
                  (sample.code.includes(activeInspection.barcode || '__NONE__') ||
                    activeInspection.barcode === sample.code);
                verifyCodeAgainstDatabase(sample.code, matchesActive ? activeInspection : null);
              }}
              className="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer transition-colors"
            >
              {sample.label}{' '}
              <span className="font-mono text-[10px] text-slate-400">({sample.tag})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Embedded Live Barcode / QR Camera Viewfinder */}
      {isLiveCamOpen && (
        <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs text-white">
            <span className="font-semibold flex items-center gap-2">
              <QrCode className="w-4 h-4 text-emerald-400" />
              Point camera at 1D Barcode or GS1 QR Code
            </span>
            <button
              type="button"
              onClick={stopLiveCam}
              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="relative h-60 flex items-center justify-center bg-black">
            {isStartingCam && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-950/80 text-xs text-slate-300 gap-2">
                <RefreshCw className="w-5 h-5 animate-spin text-emerald-400" />
                <span>Starting ZXing Multi-Format Barcode &amp; QR Reader...</span>
              </div>
            )}
            <video ref={videoRef} playsInline autoPlay muted className="w-full h-full object-cover" />
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-56 h-36 border-2 border-emerald-400/80 rounded-lg shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] flex items-end justify-center pb-2">
                <span className="text-[10px] font-mono text-emerald-200 bg-slate-900/80 px-2 py-0.5 rounded">
                  EAN-13 · UPC-A · CODE-128 · QR
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Decode Note */}
      {decodeNote && (
        <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-mono text-slate-700">
          {decodeNote}
        </div>
      )}

      {/* Scanner / Permission Error */}
      {scannerError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{scannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setScannerError(null)}
              className="text-[11px] font-bold underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
          {scannerErrorIsPerm && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={startLiveBarcodeCam}
                className="px-2.5 py-1 bg-rose-700 text-white rounded text-[11px] font-bold cursor-pointer"
              >
                Retry Camera
              </button>
              {typeof window !== 'undefined' && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 bg-white border border-rose-300 text-rose-900 rounded text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  Open in New Tab
                </a>
              )}
              <button
                type="button"
                onClick={() => codeFileInputRef.current?.click()}
                className="px-2.5 py-1 bg-white border border-slate-300 text-slate-800 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                Upload Barcode/QR Image
              </button>
            </div>
          )}
        </div>
      )}

      {/* GS1 Validation & Spec Alignment Results */}
      {validation && (
        <div className="space-y-4 pt-1">
          {/* Status Summary Strip */}
          <div
            className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
              validation.alignmentStatus === 'ALIGNED'
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                : validation.alignmentStatus === 'SPEC_MISMATCH' ||
                  validation.alignmentStatus === 'INVALID_CHECKSUM'
                ? 'bg-rose-50/70 border-rose-200 text-rose-950'
                : validation.alignmentStatus === 'REGISTERED_NO_LABEL'
                ? 'bg-blue-50/70 border-blue-200 text-blue-950'
                : 'bg-amber-50/70 border-amber-200 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {validation.alignmentStatus === 'ALIGNED' ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : validation.alignmentStatus === 'REGISTERED_NO_LABEL' ? (
                <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-bold">{validation.summary}</p>
                {validation.externalRegistryNote && (
                  <p className="text-[11px] opacity-85 mt-0.5 font-mono">
                    External GS1 API ({validation.externalRegistryStatus || 'UNKNOWN'}):{' '}
                    {validation.externalRegistryNote}
                  </p>
                )}
                {matchedDbInspection && (
                  <p className="text-[11px] opacity-80 mt-0.5 font-mono">
                    Matched Repository Inspection: {matchedDbInspection.id} · {matchedDbInspection.productName}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {showLoadMatchedButton && matchedDbInspection && (
                <button
                  type="button"
                  onClick={() => onSelectMatchedInspection(matchedDbInspection)}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  Load Matched Label
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
              <div className="text-right font-mono">
                <div className="text-lg font-extrabold leading-none">{validation.alignmentScore}%</div>
                <div className="text-[10px] opacity-75">Spec Alignment</div>
              </div>
            </div>
          </div>

          {/* 3-Column GS1 Registration Telemetry + Scannable QR Badge */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
            <div className="md:col-span-3 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                GTIN &amp; Symbology
              </span>
              <div className="font-mono font-bold text-sm text-slate-900 tabular-nums break-all">
                {validation.extractedGtin || 'N/A'}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[10px] font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-700">
                  {validation.symbology}
                </span>
                {validation.checksumValid ? (
                  <span className="text-[10px] font-semibold text-emerald-700 flex items-center gap-0.5">
                    <Check className="w-3 h-3" /> Mod-10 Valid
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-rose-700 flex items-center gap-0.5">
                    <XCircle className="w-3 h-3" /> Check Digit {validation.actualCheckDigit ?? '?'} ≠{' '}
                    {validation.expectedCheckDigit ?? '?'}
                  </span>
                )}
              </div>
            </div>

            <div className="md:col-span-4 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                GS1 Allocation &amp; Licensee
              </span>
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Globe2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>{validation.gs1Country}</span>
              </div>
              <div className="text-[11px] text-slate-700">
                {validation.registeredSpec ? (
                  <>
                    <strong>{validation.registeredSpec.gs1LicenseeName}</strong> · Prefix{' '}
                    <span className="font-mono">{validation.registeredSpec.gs1CompanyPrefix}</span> (
                    <span
                      className={
                        validation.registeredSpec.gs1Status === 'ACTIVE_VERIFIED'
                          ? 'text-emerald-700 font-semibold'
                          : 'text-amber-700 font-semibold'
                      }
                    >
                      {validation.registeredSpec.gs1Status}
                    </span>
                    )
                  </>
                ) : (
                  <span className="text-amber-700 font-medium">No active GS1 licensee record found</span>
                )}
              </div>
            </div>

            <div className="md:col-span-3 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                Repository Matches
              </span>
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  {validation.matchedInspectionIds.length} DB Record
                  {validation.matchedInspectionIds.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-600 truncate">
                {validation.matchedInspectionIds.length > 0
                  ? validation.matchedInspectionIds.join(', ')
                  : 'No prior inspections indexed'}
              </div>
            </div>

            {qrPreviewUrl && (
              <div className="md:col-span-2 p-2 rounded-lg bg-white border border-slate-200 flex flex-col items-center justify-center">
                <img
                  src={qrPreviewUrl}
                  alt="GS1 Digital Link QR"
                  className="w-16 h-16 object-contain"
                />
                <span className="text-[9px] font-mono text-slate-500 mt-0.5">GS1 Digital Link</span>
              </div>
            )}
          </div>

          {/* Parsed QR Application Identifiers (if QR payload scanned) */}
          {validation.parsedQrMetadata && (
            <div className="p-2.5 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono flex flex-wrap items-center gap-3">
              <span className="text-emerald-400 font-bold">QR AI Metadata:</span>
              {validation.parsedQrMetadata.gtin && (
                <span>(01) GTIN: {validation.parsedQrMetadata.gtin}</span>
              )}
              {validation.parsedQrMetadata.batch && (
                <span>(10) Batch: {validation.parsedQrMetadata.batch}</span>
              )}
              {validation.parsedQrMetadata.expDate && (
                <span>(17) Exp: {validation.parsedQrMetadata.expDate}</span>
              )}
              {validation.parsedQrMetadata.mrp && (
                <span>(3922) MRP: ₹{validation.parsedQrMetadata.mrp}</span>
              )}
            </div>
          )}

          {/* Field-by-Field Declaration Alignment Table */}
          {validation.comparisons.length > 0 && (
            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-900">
                  Label Declaration Alignment vs. GS1 Registered Specifications
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {validation.comparisons.filter((c) => c.status === 'MATCHED').length}/
                  {validation.comparisons.length} Fields Aligned
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50/60 border-b border-slate-200 text-[11px] text-slate-500">
                      <th className="py-2 px-3 font-semibold">Statutory Field</th>
                      <th className="py-2 px-3 font-semibold">Declared on Scanned Label</th>
                      <th className="py-2 px-3 font-semibold">GS1 Registered Specification</th>
                      <th className="py-2 px-3 font-semibold text-right">Alignment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validation.comparisons.map((row) => (
                      <tr key={row.field} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-semibold text-slate-800 whitespace-nowrap">
                          {row.field}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">
                          {row.declaredValue}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-900">
                          {row.registeredValue}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <span
                            title={row.note}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                              row.status === 'MATCHED'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {row.status === 'MATCHED' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <XCircle className="w-3 h-3" />
                            )}
                            {row.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {validation.comparisons.some((c) => c.status !== 'MATCHED') && (
                <div className="px-3.5 py-2.5 bg-rose-50/60 border-t border-rose-100 space-y-1 text-[11px] text-rose-900">
                  {validation.comparisons
                    .filter((c) => c.status !== 'MATCHED')
                    .map((c) => (
                      <div key={c.field}>
                        <strong>{c.field}:</strong> {c.note}
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
