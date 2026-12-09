import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  FileText,
  QrCode,
  ScanLine,
  ShieldAlert,
  Sparkles,
  Terminal,
  XCircle,
} from 'lucide-react';
import { LiveCameraInspectionSnapshot } from '../types/conveyor';
import { InspectionRecord } from '../types/metrology';

interface LiveInspectionDetailPanelProps {
  snapshot: LiveCameraInspectionSnapshot | null;
  isAnalyzingLabel: boolean;
  autoVisionEnabled: boolean;
  onToggleAutoVision: (enabled: boolean) => void;
  onTriggerManualAudit: () => void;
  onOpenReportModal: (record: InspectionRecord) => void;
}

const MANDATORY_RULES_CHECKLIST: Array<{
  rulePrefix: string;
  label: string;
  hint: string;
}> = [
  { rulePrefix: 'Rule 6(1)(b)', label: 'Product / Generic Name', hint: 'Common commodity name' },
  { rulePrefix: 'Rule 6(1)(c)', label: 'Net Quantity', hint: 'Standard SI unit (g, kg, ml, L, N)' },
  { rulePrefix: 'Rule 6(1)(e)', label: 'Maximum Retail Price (MRP)', hint: 'MRP ₹ + incl. of all taxes' },
  { rulePrefix: 'Rule 6(1)(da)', label: 'Unit Sale Price (USP)', hint: '₹ per g / ml / unit' },
  { rulePrefix: 'Rule 6(1)(d)', label: 'Mfg / Packing / Expiry Date', hint: 'Month & year / Best Before' },
  { rulePrefix: 'Rule 6(1)(a)', label: 'Manufacturer / Importer', hint: 'Full name & address + PIN' },
  { rulePrefix: 'Rule 6(1)(g)', label: 'Country of Origin', hint: 'Required for imported packs' },
  { rulePrefix: 'Rule 6(1)(f)', label: 'Consumer Care Details', hint: 'Phone / toll-free & email ID' },
];

