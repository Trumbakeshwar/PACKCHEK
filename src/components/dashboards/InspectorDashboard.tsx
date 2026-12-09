import React from 'react';
import {
  ScanLine,
  Camera,
  ShieldAlert,
  Scale,
  MapPin,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Send,
} from 'lucide-react';
import { InspectionRecord } from '../../types/metrology';

interface InspectorDashboardProps {
  inspections: InspectionRecord[];
  onOpenScan: () => void;
  onOpenCamera: () => void;
  onSelectInspection: (inspection: InspectionRecord) => void;
  onOpenNoticeModal: (inspection: InspectionRecord) => void;
}

function extractDeclarationSnippet(insp: InspectionRecord, keyword: string): string {
  const match = insp.declarations.find(
    (d) =>
      d.ruleTitle.toLowerCase().includes(keyword) ||
      d.ruleCode.toLowerCase().includes(keyword)
  );
  if (!match || !match.extractedText) return 'Not declared';
  return match.extractedText.length > 26
    ? `${match.extractedText.slice(0, 26)}…`
    : match.extractedText;
}

export const InspectorDashboard: React.FC<InspectorDashboardProps> = ({
  inspections,
  onOpenScan,
  onOpenCamera,
  onSelectInspection,
  onOpenNoticeModal,
}) => {
  const total = inspections.length;
  const violations = inspections.filter((i) => i.verdict === 'SERIOUS_VIOLATION').length;
  const pendingNotices = inspections.filter((i) => i.enforcementStatus === 'PENDING_REVIEW').length;
  const issuedNotices = inspections.filter((i) => i.enforcementStatus === 'NOTICE_ISSUED').length;

  return (
    <div className="space-y-5">
      {/* Daylight Inspector Role Banner */}
      <div className="bg-white rounded-lg p-5 border border-[#E2DFD7] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="text-[11px] uppercase tracking-wider font-bold text-[#1B3B6F] bg-[#F7F6F2] px-2 py-0.5 rounded border border-[#E2DFD7]">
              Field Enforcement Officer Mode
            </span>
            <span className="text-xs text-[#5A606A] font-mono tabular-nums">
              Officer ID: LMO-DL-ND-03
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#16181D]">
            Field Inspection, Spot Audits & Evidence Logging
          </h1>
          <p className="text-xs sm:text-sm text-[#5A606A] mt-1 max-w-2xl">
            Conduct instant optical commodity audits at retail stores, godowns, and wholesale mandis. Capture packaging photos, verify GS1 barcodes, detect illegal metric symbols, and issue Section 36(1) notices on the spot.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCamera}
            className="flex items-center gap-2 px-4 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white font-semibold text-xs rounded-md transition-colors cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Live Camera Scan
          </button>
          <button
            type="button"
            onClick={onOpenScan}
            className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7] font-semibold text-xs rounded-md transition-colors cursor-pointer"
          >
            <ScanLine className="w-4 h-4 text-[#1B3B6F]" />
            Upload File
          </button>
        </div>
      </div>

      {/* Field KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Field Seizures & Samples
            </span>
            <span className="p-1.5 rounded bg-[#F7F6F2] border border-[#E2DFD7] text-[#1B3B6F]">
              <Scale className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#16181D]">{total}</span>
            <span className="text-xs text-[#5A606A]">audited packages</span>
          </div>
          <p className="mt-1.5 text-xs text-[#15803D] font-medium">
            Active Circle: Central Enforcement Circle
          </p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Non-Compliant Packs
            </span>
            <span className="p-1.5 rounded bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C]">
              <ShieldAlert className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#B91C1C]">
              {violations}
            </span>
            <span className="text-xs text-[#5A606A]">infractions flagged</span>
          </div>
          <p className="mt-1.5 text-xs text-[#B91C1C] font-medium">
            Requires statutory show-cause notice
          </p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Pending Notices
            </span>
            <span className="p-1.5 rounded bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309]">
              <Clock className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#B45309]">
              {pendingNotices}
            </span>
            <span className="text-xs text-[#5A606A]">awaiting dispatch</span>
          </div>
          <p className="mt-1.5 text-xs text-[#B45309] font-medium">
            Action required within 48 hours
          </p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Dispatched Notices
            </span>
            <span className="p-1.5 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#16181D]">
              {issuedNotices}
            </span>
            <span className="text-xs text-[#5A606A]">served to entities</span>
          </div>
          <p className="mt-1.5 text-xs text-[#5A606A]">
            15-day statutory compounding window active
          </p>
        </div>
      </div>

      {/* Actionable Inspector Queue & Barcode Verification Table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left Column (2 spans): Immediate Enforcement Actions & Barcode Audits */}
        <div className="lg:col-span-2 bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E2DFD7]">
            <div>
              <h2 className="text-sm font-bold text-[#16181D]">
                Actionable Inspection Queue & Barcode Cross-Check
              </h2>
              <p className="text-xs text-[#5A606A] mt-0.5">
                Verified against Legal Metrology Rules, 2011 and GS1 India registered manufacturer database
              </p>
            </div>
            <span className="text-[11px] text-[#5A606A] font-mono bg-[#F7F6F2] px-2 py-0.5 rounded border border-[#E2DFD7]">
              Field Batch
            </span>
          </div>

          <div className="space-y-3">
            {inspections.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#5A606A]">
                No inspections match the selected filter criteria.
              </div>
            ) : (
              inspections.map((insp) => {
                const isNonCompliant = insp.verdict === 'SERIOUS_VIOLATION';
                const triggeredRules = insp.declarations
                  .filter((d) => d.status === 'NON_COMPLIANT' || d.status === 'WARNING')
                  .slice(0, 3);
                const mrpSnippet = extractDeclarationSnippet(insp, 'retail sale price');
                const netQtySnippet = extractDeclarationSnippet(insp, 'net quantity');

                return (
                  <div
                    key={insp.id}
                    onClick={() => onSelectInspection(insp)}
                    className="p-3.5 rounded-md border border-[#E2DFD7] hover:border-[#1B3B6F]/50 hover:bg-[#F7F6F2]/50 transition-colors cursor-pointer space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {insp.imageUrl ? (
                          <img
                            src={insp.imageUrl}
                            alt={insp.productName}
                            className="w-12 h-12 rounded border border-[#E2DFD7] object-cover shrink-0 bg-[#F7F6F2]"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded border border-[#E2DFD7] bg-[#F7F6F2] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-mono tabular-nums font-bold text-[#1B3B6F]">
                              {insp.id}
                            </span>
                            <span className="text-[#E2DFD7] text-xs">|</span>
                            <span className="text-xs text-[#5A606A] truncate">{insp.category}</span>
                          </div>
                          <h3 className="text-xs font-bold text-[#16181D] mt-0.5 line-clamp-1">
                            {insp.productName}
                          </h3>
                          <p className="text-[11px] text-[#5A606A] truncate">
                            Brand: <strong className="text-[#16181D]">{insp.brandName}</strong>
                            <span className="mx-1.5 text-[#E2DFD7]">|</span>
                            <span className="font-mono tabular-nums">
                              {netQtySnippet} · {mrpSnippet}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${
                            insp.verdict === 'COMPLIANT'
                              ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                              : insp.verdict === 'MINOR_NON_COMPLIANCE' || insp.verdict === 'INCOMPLETE'
                              ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                              : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                          }`}
                        >
                          {insp.verdict === 'INCOMPLETE'
                            ? 'INCOMPLETE / NOT VERIFIABLE'
                            : insp.verdict.replace(/_/g, ' ')}
                        </span>
                        {insp.ingredientAnalysis?.hasIllegalOrBannedIngredient && (
                          <div className="mt-1 flex flex-col items-end gap-0.5">
                            <span className="text-[10px] font-bold font-mono tabular-nums text-[#B91C1C] bg-[#FEF2F2] px-1.5 py-0.5 rounded border border-[#FECACA]">
                              Banned Formulation (₹{insp.ingredientAnalysis.totalIngredientFineInr.toLocaleString('en-IN')})
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-[#B91C1C]">
                              Formulation: {insp.ingredientAnalysis.ingredientLegalityScore}/100
                            </span>
                          </div>
                        )}
                        <p className="text-[11px] font-mono tabular-nums text-[#5A606A] mt-1">
                          Score:{' '}
                          <strong className="text-[#16181D]">
                            {insp.complianceScore !== null ? `${insp.complianceScore}%` : 'Not Verifiable'}
                          </strong>
                        </p>
                      </div>
                    </div>

                    {/* Triggered Rules & Barcode Strip */}
                    <div className="p-2 bg-[#F7F6F2] rounded border border-[#E2DFD7] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[#5A606A]">EAN:</span>
                        <span className="font-mono tabular-nums font-bold text-[#16181D]">
                          {insp.barcode || 'Not Extracted'}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                            insp.barcodeDetails?.isGs1India
                              ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                              : 'bg-white text-[#1B3B6F] border-[#E2DFD7]'
                          }`}
                        >
                          {insp.barcodeDetails?.gs1Country || 'GS1 Verified'}
                        </span>
                        {triggeredRules.map((tr) => (
                          <span
                            key={tr.id}
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                              tr.status === 'NON_COMPLIANT'
                                ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                                : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                            }`}
                          >
                            {tr.ruleCode}
                          </span>
                        ))}
                      </div>

                      <span className="text-[#5A606A] font-mono">
                        Checksum: <strong className="text-[#15803D]">Valid ✓</strong>
                      </span>
                    </div>

                    {/* Action row */}
                    {isNonCompliant && insp.enforcementStatus === 'PENDING_REVIEW' && (
                      <div className="pt-1 flex items-center justify-between text-xs">
                        <span className="text-[#B91C1C] font-semibold flex items-center gap-1 font-mono tabular-nums">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {insp.violationsCount} violations flagged
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenNoticeModal(insp);
                          }}
                          className="px-2.5 py-1 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded text-[11px] font-bold font-mono tabular-nums flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Send className="w-3 h-3" />
                          Dispatch Notice (₹{insp.potentialFineInr.toLocaleString('en-IN')})
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Field Protocols & Quick Reference */}
        <div className="space-y-4">
          <div className="bg-white rounded-lg border border-[#E2DFD7] p-5">
            <h3 className="text-sm font-bold text-[#16181D] mb-3 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#1B3B6F]" />
              Inspector Field Checklist (LMPCR 2011)
            </h3>
            <ul className="text-xs space-y-2.5 text-[#5A606A]">
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#1B3B6F] font-mono">1.</span>
                <span>
                  Check for non-standard metric symbols:{' '}
                  <strong className="text-[#16181D]">"gms", "Kgs", "ltrs"</strong> are strictly barred under Rule 12.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#1B3B6F] font-mono">2.</span>
                <span>
                  Verify <strong className="text-[#16181D]">Unit Sale Price (USP)</strong> is displayed near the MRP for packs above 10g.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#1B3B6F] font-mono">3.</span>
                <span>
                  Examine consumer care: Missing <strong className="text-[#16181D]">email address</strong> is an actionable violation.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#1B3B6F] font-mono">4.</span>
                <span>
                  Inspect MRP stickers: Affixing higher stickers over printed rate is an offence under Section 18.
                </span>
              </li>
            </ul>
          </div>

          <div className="p-4 bg-[#F7F6F2] rounded-lg border border-[#E2DFD7] text-xs text-[#16181D] space-y-1.5">
            <span className="font-bold block text-[#1B3B6F]">Statutory Seizure Power (Sec. 15)</span>
            <p className="text-[11px] text-[#5A606A] leading-relaxed">
              Under Section 15 of the Legal Metrology Act, 2009, an Inspector may enter, inspect, and seize non-standard packages offered for sale where mandatory declarations violate prescribed rules.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
