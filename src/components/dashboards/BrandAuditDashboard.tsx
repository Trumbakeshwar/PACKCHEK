import React from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  FileCheck,
  Coins,
  ScanLine,
  Camera,
  FileText,
} from 'lucide-react';
import { InspectionRecord } from '../../types/metrology';

interface BrandAuditDashboardProps {
  inspections: InspectionRecord[];
  onOpenScan: () => void;
  onOpenCamera: () => void;
  onSelectInspection: (inspection: InspectionRecord) => void;
  onOpenReportModal: (inspection: InspectionRecord) => void;
}

export const BrandAuditDashboard: React.FC<BrandAuditDashboardProps> = ({
  inspections,
  onOpenScan,
  onOpenCamera,
  onSelectInspection,
  onOpenReportModal,
}) => {
  const total = inspections.length;
  const passed = inspections.filter((i) => i.verdict === 'COMPLIANT').length;
  const needsRevision = inspections.filter((i) => i.verdict !== 'COMPLIANT').length;
  const approvalRate = total > 0 ? Math.round((passed / total) * 100) : 0;
  const avoidedPenalties = needsRevision * 25000;

  return (
    <div className="space-y-5">
      {/* Daylight Brand Audit Banner */}
      <div className="bg-white rounded-lg p-5 border border-[#E2DFD7] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="text-[11px] uppercase tracking-wider font-bold text-[#1B3B6F] bg-[#F7F6F2] px-2 py-0.5 rounded border border-[#E2DFD7]">
              Brand Compliance & QA Suite
            </span>
            <span className="text-xs text-[#5A606A] font-mono">
              Pre-Market Artwork Certification
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#16181D]">
            Pre-Market Label Audit & Zero-Penalty Packaging Sign-Off
          </h1>
          <p className="text-xs sm:text-sm text-[#5A606A] mt-1 max-w-2xl">
            Simulate Legal Metrology enforcement inspections before printing cylinders and carton batches. Guarantee 100% adherence to Rule 6, Rule 12 metric symbols, and Rule 7 font heights to prevent seizures and ₹25,000–₹50,000 compounding fines.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenCamera}
            className="flex items-center gap-2 px-4 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white font-semibold text-xs rounded-md transition-colors cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Scan Sample Carton
          </button>
          <button
            type="button"
            onClick={onOpenScan}
            className="flex items-center gap-2 px-4 py-2 bg-white hover:bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7] font-semibold text-xs rounded-md transition-colors cursor-pointer"
          >
            <ScanLine className="w-4 h-4 text-[#1B3B6F]" />
            Audit Artwork Proof
          </button>
        </div>
      </div>

      {/* Brand QA Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Artwork Proofs Audited
            </span>
            <span className="p-1.5 rounded bg-[#F7F6F2] border border-[#E2DFD7] text-[#1B3B6F]">
              <FileCheck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#16181D]">{total}</span>
            <span className="text-xs text-[#5A606A]">SKU designs</span>
          </div>
          <p className="mt-1.5 text-xs text-[#5A606A]">Validated against LMPCR 2011</p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Pre-Print Approval Rate
            </span>
            <span className="p-1.5 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#15803D] font-mono tabular-nums">
              {approvalRate}%
            </span>
            <span className="text-xs text-[#5A606A] font-mono tabular-nums">
              ({passed} ready for print)
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#15803D] font-medium">Zero regulatory exposure</p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Artworks Requiring Fixes
            </span>
            <span className="p-1.5 rounded bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309]">
              <AlertTriangle className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#B45309] font-mono tabular-nums">
              {needsRevision}
            </span>
            <span className="text-xs text-[#5A606A]">SKUs flagged</span>
          </div>
          <p className="mt-1.5 text-xs text-[#B45309] font-medium">
            Must revise before production run
          </p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Pre-Empted Penalty Savings
            </span>
            <span className="p-1.5 rounded bg-[#F7F6F2] border border-[#E2DFD7] text-[#1B3B6F]">
              <Coins className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#16181D] font-mono tabular-nums">
              ₹{avoidedPenalties.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-[#5A606A]">INR saved</span>
          </div>
          <p className="mt-1.5 text-xs text-[#5A606A]">
            Protected against field seizures & fines
          </p>
        </div>
      </div>

      {/* Brand Pre-Print Certification Checklist & SKU Registry */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left Column (2 spans): SKU Validation Status List */}
        <div className="lg:col-span-2 bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E2DFD7]">
            <div>
              <h2 className="text-sm font-bold text-[#16181D]">
                Packaging SKU Pre-Print Approval Registry
              </h2>
              <p className="text-xs text-[#5A606A] mt-0.5">
                Review automated declaration audits and obtain Digital Certification of Compliance
              </p>
            </div>
            <span className="text-[11px] text-[#5A606A] font-mono bg-[#F7F6F2] px-2 py-0.5 rounded border border-[#E2DFD7]">
              QA Pipeline
            </span>
          </div>

          <div className="space-y-3">
            {inspections.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#5A606A]">
                No SKUs match the active filter.
              </div>
            ) : (
              inspections.map((insp) => (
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
                          className="w-12 h-12 rounded object-cover border border-[#E2DFD7] shrink-0 bg-[#F7F6F2]"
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
                          Brand: <strong className="text-[#16181D]">{insp.brandName}</strong> · Batch:{' '}
                          <span className="font-mono">{insp.batchNumber || 'Active'}</span>
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${
                          insp.verdict === 'COMPLIANT'
                            ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                            : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                        }`}
                      >
                        {insp.verdict === 'COMPLIANT'
                          ? 'Approved for Print'
                          : insp.verdict === 'INCOMPLETE'
                          ? 'Not Verifiable'
                          : 'Fixes Required'}
                      </span>
                      {insp.ingredientAnalysis?.hasIllegalOrBannedIngredient && (
                        <div className="mt-1 flex flex-col items-end gap-0.5">
                          <span className="text-[10px] font-bold font-mono tabular-nums text-[#B91C1C] bg-[#FEF2F2] px-1.5 py-0.5 rounded border border-[#FECACA]">
                            Formulation Risk (₹{insp.ingredientAnalysis.totalIngredientFineInr.toLocaleString('en-IN')})
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-[#B91C1C]">
                            Ingredient: {insp.ingredientAnalysis.ingredientLegalityScore}/100
                          </span>
                        </div>
                      )}
                      <p className="text-[11px] font-mono tabular-nums text-[#5A606A] mt-1">
                        Readiness:{' '}
                        <strong className="text-[#16181D]">
                          {insp.complianceScore !== null ? `${insp.complianceScore}%` : 'Not Verifiable'}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-2 border-t border-[#E2DFD7]">
                    <span className="text-[#5A606A] font-mono tabular-nums">
                      Barcode EAN: {insp.barcode || 'N/A'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenReportModal(insp);
                      }}
                      className="px-2.5 py-1 bg-[#1B3B6F] hover:bg-[#152E58] text-white rounded text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      Download QA Certificate
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Column: Pre-Print Sign-Off Checklist */}
        <div className="space-y-4">
          <div className="bg-white rounded-lg border border-[#E2DFD7] p-5">
            <h3 className="text-sm font-bold text-[#16181D] mb-3 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#1B3B6F]" />
              Pre-Print Legal Sign-Off Checklist
            </h3>
            <ul className="text-xs space-y-2.5 text-[#5A606A]">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                <div>
                  <strong className="text-[#16181D]">Net Quantity Symbol:</strong> Standard lowercase{' '}
                  <code className="font-mono text-[#15803D]">"g"</code> or{' '}
                  <code className="font-mono text-[#15803D]">"ml"</code>. Never use "gms" or "ml.".
                </div>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                <div>
                  <strong className="text-[#16181D]">Unit Sale Price (USP):</strong> Rounded to 2 decimal places with currency symbol (<code className="font-mono text-[#15803D]">₹ 0.20 / g</code>).
                </div>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                <div>
                  <strong className="text-[#16181D]">Consumer Care Redressal:</strong> Must include designated official, address, phone number, and active email address.
                </div>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                <div>
                  <strong className="text-[#16181D]">Principal Display Panel Font:</strong> Minimum 2mm to 4mm height depending on net weight per Rule 7 Table I.
                </div>
              </li>
            </ul>
          </div>

          <div className="p-4 bg-[#F7F6F2] rounded-lg border border-[#E2DFD7] text-xs text-[#16181D] space-y-1.5">
            <span className="font-bold block text-[#1B3B6F]">Brand Assurance Guarantee</span>
            <p className="text-[11px] text-[#5A606A] leading-relaxed">
              Certifying packaging design through this audit workbench ensures adherence to Legal Metrology (Packaged Commodities) Rules, 2011 and protects brand reputation across retail channels.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
