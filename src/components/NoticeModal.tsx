import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { X, Send, Printer, Scale, AlertTriangle, CheckCircle } from 'lucide-react';
import { InspectionRecord } from '../types/metrology';
import { extractApiErrorMessage, safeParseJson } from '../utils/safeFetchJson';

interface NoticeModalProps {
  inspection: InspectionRecord | null;
  onClose: () => void;
  onNoticeIssued: (updatedInspection: InspectionRecord) => void;
}

export const NoticeModal: React.FC<NoticeModalProps> = ({
  inspection,
  onClose,
  onNoticeIssued,
}) => {
  const [recipientName, setRecipientName] = useState(
    inspection?.noticeDetails?.recipientName ||
      `Managing Director / Proprietor, ${inspection?.brandName || ''}`
  );
  const [recipientAddress, setRecipientAddress] = useState(
    inspection?.noticeDetails?.recipientAddress ||
      'Corporate & Registered Manufacturing Premises, Industrial Area'
  );
  const [recipientEmail, setRecipientEmail] = useState(
    inspection?.noticeDetails?.recipientEmail || ''
  );
  const [compoundingAmount, setCompoundingAmount] = useState<number>(
    inspection?.potentialFineInr || 25000
  );
  const [isSending, setIsSending] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!inspection) return;
    setRecipientName(
      inspection.noticeDetails?.recipientName ||
        `Managing Director / Proprietor, ${inspection.brandName}`
    );
    setRecipientAddress(
      inspection.noticeDetails?.recipientAddress ||
        'Corporate & Registered Manufacturing Premises, Industrial Area'
    );
    setRecipientEmail(inspection.noticeDetails?.recipientEmail || '');
    setCompoundingAmount(inspection.potentialFineInr || 25000);
    setSuccessMessage(null);
    setErrorMessage(null);
  }, [inspection]);

  if (!inspection) return null;

  const noticeNumber =
    inspection.noticeDetails?.noticeNumber ||
    `LM/HQ/NOT/${new Date().getFullYear()}/${inspection.id.slice(-4)}`;
  const replyDate =
    inspection.noticeDetails?.replyDeadlineDate ||
    new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();

  const handleDispatch = async () => {
    setIsSending(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/inspections/${inspection.id}/alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          recipientName,
          recipientAddress,
          recipientEmail: recipientEmail.trim() || undefined,
          compoundingAmount,
        }),
      });

      const data = await safeParseJson<Record<string, any>>(response);
      if (!response.ok || !data) {
        throw new Error(
          extractApiErrorMessage(response, data, 'Failed to dispatch notice to enforcement network.')
        );
      }

      setSuccessMessage(data.message || 'Statutory notice dispatched.');
      if (data.inspection) {
        onNoticeIssued(data.inspection);
      }
    } catch (e: any) {
      setErrorMessage(e.message || 'Error issuing notice.');
    } finally {
      setIsSending(false);
    }
  };

  const violations = inspection.declarations.filter(
    (d) => d.status === 'NON_COMPLIANT' || d.status === 'WARNING'
  );

  return (
    <div className="fixed inset-0 z-50 bg-[#16181D]/50 flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, ease: 'easeOut' }}
        className="bg-white rounded-lg shadow-xl border border-[#E2DFD7] w-full max-w-3xl overflow-hidden my-8 max-h-[90vh] flex flex-col print-container"
      >
        {/* Modal Header */}
        <div className="bg-[#1B3B6F] text-white p-4 flex items-center justify-between border-b border-[#152E58] no-print">
          <div className="flex items-center gap-2.5">
            <Scale className="w-5 h-5 text-white" />
            <div>
              <h3 className="text-sm font-bold text-white">
                Statutory Show-Cause Notice (Section 18 / Section 36 · Jan Vishwas Act 2023)
              </h3>
              <p className="text-[11px] text-white/80 font-mono tabular-nums">
                Reference: {noticeNumber}
                {inspection.rulesVersionApplied ? ` · Ruleset: ${inspection.rulesVersionApplied}` : ''}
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

        {/* Modal Body / Notice Form */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-[#16181D] flex-1 print:overflow-visible print:p-0">
          {errorMessage && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-[#B91C1C] flex items-center gap-2 no-print">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="font-semibold">{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] rounded-md text-[#15803D] flex items-center gap-3">
              <CheckCircle className="w-5 h-5 shrink-0" />
              <div>
                <p className="font-bold">Notice Successfully Dispatched!</p>
                <p className="text-[11px]">{successMessage}</p>
              </div>
            </div>
          )}

          {/* Official Letterhead */}
          <div className="text-center border-b border-[#E2DFD7] pb-4 space-y-1">
            <p className="text-[10px] font-bold tracking-widest uppercase text-[#5A606A]">
              GOVERNMENT OF INDIA · DEPARTMENT OF CONSUMER AFFAIRS
            </p>
            <h2 className="text-sm font-extrabold text-[#16181D] uppercase">
              OFFICE OF THE CONTROLLER OF LEGAL METROLOGY
            </h2>
            <p className="text-[11px] text-[#5A606A]">
              Enforcement &amp; Anti-Adulteration Wing · Central Enforcement Circle
            </p>
          </div>

          {/* Addressee Info (Editable for inspector) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F7F6F2] p-4 rounded-md border border-[#E2DFD7]">
            <div>
              <label className="block text-[11px] font-bold text-[#16181D] mb-1">
                Notice Addressed To:
              </label>
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white rounded border border-[#E2DFD7] focus:outline-none focus:border-[#1B3B6F] font-medium"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#16181D] mb-1">
                Registered Factory / Office Premises:
              </label>
              <input
                type="text"
                value={recipientAddress}
                onChange={(e) => setRecipientAddress(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white rounded border border-[#E2DFD7] focus:outline-none focus:border-[#1B3B6F]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-[#16181D] mb-1">
                Recipient Email for SMTP Dispatch (Optional — leave blank to record locally):
              </label>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="compliance@manufacturer.in"
                className="w-full px-2.5 py-1.5 text-xs bg-white rounded border border-[#E2DFD7] focus:outline-none focus:border-[#1B3B6F]"
              />
            </div>
          </div>

          {/* Subject & Statutory Citation */}
          <div className="space-y-1.5">
            <p>
              <strong className="text-[#16181D]">SUBJECT:</strong> Notice under Section 36(1) and
              Section 18 of the Legal Metrology Act, 2009 (as amended by the Jan Vishwas (Amendment
              of Provisions) Act, 2023) for contravention of Legal Metrology (Packaged Commodities)
              Rules, 2011 (2022–2026 Amendments).
            </p>
            <p className="text-[#5A606A]">
              During market surveillance / optical label scan on commodity{' '}
              <strong className="text-[#16181D]">{inspection.productName}</strong> (Brand:{' '}
              {inspection.brandName}, Batch:{' '}
              <span className="font-mono">{inspection.batchNumber || 'Batch Active'}</span>), the
              following statutory violations were detected:
            </p>
          </div>

          {/* Violations Table */}
          <div className="border border-[#E2DFD7] rounded-md overflow-hidden">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#F7F6F2] font-bold text-[#16181D] border-b border-[#E2DFD7]">
                <tr>
                  <th className="p-2.5">Rule Citation</th>
                  <th className="p-2.5">Declaration Item</th>
                  <th className="p-2.5">Observed Irregularity / Non-Compliance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2DFD7]">
                {violations.map((v) => (
                  <tr key={v.id}>
                    <td className="p-2.5 font-mono font-bold text-[#B91C1C] bg-[#FEF2F2]">
                      {v.ruleCode}
                    </td>
                    <td className="p-2.5 font-medium text-[#16181D]">{v.ruleTitle}</td>
                    <td className="p-2.5 text-[#7F1D1D]">
                      {v.violationReason || 'Declaration failed to adhere to LMPCR standards.'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Ingredient Violations in Notice */}
          {inspection.ingredientAnalysis?.hasIllegalOrBannedIngredient && (
            <div className="p-3.5 bg-[#FEF2F2] rounded-md border border-[#FECACA] text-[#7F1D1D] space-y-2">
              <span className="font-bold block text-[#B91C1C]">
                Statutory Ingredient Contraventions (Section 36(2) / Food &amp; Chemical Standards):
              </span>
              <div className="space-y-1.5 text-[11px]">
                {inspection.ingredientAnalysis.flaggedIngredients.map((item, idx) => (
                  <div key={idx} className="p-2.5 bg-white rounded border border-[#FECACA]">
                    <div className="flex justify-between font-bold text-[#B91C1C]">
                      <span>{item.name}</span>
                      <span className="font-mono tabular-nums">
                        Fine: ₹{item.fineInr.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <p className="text-[#16181D] mt-0.5">
                      <strong>Why Illegal:</strong> {item.whyIllegal}
                    </p>
                    {item.remediationSuggestion && (
                      <p className="text-[#15803D] bg-[#F0FDF4] p-1.5 rounded text-[10px] mt-1 border border-[#BBF7D0]">
                        <strong>Mandatory Reformulation Directive:</strong>{' '}
                        {item.remediationSuggestion}
                      </p>
                    )}
                    <p className="text-[#5A606A] font-mono text-[10px] mt-0.5">
                      Statutory Offence: {item.statutoryViolation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Compounding & Penalty clause */}
          <div className="p-3.5 bg-[#FFFBEB] rounded-md border border-[#FDE68A] text-[#92400E] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#B45309]">
              <AlertTriangle className="w-4 h-4" />
              <span>Compounding Notice Option under Section 48</span>
            </div>
            <p className="text-[11px]">
              You are hereby called upon to show cause within{' '}
              <strong>15 (fifteen) calendar days</strong> (on or before{' '}
              <strong className="font-mono tabular-nums">
                {new Date(replyDate).toLocaleDateString('en-IN')}
              </strong>
              ) as to why prosecution under Section 36(1) should not be launched against you. You may opt to compound the offence by depositing the statutory compounding fee of:
            </p>
            <div className="flex items-center gap-3 pt-1">
              <span className="font-mono tabular-nums text-sm font-extrabold text-[#16181D]">
                ₹{compoundingAmount.toLocaleString('en-IN')} INR
              </span>
              <span className="text-[10px] text-[#B45309]">
                (First Offence Schedule · requires verification against official sources)
              </span>
            </div>
            <p className="text-[10px] text-[#92400E] pt-1 border-t border-[#FDE68A]">
              Disclaimer: Legal citations, compounding slabs, and this notice template require verification against official Government of India Gazette notifications before formal issuance.
            </p>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="bg-[#F7F6F2] p-4 border-t border-[#E2DFD7] flex items-center justify-between no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-2 bg-white hover:bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7] rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Form
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-[#5A606A] hover:text-[#16181D] rounded-md text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDispatch}
              disabled={isSending}
              className="px-4 py-2 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-md text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {isSending ? 'Dispatching...' : 'Dispatch Statutory Notice'}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
