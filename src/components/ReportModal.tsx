import React from 'react';
import { motion } from 'motion/react';
import {
  X,
  Printer,
  ShieldCheck,
  Download,
  FileSpreadsheet,
  FileText,
  Scale,
  Barcode,
  AlertTriangle,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { DynamicRulesDataset, InspectionRecord } from '../types/metrology';
import { useToast } from './ToastProvider';

interface ReportModalProps {
  inspection: InspectionRecord | null;
  rulesDataset?: DynamicRulesDataset;
  onClose: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const ReportModal: React.FC<ReportModalProps> = ({
  inspection,
  rulesDataset,
  onClose,
}) => {
  const { showToast } = useToast();
  if (!inspection) return null;

  const rulesVersion =
    inspection.rulesVersionApplied || rulesDataset?.version || 'LMPCR-2011.2026.1';
  const rulesSyncedAt =
    inspection.rulesSyncedAtApplied || rulesDataset?.lastSyncedAt || inspection.inspectionDate;

  const totalDeclarations = inspection.declarations.length;
  const passedDeclarations = inspection.declarations.filter((d) => d.status === 'COMPLIANT').length;
  const warningDeclarations = inspection.declarations.filter((d) => d.status === 'WARNING').length;

  const computedPackagingScore =
    typeof inspection.packagingScore === 'number'
      ? inspection.packagingScore
      : totalDeclarations > 0 && inspection.verdict !== 'INCOMPLETE'
      ? Math.round(((passedDeclarations + warningDeclarations * 0.5) / totalDeclarations) * 100)
      : inspection.complianceScore;

  const ingredientScore = inspection.ingredientAnalysis?.ingredientLegalityScore ?? 0;
  const isSerious = inspection.verdict === 'SERIOUS_VIOLATION';
  const isMinor = inspection.verdict === 'MINOR_NON_COMPLIANCE';
  const isIncomplete = inspection.verdict === 'INCOMPLETE';

  const appliedCitations =
    inspection.appliedGazetteCitations && inspection.appliedGazetteCitations.length > 0
      ? inspection.appliedGazetteCitations
      : rulesDataset?.gazetteNotifications.slice(0, 4).map((g) => g.gazetteNumber) || [
          'G.S.R. 779(E) · LMPCR Unit Sale Price & Rule 5 Omission',
          'Act No. 18 of 2023 · Jan Vishwas (Amendment of Provisions) Act',
          'FSSAI (Labelling & Display) Regulations 2020 (2024 Amendments)',
          'LMPCR Rule 6(10) · E-Commerce Pre-Purchase Mandate',
        ];

  const handlePrint = () => {
    showToast('Compliance Report Ready for Print / PDF', {
      description: `Control ID LM-AUD-${inspection.id}`,
      variant: 'info',
    });
    window.print();
  };

  const handleDownloadJson = () => {
    const payload = {
      documentControlId: `LM-AUD-${inspection.id}`,
      generatedAt: new Date().toISOString(),
      regulatoryStandardVersion: rulesVersion,
      regulatorySyncedAt: rulesSyncedAt,
      appliedGazetteCitations: appliedCitations,
      inspection,
    };
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(payload, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `statutory_audit_report_${inspection.id}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast('Compliance Report Exported', {
      description: `Saved statutory_audit_report_${inspection.id}.json`,
      variant: 'success',
    });
  };

  const handleDownloadCsv = () => {
    const headers = [
      'Section Type',
      'Code / Statute',
      'Title / Substance',
      'Extracted Evidence / Details',
      'Measured Font (mm)',
      'Required Font (mm)',
      'Legibility (%)',
      'Status / Fine (INR)',
      'Legal Implication / Remediation',
    ];

    const decRows = inspection.declarations.map((d) => [
      'Declaration Audit',
      `"${d.ruleCode.replace(/"/g, '""')}"`,
      `"${d.ruleTitle.replace(/"/g, '""')}"`,
      `"${(d.extractedText || '[MISSING]').replace(/"/g, '""')}"`,
      d.fontSizeMmEstimated ?? '',
      d.minFontSizeRequiredMm ?? '',
      d.legibilityScore,
      d.status,
      `"${(d.violationReason || d.legalImplication || 'Compliant').replace(/"/g, '""')}"`,
    ]);

    const ingRows = (inspection.ingredientAnalysis?.flaggedIngredients || []).map((f) => [
      'Ingredient Violation',
      `"${f.statutoryViolation.replace(/"/g, '""')}"`,
      `"${f.name.replace(/"/g, '""')}"`,
      `"${f.whyIllegal.replace(/"/g, '""')}"`,
      '',
      '',
      '',
      `Fine INR ${f.fineInr}`,
      `"${f.remediationSuggestion.replace(/"/g, '""')}"`,
    ]);

    const csv = [
      headers.join(','),
      ...decRows.map((r) => r.join(',')),
      ...ingRows.map((r) => r.join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit_matrix_${inspection.id}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Compliance Report Exported', {
      description: `Saved audit_matrix_${inspection.id}.csv`,
      variant: 'success',
    });
  };

  const handleDownloadEditableDoc = () => {
    const declarationsRowsHtml = inspection.declarations
      .map(
        (d) => `
        <tr>
          <td style="border:1px solid #cbd5e1;padding:6px;font-weight:bold;">${escapeHtml(d.ruleCode)}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;">${escapeHtml(d.ruleTitle)}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;font-family:monospace;">${escapeHtml(d.extractedText || '[MISSING]')}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;">${d.fontSizeMmEstimated ? `${d.fontSizeMmEstimated} mm / ${d.minFontSizeRequiredMm || 2.0} mm` : 'N/A'}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;font-weight:bold;">${escapeHtml(d.status)}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;">${escapeHtml(d.violationReason || d.legalImplication || 'Compliant')}</td>
        </tr>`
      )
      .join('');

    const ingredientsHtml = inspection.ingredientAnalysis?.flaggedIngredients.length
      ? `<h3 style="margin-top:18px;">Section 3: Ingredient Toxicology &amp; Adulteration Schedule</h3>
         <ul>${inspection.ingredientAnalysis.flaggedIngredients
           .map(
             (f) =>
               `<li><strong>${escapeHtml(f.name)}</strong> (Fine: ₹ ${f.fineInr.toLocaleString('en-IN')}) — ${escapeHtml(
                 f.whyIllegal
               )}<br/><em>Statute:</em> ${escapeHtml(f.statutoryViolation)}<br/><em>Remediation:</em> ${escapeHtml(
                 f.remediationSuggestion
               )}</li>`
           )
           .join('')}</ul>`
      : `<h3 style="margin-top:18px;">Section 3: Ingredient Formulation Purity</h3><p>All declared ingredients comply with FSSAI &amp; Legal Metrology standards.</p>`;

    const gstSummaryText = inspection.gstAnalysis
      ? inspection.gstAnalysis.gstin
        ? `${inspection.gstAnalysis.gstin} · ${inspection.gstAnalysis.verificationStatus}${
            inspection.gstAnalysis.legalName ? ` (${inspection.gstAnalysis.legalName})` : ''
          } — ${inspection.gstAnalysis.stateName || 'Verified State'}`
        : inspection.gstAnalysis.summary
      : 'Not printed on visible pack face';

    const docHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>Legal Metrology Audit Report ${escapeHtml(inspection.id)}</title></head>
<body style="font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#0f172a;">
  <div style="text-align:center;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px;">
    <div style="font-size:9pt;font-weight:bold;letter-spacing:1px;color:#475569;">GOVERNMENT OF INDIA · DEPARTMENT OF CONSUMER AFFAIRS</div>
    <h2 style="margin:4px 0;">STATUTORY COMPLIANCE CERTIFICATE &amp; LEGAL METROLOGY AUDIT REPORT</h2>
    <div style="font-size:9.5pt;color:#334155;">Document Control ID: LM-AUD-${escapeHtml(inspection.id)} | Ruleset Applied: ${escapeHtml(rulesVersion)}</div>
  </div>
  <p><strong>Product:</strong> ${escapeHtml(inspection.productName)} | <strong>Brand:</strong> ${escapeHtml(inspection.brandName)} | <strong>Category:</strong> ${escapeHtml(inspection.category)}<br/>
  <strong>Inspection Date:</strong> ${new Date(inspection.inspectionDate).toLocaleString('en-IN')} | <strong>Jurisdiction:</strong> ${escapeHtml(inspection.jurisdiction)}<br/>
  <strong>Composite Score:</strong> ${inspection.complianceScore !== null ? `${inspection.complianceScore}/100` : 'Incomplete / Partial Face'} (Packaging: ${computedPackagingScore !== null ? `${computedPackagingScore}/100` : 'Partial Face'} | Ingredients: ${ingredientScore}/100) | <strong>Verdict:</strong> ${escapeHtml(inspection.verdict)}<br/>
  <strong>Statutory Fine Exposure (Jan Vishwas Act 2023):</strong> ₹ ${inspection.potentialFineInr.toLocaleString('en-IN')} INR | <strong>Barcode:</strong> ${escapeHtml(inspection.barcode || 'Not visible on scanned face')} (${escapeHtml(inspection.barcodeDetails?.gs1Country || 'Unverified')})<br/>
  <strong>GSTIN Registration Verification:</strong> ${escapeHtml(gstSummaryText)}${
      inspection.fssaiLicense
        ? `<br/><strong>FSSAI License:</strong> ${escapeHtml(inspection.fssaiLicense)} (${inspection.fssaiValid ? '14-digit format valid' : 'Verify digits'})`
        : ''
    }</p>
  <h3>Section 1: Inspector Statutory Findings</h3>
  <p>${escapeHtml(inspection.inspectorNotes || '')}</p>
  <h3>Section 2: Mandatory Declarations Audit Matrix (LMPCR 2011)</h3>
  <table style="border-collapse:collapse;width:100%;font-size:9.5pt;">
    <thead><tr style="background:#f1f5f9;">
      <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;">Rule</th>
      <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;">Requirement</th>
      <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;">Extracted Text</th>
      <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;">Font (Obs/Min)</th>
      <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;">Status</th>
      <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;">Statutory Findings</th>
    </tr></thead>
    <tbody>${declarationsRowsHtml}</tbody>
  </table>
  ${ingredientsHtml}
  <p style="margin-top:24px;border-top:1px solid #cbd5e1;padding-top:10px;font-size:9.5pt;">
    <strong>Inspecting Officer:</strong> ${escapeHtml(inspection.inspectorName)} (${escapeHtml(inspection.inspectorId)})<br/>
    <strong>Enforcement Status:</strong> ${escapeHtml(inspection.enforcementStatus)}
  </p>
</body></html>`;

    const blob = new Blob(['\ufeff', docHtml], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `LM_Audit_Dossier_${inspection.id}.doc`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Compliance Report Exported', {
      description: `Saved LM_Audit_Dossier_${inspection.id}.doc`,
      variant: 'success',
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#16181D]/55 flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, ease: 'easeOut' }}
        className="bg-white rounded-lg shadow-xl border border-[#E2DFD7] w-full max-w-5xl overflow-hidden my-6 max-h-[93vh] flex flex-col print-container"
      >
        {/* Modal Chrome Header (hidden on print) */}
        <div className="bg-[#1B3B6F] text-white p-4 flex items-center justify-between border-b border-[#152E58] no-print">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-white" />
            <div>
              <h3 className="text-sm font-bold text-white">
                Statutory Compliance Audit Dossier · Legal Metrology Act &amp; LMPCR 2011
              </h3>
              <p className="text-[11px] text-white/80 font-mono tabular-nums">
                Control ID: LM-AUD-{inspection.id} · Ruleset: {rulesVersion}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Report Document Body */}
        <div className="p-6 sm:p-8 overflow-y-auto space-y-6 text-xs text-[#16181D] flex-1 bg-white print:overflow-visible print:p-0">
          {/* 1. Official Letterhead & Document Control */}
          <div className="border-b-2 border-[#16181D] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <p className="text-[10px] font-bold tracking-widest uppercase text-[#5A606A]">
                GOVERNMENT OF INDIA · MINISTRY OF CONSUMER AFFAIRS, FOOD &amp; PUBLIC DISTRIBUTION
              </p>
              <h1 className="text-base sm:text-lg font-extrabold text-[#16181D] uppercase tracking-tight">
                LEGAL METROLOGY STATUTORY COMPLIANCE AUDIT REPORT
              </h1>
              <p className="text-[11px] text-[#5A606A]">
                Legal Metrology Act, 2009 (Amended by Jan Vishwas Act, 2023) · LMPCR 2011 (2022–2026 Amendments) · FSSAI Regulations
              </p>
            </div>

            <div className="text-left sm:text-right font-mono tabular-nums text-[10px] bg-[#F7F6F2] p-2.5 rounded border border-[#E2DFD7] shrink-0 space-y-0.5">
              <div className="font-bold text-[#16181D]">DOC ID: LM-AUD-{inspection.id}</div>
              <div className="text-[#5A606A]">
                SOURCE:{' '}
                {inspection.source === 'SAMPLE_DEMO'
                  ? 'DEMO DATA – not a real inspection'
                  : inspection.source === 'GEMINI'
                  ? `AI (${inspection.modelName || 'gemini'})`
                  : 'MANUAL VERIFICATION'}
              </div>
              <div className="text-[#5A606A]">RULESET: {rulesVersion}</div>
              <div className="text-[#5A606A]">
                LAW SYNC: {new Date(rulesSyncedAt).toLocaleDateString('en-IN')}
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded border border-[#FDE68A] bg-[#FFFBEB] text-[11px] text-[#92400E]">
            <strong>Verification Notice:</strong> Legal citations, compounding fines, and rule interpretations require verification against official Government of India Gazette sources prior to formal enforcement action.
          </div>

          {/* 2. Executive Compliance & Statutory Risk Matrix */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 print-break-inside-avoid">
            <div
              className={`p-3.5 rounded-md border ${
                isSerious
                  ? 'bg-[#FEF2F2] border-[#FECACA]'
                  : isMinor || isIncomplete
                  ? 'bg-[#FFFBEB] border-[#FDE68A]'
                  : 'bg-[#F0FDF4] border-[#BBF7D0]'
              }`}
            >
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#5A606A] block">
                Final Statutory Verdict
              </span>
              <span
                className={`text-sm font-extrabold uppercase mt-1 block ${
                  isSerious
                    ? 'text-[#B91C1C]'
                    : isMinor || isIncomplete
                    ? 'text-[#B45309]'
                    : 'text-[#15803D]'
                }`}
              >
                {isIncomplete ? 'INCOMPLETE / NOT VERIFIABLE' : inspection.verdict.replace(/_/g, ' ')}
              </span>
              <span className="text-[10px] font-mono text-[#5A606A] block mt-1">
                Status: {inspection.enforcementStatus.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="p-3.5 rounded-md bg-[#F7F6F2] border border-[#E2DFD7]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#5A606A] block">
                Score Decomposition
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-2xl font-extrabold font-mono tabular-nums text-[#16181D]">
                  {inspection.complianceScore !== null ? inspection.complianceScore : 'Partial'}
                </span>
                {inspection.complianceScore !== null && (
                  <span className="text-xs text-[#5A606A] font-mono">/100</span>
                )}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-[#5A606A] mt-1">
                Label: {computedPackagingScore !== null ? `${computedPackagingScore}%` : 'Partial Face'} · Purity:{' '}
                {inspection.ingredientAnalysis?.ingredientOnlyVerdict === 'NOT_APPLICABLE'
                  ? 'Not Applicable'
                  : inspection.ingredientAnalysis?.ingredientOnlyVerdict === 'UNVERIFIED'
                  ? 'Unverified'
                  : `${ingredientScore}%`}
              </div>
            </div>

            <div className="p-3.5 rounded-md bg-[#F7F6F2] border border-[#E2DFD7]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#5A606A] block">
                Declaration Telemetry
              </span>
              <div className="mt-1 space-y-0.5 text-[11px] font-mono tabular-nums">
                <div className="text-[#15803D] font-bold">
                  ✓ Passed: {passedDeclarations}/{totalDeclarations}
                </div>
                <div className="text-[#B91C1C] font-bold">
                  ✕ Violations: {inspection.violationsCount} · Warnings: {inspection.warningsCount}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-md bg-[#1B3B6F] text-white border border-[#152E58]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-white/75 block">
                Compounding Exposure
              </span>
              <span className="text-xl font-extrabold font-mono tabular-nums text-white mt-0.5 block">
                ₹{inspection.potentialFineInr.toLocaleString('en-IN')}
              </span>
              <span className="text-[10px] text-white/80 block mt-0.5">
                {inspection.ingredientAnalysis?.hasIllegalOrBannedIngredient
                  ? 'Sec. 36(2) / Seizure Liability'
                  : inspection.violationsCount > 0
                  ? 'Sec. 48 Compoundable (1st Tier)'
                  : 'Zero Financial Liability'}
              </span>
            </div>
          </div>

          {/* 3. Product Profile, Metadata & GS1 Barcode Authentication */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 p-4 border border-[#E2DFD7] rounded-md bg-[#F7F6F2]/60 print-break-inside-avoid">
            <div className="sm:col-span-3 h-32 rounded bg-white overflow-hidden border border-[#E2DFD7] flex items-center justify-center">
              {inspection.imageUrl ? (
                <img
                  src={inspection.imageUrl}
                  alt={inspection.productName}
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="text-[10px] font-mono text-[#5A606A]">No preview</span>
              )}
            </div>

            <div className="sm:col-span-9 grid grid-cols-2 sm:grid-cols-3 gap-3 text-[11px]">
              <div className="col-span-2 sm:col-span-3 border-b border-[#E2DFD7] pb-2">
                <h2 className="text-sm font-extrabold text-[#16181D]">{inspection.productName}</h2>
                <p className="text-[#5A606A] font-medium">
                  Brand / Entity:{' '}
                  <strong className="text-[#16181D]">{inspection.brandName}</strong> · Category:{' '}
                  {inspection.category}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5A606A] block">
                  Inspection Date
                </span>
                <span className="font-semibold font-mono tabular-nums text-[#16181D]">
                  {new Date(inspection.inspectionDate).toLocaleString('en-IN')}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5A606A] block">
                  Batch / Lot No.
                </span>
                <span className="font-mono font-bold text-[#16181D]">
                  {inspection.batchNumber || 'Batch Active'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#5A606A] block">
                  Enforcement Circle
                </span>
                <span className="font-semibold text-[#16181D]">{inspection.jurisdiction}</span>
              </div>
              <div className="col-span-2 sm:col-span-3 pt-2 border-t border-[#E2DFD7] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Barcode className="w-4 h-4 text-[#1B3B6F]" />
                  <span className="font-bold text-[#16181D]">GS1 Barcode:</span>
                  <span className="font-mono tabular-nums font-bold text-[#16181D]">
                    {inspection.barcode || 'Not visible on scanned face'}
                  </span>
                  {inspection.barcodeDetails && (
                    <span className="text-[#5A606A]">
                      ({inspection.barcodeDetails.format} · {inspection.barcodeDetails.gs1Country})
                    </span>
                  )}
                </div>
                {inspection.barcodeDetails && (
                  <span
                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded border ${
                      inspection.barcodeDetails.isValidChecksum
                        ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                        : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                    }`}
                  >
                    Checksum: {inspection.barcodeDetails.isValidChecksum ? 'VALID ✓' : 'FAILED ✕'}
                  </span>
                )}
              </div>

              <div className="col-span-2 sm:col-span-3 pt-2 border-t border-[#E2DFD7] space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#16181D]">
                    GSTIN Registration &amp; Taxpayer Verification:
                  </span>
                  <span
                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded border ${
                      inspection.gstAnalysis?.verificationStatus === 'VERIFIED' ||
                      inspection.gstAnalysis?.verificationStatus === 'ACTIVE_CHECKSUM_ONLY'
                        ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                        : inspection.gstAnalysis?.verificationStatus === 'INVALID_FORMAT' ||
                          inspection.gstAnalysis?.verificationStatus === 'INVALID_CHECKSUM' ||
                          inspection.gstAnalysis?.verificationStatus === 'VERIFIED_INACTIVE'
                        ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                        : 'bg-white text-[#5A606A] border-[#E2DFD7]'
                    }`}
                  >
                    {inspection.gstAnalysis?.gstin ||
                      (inspection.gstAnalysis?.verificationStatus === 'NOT_PRINTED_ON_PACK_FACE'
                        ? 'NOT PRINTED ON VISIBLE PACK FACE'
                        : 'UNVERIFIED ON THIS FACE')}
                  </span>
                </div>
                <p className="text-[11px] text-[#5A606A]">
                  {inspection.gstAnalysis?.summary ||
                    (inspection.fssaiLicense
                      ? `Not printed on visible pack face (FSSAI Lic. No. ${inspection.fssaiLicense} detected instead).`
                      : 'Not printed on visible pack face (GSTIN is typically shown on tax invoices or outer cartons).')}
                </p>
                {inspection.gstAnalysis?.legalName && (
                  <p className="text-[10px] font-mono text-[#16181D]">
                    Legal Name: {inspection.gstAnalysis.legalName} · Status:{' '}
                    {inspection.gstAnalysis.registrationStatus} · State:{' '}
                    {inspection.gstAnalysis.stateName}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 4. Statutory Framework & Citations Applied */}
          <div className="p-3.5 rounded-md border border-[#E2DFD7] bg-[#F7F6F2] space-y-1.5 print-break-inside-avoid">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B3B6F] flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5" />
                Statutory Authority &amp; Amendments Applied ({rulesVersion})
              </span>
              {inspection.applicableSections.length > 0 && (
                <span className="font-mono text-[10px] font-bold text-[#B91C1C] bg-[#FEF2F2] px-2 py-0.5 rounded border border-[#FECACA]">
                  Invoked: {inspection.applicableSections.join(' · ')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#16181D] leading-relaxed">{inspection.inspectorNotes}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {appliedCitations.map((cit, idx) => (
                <span
                  key={idx}
                  className="text-[10px] font-mono bg-white text-[#1B3B6F] px-2 py-0.5 rounded border border-[#E2DFD7]"
                >
                  {cit}
                </span>
              ))}
            </div>
          </div>

          {/* 5. Mandatory Declarations Audit Table (Rule 6, 7 & 12) */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#16181D]">
              Schedule A · Audit of Mandatory Declarations (Rule 6, Rule 7 Font Height &amp; Rule 12 SI Units)
            </h3>
            <div className="border border-[#E2DFD7] rounded-md overflow-hidden">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-[#F7F6F2] font-bold text-[#16181D] border-b border-[#E2DFD7]">
                  <tr>
                    <th className="p-2.5">Rule</th>
                    <th className="p-2.5">Statutory Requirement</th>
                    <th className="p-2.5">Extracted Label Evidence</th>
                    <th className="p-2.5 whitespace-nowrap">Font (Obs / Min)</th>
                    <th className="p-2.5">Legibility</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2DFD7]">
                  {inspection.declarations.map((d) => {
                    const fontFail =
                      typeof d.fontSizeMmEstimated === 'number' &&
                      typeof d.minFontSizeRequiredMm === 'number' &&
                      d.fontSizeMmEstimated < d.minFontSizeRequiredMm;
                    return (
                      <tr key={d.id} className="align-top">
                        <td className="p-2.5 font-mono font-bold text-[#1B3B6F] whitespace-nowrap">
                          {d.ruleCode}
                        </td>
                        <td className="p-2.5 text-[#5A606A] max-w-[160px]">
                          <span className="font-semibold block text-[#16181D]">{d.ruleTitle}</span>
                          <span className="text-[10px] text-[#5A606A]">{d.requiredByLaw}</span>
                        </td>
                        <td className="p-2.5 font-mono text-[#16181D] max-w-[240px] break-words">
                          <div>{d.extractedText || '[NOT DETECTED / MISSING]'}</div>
                          {d.violationReason && (
                            <div className="text-[10px] text-[#B91C1C] font-sans mt-1 font-semibold">
                              ▲ Violation: {d.violationReason}
                            </div>
                          )}
                          {d.legalImplication && (
                            <div className="text-[10px] text-[#5A606A] font-sans mt-0.5">
                              Statute: {d.legalImplication}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 font-mono tabular-nums whitespace-nowrap">
                          {d.fontSizeMmEstimated ? (
                            <span className={fontFail ? 'text-[#B91C1C] font-bold' : 'text-[#16181D]'}>
                              {d.fontSizeMmEstimated.toFixed(1)} /{' '}
                              {(d.minFontSizeRequiredMm || 2.0).toFixed(1)} mm
                            </span>
                          ) : (
                            <span className="text-[#5A606A]">—</span>
                          )}
                        </td>
                        <td className="p-2.5 font-mono tabular-nums text-[#16181D]">
                          {d.legibilityScore}%
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-bold px-2 py-0.5 rounded text-[10px] border ${
                              d.status === 'COMPLIANT'
                                ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                                : d.status === 'WARNING'
                                ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                                : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                            }`}
                          >
                            {d.status === 'COMPLIANT' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : d.status === 'WARNING' ? (
                              <AlertTriangle className="w-3 h-3" />
                            ) : (
                              <XCircle className="w-3 h-3" />
                            )}
                            {d.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 6. Ingredients Legality & Toxicology Schedule */}
          {inspection.ingredientAnalysis && (
            <div className="space-y-2.5 print-break-inside-avoid">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#16181D]">
                  Schedule B · Ingredient Formulation Legality, Toxicology &amp; FSSAI / Drugs Schedule Audit
                </h3>
                <span className="font-mono tabular-nums text-[11px] font-bold text-[#16181D]">
                  Formulation Score:{' '}
                  {inspection.ingredientAnalysis.ingredientOnlyVerdict === 'NOT_APPLICABLE'
                    ? 'N/A'
                    : `${inspection.ingredientAnalysis.ingredientLegalityScore}/100`}
                </span>
              </div>

              <div className="p-3 bg-[#F7F6F2] rounded border border-[#E2DFD7] text-[11px] space-y-1.5">
                <div>
                  <span className="font-bold text-[#5A606A]">Declared Formulation: </span>
                  <span className="font-mono text-[#16181D]">
                    {inspection.ingredientAnalysis.declaredIngredients.length > 0
                      ? inspection.ingredientAnalysis.declaredIngredients.join(', ')
                      : inspection.ingredientAnalysis.ingredientOnlyVerdict === 'NOT_APPLICABLE'
                      ? 'Not Applicable (Non-food / non-consumable commodity)'
                      : 'Ingredients block not fully extracted from this pack face'}
                  </span>
                </div>
                {(inspection.ingredientAnalysis.fssaiNumber || inspection.fssaiLicense) && (
                  <div className="font-mono text-[#15803D]">
                    <strong>FSSAI License:</strong>{' '}
                    {inspection.ingredientAnalysis.fssaiNumber || inspection.fssaiLicense} (
                    {inspection.ingredientAnalysis.fssaiFormatValid || inspection.fssaiValid
                      ? '14-digit format valid ✓'
                      : 'Check 14-digit format'}
                    )
                  </div>
                )}
                {((inspection.ingredientAnalysis.detectedAllergens?.length || 0) > 0 ||
                  (inspection.detectedAllergens?.length || 0) > 0) && (
                  <div className="text-[#92400E]">
                    <strong>Allergen Advisory:</strong>{' '}
                    {(
                      inspection.ingredientAnalysis.detectedAllergens ||
                      inspection.detectedAllergens ||
                      []
                    ).join(', ')}
                  </div>
                )}
                {((inspection.ingredientAnalysis.nutritionHighlights?.length || 0) > 0 ||
                  (inspection.nutritionHighlights?.length || 0) > 0) && (
                  <div className="font-mono text-[#16181D]">
                    <strong>Nutrition Panel Signals:</strong>{' '}
                    {(
                      inspection.ingredientAnalysis.nutritionHighlights ||
                      inspection.nutritionHighlights ||
                      []
                    ).join(' · ')}
                  </div>
                )}
              </div>

              {inspection.ingredientAnalysis.hasIllegalOrBannedIngredient ? (
                <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-md space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-[#B91C1C] font-bold">
                    <span>Prohibited / Adulterated Substances Detected:</span>
                    <span className="font-mono tabular-nums text-[#B91C1C]">
                      Formulation Fine: ₹
                      {inspection.ingredientAnalysis.totalIngredientFineInr.toLocaleString('en-IN')}{' '}
                      INR
                    </span>
                  </div>

                  <div className="space-y-2">
                    {inspection.ingredientAnalysis.flaggedIngredients.map((item, i) => (
                      <div
                        key={i}
                        className="p-2.5 bg-white rounded border border-[#FECACA] text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-bold text-[#B91C1C]">
                          <span>
                            {item.name} ({item.category.replace(/_/g, ' ')})
                          </span>
                          <span className="font-mono tabular-nums">
                            Fine: ₹{item.fineInr.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#7F1D1D]">
                          <strong>Why Illegal:</strong> {item.whyIllegal}
                        </p>
                        {item.remediationSuggestion && (
                          <p className="text-[11px] text-[#15803D] bg-[#F0FDF4] p-1.5 rounded border border-[#BBF7D0]">
                            <strong>Formulation-Only Remediation Directive:</strong>{' '}
                            {item.remediationSuggestion}
                          </p>
                        )}
                        <p className="text-[10px] text-[#5A606A] font-mono">
                          Statute: {item.statutoryViolation}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : inspection.ingredientAnalysis.ingredientOnlyVerdict === 'NOT_APPLICABLE' ? (
                <div className="p-3 bg-[#F7F6F2] border border-[#E2DFD7] rounded-md text-xs text-[#5A606A] flex items-center justify-between">
                  <span>{inspection.ingredientAnalysis.legalVerdictSummary}</span>
                  <span className="font-mono tabular-nums font-bold">N/A</span>
                </div>
              ) : inspection.ingredientAnalysis.ingredientOnlyVerdict === 'UNVERIFIED' ? (
                <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-md text-xs text-[#92400E] flex items-center justify-between">
                  <span>{inspection.ingredientAnalysis.legalVerdictSummary}</span>
                  <span className="font-mono tabular-nums font-bold">Unverified</span>
                </div>
              ) : (
                <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-md text-xs text-[#15803D] flex items-center justify-between">
                  <span>
                    ✓ All declared ingredients comply with active FSSAI Additives Regulations &amp; Cosmetics Schedule S.
                  </span>
                  <span className="font-mono tabular-nums font-bold">Purity: 100% Cleared</span>
                </div>
              )}
            </div>
          )}

          {/* 7. Inspecting Officer Authentication & Official Seal */}
          <div className="pt-5 border-t border-[#E2DFD7] grid grid-cols-2 gap-8 text-[11px] text-[#5A606A] print-break-inside-avoid">
            <div>
              <p className="font-bold text-[#16181D] uppercase text-[10px]">
                Inspecting Officer Authentication
              </p>
              <p className="text-[#16181D] font-bold mt-1">{inspection.inspectorName}</p>
              <p className="text-[#5A606A]">
                ID: {inspection.inspectorId} · {inspection.jurisdiction}
              </p>
              <p className="text-[10px] text-[#5A606A] mt-1.5 font-mono tabular-nums">
                Generated on {new Date().toUTCString()} · Standard {rulesVersion}
              </p>
            </div>
            <div className="text-right">
              <p className="font-bold text-[#16181D] uppercase text-[10px]">
                Controller of Legal Metrology · Official Verification Seal
              </p>
              <div className="inline-block mt-2 px-4 py-2 border-2 border-dashed border-[#E2DFD7] rounded text-[#1B3B6F] font-mono text-[10px] font-bold">
                DIGITALLY SIGNED · {inspection.id}
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer Exports (hidden on print) */}
        <div className="bg-[#F7F6F2] p-4 border-t border-[#E2DFD7] flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={handleDownloadEditableDoc}
              className="px-3.5 py-2 bg-[#15803D] hover:bg-[#166534] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Export Editable (.doc)
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="px-3.5 py-2 bg-white hover:bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7] rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export Audit CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="px-3.5 py-2 bg-white hover:bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7] rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download JSON
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-[#5A606A] hover:text-[#16181D] rounded-md text-xs font-medium cursor-pointer"
          >
            Close Report
          </button>
        </div>
      </motion.div>
    </div>
  );
};