export const LiveInspectionDetailPanel: React.FC<LiveInspectionDetailPanelProps> = ({
  snapshot,
  isAnalyzingLabel,
  autoVisionEnabled,
  onToggleAutoVision,
  onTriggerManualAudit,
  onOpenReportModal,
}) => {
  const [showRawOcr, setShowRawOcr] = useState(false);
  const record = snapshot?.inspectionRecord || null;
  const qualityStatus = snapshot?.qualityStatus ?? record?.qualityStatus;
  const sourceMode = snapshot?.sourceMode ?? record?.sourceMode;
  const qualityHints = snapshot?.qualityHints ?? record?.qualityHints ?? [];
  const fallbackReason = snapshot?.fallbackReason ?? record?.fallbackReason ?? null;
  const rawText = snapshot?.rawText ?? record?.rawText ?? null;

  const badgeStyle =
    snapshot?.statusBadge === 'PASS'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
      : snapshot?.statusBadge === 'FAIL'
      ? 'bg-rose-100 text-rose-800 border-rose-300'
      : snapshot?.statusBadge === 'ANALYZING_LABEL' || isAnalyzingLabel
      ? 'bg-blue-100 text-blue-800 border-blue-300'
      : snapshot?.statusBadge === 'QR_DETECTED'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : snapshot?.statusBadge === 'NEEDS_MANUAL_REVIEW'
      ? 'bg-amber-100 text-amber-800 border-amber-300'
      : 'bg-slate-100 text-slate-700 border-slate-200';

  const statusText =
    snapshot?.statusBadge === 'PASS'
      ? 'PASS · COMPLIANT'
      : snapshot?.statusBadge === 'FAIL'
      ? 'FAIL · NON-COMPLIANT'
      : snapshot?.statusBadge === 'NEEDS_MANUAL_REVIEW'
      ? 'NEEDS MANUAL REVIEW'
      : snapshot?.statusBadge === 'QR_DETECTED'
      ? 'QR DETECTED'
      : isAnalyzingLabel
      ? 'ANALYZING LABEL...'
      : snapshot?.statusBadge === 'SCANNING'
      ? 'SCANNING...'
      : 'STANDBY';

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <ScanLine className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm font-bold text-slate-900">
              Live Dual-Pipeline Legal Metrology &amp; QR Audit
            </h3>
            <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${badgeStyle}`}>
              {statusText}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            140ms off-thread CLAHE QR scanner + debounced ROI Vision OCR &amp; Label-to-QR cross-verification
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={autoVisionEnabled}
              onChange={(e) => onToggleAutoVision(e.target.checked)}
              className="accent-blue-600"
            />
            Auto Label Vision AI (ROI)
          </label>
          <button
            type="button"
            disabled={isAnalyzingLabel}
            onClick={onTriggerManualAudit}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            {isAnalyzingLabel ? 'Inspecting...' : 'Inspect ROI Now'}
          </button>
          {record && (
            <button
              type="button"
              onClick={() => onOpenReportModal(record)}
              className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Full Report
            </button>
          )}
        </div>
      </div>

      {snapshot?.aiAnalysisError && (
        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Label Vision AI Notice:</strong> {snapshot.aiAnalysisError}
          </div>
        </div>
      )}

      {(qualityStatus || sourceMode || fallbackReason || qualityHints.length > 0) && (
        <div
          className={`p-3 rounded-lg border text-[11px] space-y-1.5 ${
            qualityStatus && qualityStatus !== 'ok'
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 font-semibold">
              {qualityStatus && (
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${
                    qualityStatus === 'ok'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-100 text-amber-900 border-amber-300'
                  }`}
                >
                  quality: {qualityStatus}
                </span>
              )}
              {sourceMode && (
                <span className="px-2 py-0.5 rounded border bg-white text-slate-700 border-slate-200 text-[10px] font-mono font-bold">
                  mode: {sourceMode}
                </span>
              )}
            </div>
            {fallbackReason && (
              <span className="text-[10px] font-mono text-amber-900">
                Fallback: {fallbackReason}
              </span>
            )}
          </div>
          {qualityHints.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
              {qualityHints.map((hint, idx) => (
                <li key={idx}>{hint}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Dataset Ground-Truth Match Badge Card */}
      {snapshot?.datasetMatch && (
        <div
          className={`p-3 rounded-lg border text-xs space-y-1.5 ${
            snapshot.datasetMatch.verdictStatus === 'MATCHES_COMPLIANT_SPEC'
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#14532D]'
              : snapshot.datasetMatch.verdictStatus === 'UNREGISTERED'
              ? 'bg-[#F7F6F2] border-[#E2DFD7] text-[#16181D]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#7F1D1D]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold">
              <Database className="w-4 h-4 shrink-0" />
              <span>Dataset Ground-Truth Match</span>
              <span
                className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${
                  snapshot.datasetMatch.verdictStatus === 'MATCHES_COMPLIANT_SPEC'
                    ? 'bg-white text-[#15803D] border-[#BBF7D0]'
                    : snapshot.datasetMatch.verdictStatus === 'UNREGISTERED'
                    ? 'bg-white text-[#5A606A] border-[#E2DFD7]'
                    : 'bg-white text-[#B91C1C] border-[#FECACA]'
                }`}
              >
                {snapshot.datasetMatch.verdictStatus === 'MATCHES_COMPLIANT_SPEC'
                  ? 'MATCHES COMPLIANT SPEC'
                  : snapshot.datasetMatch.verdictStatus === 'MATCHES_DEFECTIVE_SPEC'
                  ? 'KNOWN NON-COMPLIANT SPEC'
                  : snapshot.datasetMatch.verdictStatus === 'SPEC_VIOLATION_DETECTED'
                  ? 'VIOLATES DATASET SPEC'
                  : 'NOT IN ACTIVE DATASET'}
              </span>
            </div>
            {snapshot.datasetMatch.record && (
              <span className="font-mono tabular-nums text-[11px] font-semibold">
                {snapshot.datasetMatch.record.product_id} · GTIN {snapshot.datasetMatch.record.sku_gtin} · Basis:{' '}
                {snapshot.datasetMatch.matchBasis}
              </span>
            )}
          </div>

          <p className="text-[11px] leading-snug">{snapshot.datasetMatch.summary}</p>

          {snapshot.datasetMatch.record && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[10px] font-mono tabular-nums">
              <div>
                <strong>Expected MRP:</strong> {snapshot.datasetMatch.record.mrp_declared}
              </div>
              <div>
                <strong>Expected Net Qty:</strong> {snapshot.datasetMatch.record.net_quantity}
              </div>
              <div>
                <strong>Ground Truth:</strong> {snapshot.datasetMatch.record.ground_truth_status}
              </div>
            </div>
          )}

          {snapshot.datasetMatch.discrepancies.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-medium pt-0.5">
              {snapshot.datasetMatch.discrepancies.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Split Audit Grid: Left = QR Code Audit & Cross-Verification | Right = 8 LM-PCR Mandatory Declarations */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Pipeline A: QR Audit & Label-to-QR Consistency */}
        <div className="xl:col-span-5 space-y-3">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                <QrCode className="w-3.5 h-3.5 text-emerald-600" />
                Pipeline A · QR / GS1 Audit
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                ROI: {snapshot?.roiState || 'EMPTY'}
              </span>
            </div>

            {snapshot?.qrDetected && snapshot.qrRawText ? (
              <div className="space-y-1.5 text-[11px]">
                <div className="p-2 rounded bg-slate-900 text-emerald-300 font-mono break-all text-[10px]">
                  [{snapshot.qrFormat || 'QR_CODE'} · {snapshot.qrMetadata?.payloadType || 'TEXT'}]{' '}
                  {snapshot.qrRawText}
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] text-slate-600">
                  <div>
                    <strong>GTIN:</strong>{' '}
                    {snapshot.gs1Validation?.extractedGtin || snapshot.qrMetadata?.gtin || '—'}
                  </div>
                  <div>
                    <strong>Batch:</strong>{' '}
                    {snapshot.qrMetadata?.batch ||
                      snapshot.gs1Validation?.parsedQrMetadata?.batch ||
                      '—'}
                  </div>
                  <div>
                    <strong>Readability:</strong> {snapshot.qrQualityNote || 'CLAHE Verified'}
                  </div>
                  <div>
                    <strong>GS1 Status:</strong>{' '}
                    {snapshot.gs1Validation
                      ? snapshot.gs1Validation.registrationFound
                        ? 'REGISTERED'
                        : snapshot.gs1Validation.checksumValid
                        ? 'UNREGISTERED'
                        : 'BAD CHECKSUM'
                      : 'PENDING'}
                  </div>
                </div>
                {snapshot.qrBoundingBox && (
                  <div className="text-[10px] font-mono text-slate-500">
                    BBox: x={Math.round(snapshot.qrBoundingBox.x * 100)}% y=
                    {Math.round(snapshot.qrBoundingBox.y * 100)}% (
                    {Math.round(snapshot.qrBoundingBox.width * 100)}×
                    {Math.round(snapshot.qrBoundingBox.height * 100)}%)
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 italic py-2">
                No QR or barcode decoded in current frame yet.
              </div>
            )}
          </div>

          {/* Label-to-QR Consistency Cross-Verification */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <div className="font-bold text-xs text-slate-900 flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-blue-600" />
              Label-to-QR Consistency Check
            </div>
            {snapshot?.consistencyChecks && snapshot.consistencyChecks.length > 0 ? (
              <div className="space-y-1.5 text-[11px]">
                {snapshot.consistencyChecks.map((chk) => (
                  <div
                    key={chk.field}
                    className={`p-2 rounded border ${
                      chk.status === 'MISMATCH'
                        ? 'bg-rose-50 border-rose-300 text-rose-950'
                        : chk.status === 'MATCHED'
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{chk.field}</span>
                      <span className="font-mono text-[10px] font-bold">{chk.status}</span>
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">{chk.note}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-slate-500">
                Cross-check populates automatically once QR and/or Label OCR data are extracted.
              </div>
            )}
          </div>
        </div>

        {/* Pipeline B: 8 Mandatory LM-PCR 2011 Declarations Breakdown */}
        <div className="xl:col-span-7 space-y-3">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900">
                Pipeline B · Mandatory LM-PCR 2011 Declarations
              </span>
              {record && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] font-bold text-slate-700">
                  <span>{record.productName}</span>
                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-600">
                    {record.category}
                  </span>
                  {typeof record.complianceScore === 'number' && (
                    <span>· Score {record.complianceScore}%</span>
                  )}
                </div>
              )}
            </div>
            {record?.ingredientAnalysis && (
              <div className="text-[10px] font-mono px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>Ingredients:</strong>{' '}
                  {record.ingredientAnalysis.ingredientOnlyVerdict === 'NOT_APPLICABLE'
                    ? `N/A (Non-food category: ${record.category})`
                    : record.ingredientAnalysis.declaredIngredients.length > 0
                    ? record.ingredientAnalysis.declaredIngredients.slice(0, 6).join(', ')
                    : 'Not extracted / unverified'}
                  {record.detectedAllergens && record.detectedAllergens.length > 0
                    ? ` · Allergens: ${record.detectedAllergens.join(', ')}`
                    : ''}
                </span>
                <span className="font-bold">
                  {record.ingredientAnalysis.ingredientOnlyVerdict}
                </span>
              </div>
            )}

            {record?.gstAnalysis && (
              <div className="text-[10px] font-mono px-2.5 py-1.5 rounded bg-white border border-slate-200 text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>GSTIN Verification:</strong>{' '}
                  {record.gstAnalysis.gstin
                    ? `${record.gstAnalysis.gstin} (${record.gstAnalysis.stateName || 'Verified'})`
                    : record.gstAnalysis.summary}
                </span>
                <span className="font-bold">
                  {record.gstAnalysis.verificationStatus.replace(/_/g, ' ')}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              {MANDATORY_RULES_CHECKLIST.map((item) => {
                const matchedDecl = record?.declarations.find((d) =>
                  d.ruleCode.toLowerCase().includes(item.rulePrefix.toLowerCase())
                );
                const status = matchedDecl?.status || 'NOT_EVALUATED';
                return (
                  <div
                    key={item.rulePrefix}
                    className={`p-2 rounded border ${
                      status === 'COMPLIANT'
                        ? 'bg-emerald-50/60 border-emerald-200'
                        : status === 'NON_COMPLIANT'
                        ? 'bg-rose-50 border-rose-300'
                        : status === 'WARNING' || status === 'NOT_VERIFIABLE'
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-slate-900 truncate">{item.label}</span>
                      {status === 'COMPLIANT' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : status === 'NON_COMPLIANT' ? (
                        <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      ) : status === 'WARNING' || status === 'NOT_VERIFIABLE' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      ) : (
                        <span className="text-[9px] font-mono text-slate-400">PENDING</span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-600 mt-0.5 truncate">
                      {matchedDecl?.extractedText || item.hint}
                    </div>
                    {matchedDecl?.violationReason && status === 'NON_COMPLIANT' && (
                      <div className="text-[10px] text-rose-700 font-medium mt-0.5">
                        {matchedDecl.violationReason}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Specific Violations & Defects List */}
            {snapshot && snapshot.violations.length > 0 && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 space-y-1 text-[11px] text-rose-950">
                <div className="font-bold flex items-center gap-1.5 text-rose-800">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Detected Compliance Violations &amp; Defects ({snapshot.violations.length})
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
                  {snapshot.violations.map((v, i) => (
                    <li key={i}>{v}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Collapsible Raw OCR Transcript & Parsed Fields */}
            {snapshot && (
              <div className="rounded-lg border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setShowRawOcr((prev) => !prev)}
                  className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-semibold text-slate-800 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-blue-700" />
                    Raw OCR &amp; Parsed Fields
                    {record && (
                      <span className="font-mono text-[10px] text-slate-500">
                        ({record.declarations.filter((d) => d.isDetected).length}/
                        {record.declarations.length} detected)
                      </span>
                    )}
                  </span>
                  {showRawOcr ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                  )}
                </button>
                {showRawOcr && (
                  <div className="px-3 pb-3 pt-1.5 border-t border-slate-100 space-y-2 text-[11px]">
                    <pre className="p-2 rounded bg-slate-900 text-slate-100 font-mono text-[10px] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                      {rawText || '[No raw OCR transcript captured from current frame]'}
                    </pre>
                    {record && record.declarations.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[10px]">
                        {record.declarations.map((d) => (
                          <div
                            key={`live-raw-${d.id}`}
                            className="p-1.5 rounded bg-slate-50 border border-slate-200"
                          >
                            <div className="font-bold text-blue-800">{d.ruleCode}</div>
                            <div className="text-slate-700 break-words">
                              {d.extractedText || '[Unverified / Missing]'}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
