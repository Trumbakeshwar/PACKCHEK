import React, { useState } from 'react';
import {
  BellRing,
  Send,
  Clock,
  Building,
  CheckCircle,
  ShieldAlert,
  FileText,
  UserCheck,
} from 'lucide-react';
import { InspectionRecord } from '../types/metrology';

interface AlertsViewProps {
  inspections: InspectionRecord[];
  onOpenNoticeModal: (inspection: InspectionRecord) => void;
  onOpenReportModal: (inspection: InspectionRecord) => void;
  onUpdateStatus: (id: string, newStatus: InspectionRecord['enforcementStatus']) => void;
  userRole: 'inspector' | 'brand' | 'controller';
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  inspections,
  onOpenNoticeModal,
  onOpenReportModal,
  onUpdateStatus,
  userRole,
}) => {
  const [filter, setFilter] = useState<'all' | 'pending' | 'issued' | 'compounded'>('all');

  const violationItems = inspections.filter(
    (i) => i.verdict === 'SERIOUS_VIOLATION' || i.verdict === 'MINOR_NON_COMPLIANCE'
  );

  const displayedItems = violationItems.filter((i) => {
    if (filter === 'pending') return i.enforcementStatus === 'PENDING_REVIEW';
    if (filter === 'issued') return i.enforcementStatus === 'NOTICE_ISSUED';
    if (filter === 'compounded') return i.enforcementStatus === 'COMPOUNDED';
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white rounded-lg border border-[#E2DFD7] p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-mono font-bold text-[#B91C1C] bg-[#FEF2F2] px-2 py-0.5 rounded border border-[#FECACA]">
                Statutory Authority Alerts
              </span>
              <span className="text-xs text-[#E2DFD7]">|</span>
              <span className="text-xs text-[#5A606A]">Legal Metrology Act, 2009</span>
            </div>
            <h2 className="text-base font-bold text-[#16181D] flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#B91C1C]" />
              Violations Escalation &amp; Enforcement Notice Command Center
            </h2>
            <p className="text-xs text-[#5A606A] mt-0.5">
              Escalation stream notifying State Metrology Controllers, District Inspectors, and issuing statutory Form of Notice under Section 36.
            </p>
          </div>

          {/* Quick Filter tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F6F2] border border-[#E2DFD7] rounded-md text-xs">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-2.5 py-1.5 rounded font-medium font-mono tabular-nums transition-colors cursor-pointer ${
                filter === 'all'
                  ? 'bg-[#1B3B6F] text-white font-semibold'
                  : 'text-[#5A606A] hover:text-[#16181D]'
              }`}
            >
              All ({violationItems.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('pending')}
              className={`px-2.5 py-1.5 rounded font-medium font-mono tabular-nums transition-colors cursor-pointer ${
                filter === 'pending'
                  ? 'bg-[#1B3B6F] text-white font-semibold'
                  : 'text-[#5A606A] hover:text-[#16181D]'
              }`}
            >
              Pending ({violationItems.filter((i) => i.enforcementStatus === 'PENDING_REVIEW').length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('issued')}
              className={`px-2.5 py-1.5 rounded font-medium font-mono tabular-nums transition-colors cursor-pointer ${
                filter === 'issued'
                  ? 'bg-[#1B3B6F] text-white font-semibold'
                  : 'text-[#5A606A] hover:text-[#16181D]'
              }`}
            >
              Dispatched ({violationItems.filter((i) => i.enforcementStatus === 'NOTICE_ISSUED').length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('compounded')}
              className={`px-2.5 py-1.5 rounded font-medium font-mono tabular-nums transition-colors cursor-pointer ${
                filter === 'compounded'
                  ? 'bg-[#1B3B6F] text-white font-semibold'
                  : 'text-[#5A606A] hover:text-[#16181D]'
              }`}
            >
              Compounded ({violationItems.filter((i) => i.enforcementStatus === 'COMPOUNDED').length})
            </button>
          </div>
        </div>
      </div>

      {/* Authority Dispatch Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="bg-white p-4 rounded-lg border border-[#E2DFD7]">
          <div className="flex items-center justify-between text-[#5A606A]">
            <span className="font-semibold uppercase tracking-wider text-[11px]">
              Primary Enforcement Channel
            </span>
            <Building className="w-4 h-4 text-[#15803D]" />
          </div>
          <p className="text-sm font-bold text-[#16181D] mt-2">
            State Controller of Legal Metrology
          </p>
          <p className="text-[#5A606A] mt-1">
            Department of Consumer Affairs, State Headquarters
          </p>
          <div className="mt-3 pt-2.5 border-t border-[#E2DFD7] flex items-center justify-between">
            <span className="text-[#5A606A]">Direct Alert Dispatch</span>
            <span className="font-mono font-bold text-[#15803D]">ACTIVE</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-lg border border-[#E2DFD7]">
          <div className="flex items-center justify-between text-[#5A606A]">
            <span className="font-semibold uppercase tracking-wider text-[11px]">
              District Field Circle
            </span>
            <UserCheck className="w-4 h-4 text-[#1B3B6F]" />
          </div>
          <p className="text-sm font-bold text-[#16181D] mt-2">
            District Legal Metrology Officers (LMO)
          </p>
          <p className="text-[#5A606A] mt-1">
            Assigned by seizure jurisdiction and retail location
          </p>
          <div className="mt-3 pt-2.5 border-t border-[#E2DFD7] flex items-center justify-between">
            <span className="text-[#5A606A]">Compounding Powers</span>
            <span className="font-mono font-bold text-[#1B3B6F]">Section 48</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-lg border border-[#E2DFD7]">
          <div className="flex items-center justify-between text-[#5A606A]">
            <span className="font-semibold uppercase tracking-wider text-[11px]">
              Statutory Response Window
            </span>
            <Clock className="w-4 h-4 text-[#B45309]" />
          </div>
          <p className="text-sm font-bold text-[#16181D] mt-2">15 Days from Notice Service</p>
          <p className="text-[#5A606A] mt-1">
            Mandatory reply or compounding period under LMPCR
          </p>
          <div className="mt-3 pt-2.5 border-t border-[#E2DFD7] flex items-center justify-between">
            <span className="text-[#5A606A]">Compounding Minimum</span>
            <span className="font-mono tabular-nums font-bold text-[#B45309]">₹25,000 / 1st</span>
          </div>
        </div>
      </div>

      {/* List of Alerts & Actionable Cards */}
      <div className="space-y-4">
        {displayedItems.length === 0 ? (
          <div className="bg-white rounded-lg border border-[#E2DFD7] p-8 text-center text-xs text-[#5A606A]">
            No enforcement alerts found matching your selected filter.
          </div>
        ) : (
          displayedItems.map((item) => {
            const hasNotice = item.enforcementStatus === 'NOTICE_ISSUED';
            const isCompounded = item.enforcementStatus === 'COMPOUNDED';

            return (
              <div
                key={item.id}
                className="bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4"
              >
                {/* Top Row: Ref, Brand, Status */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E2DFD7]">
                  <div className="flex items-center gap-3">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.productName}
                        className="w-12 h-12 rounded object-cover border border-[#E2DFD7] shrink-0 bg-[#F7F6F2]"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded border border-[#E2DFD7] bg-[#F7F6F2] shrink-0" />
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono tabular-nums font-bold text-[#1B3B6F]">
                          {item.id}
                        </span>
                        <span className="text-[#E2DFD7] text-xs">|</span>
                        <span className="text-xs text-[#5A606A]">{item.category}</span>
                      </div>
                      <h3 className="text-sm font-bold text-[#16181D] mt-0.5">
                        {item.productName}
                      </h3>
                      <p className="text-xs text-[#5A606A] font-medium">
                        Manufacturer / Brand:{' '}
                        <strong className="text-[#16181D]">{item.brandName}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded uppercase font-mono border ${
                        hasNotice
                          ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                          : isCompounded
                          ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                          : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                      }`}
                    >
                      {item.enforcementStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>

                {/* Violations Details Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-2">
                    <h4 className="font-bold text-[#16181D] flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#B91C1C]" />
                      Detected Non-Compliances &amp; Infractions
                    </h4>
                    <ul className="space-y-1.5">
                      {item.declarations
                        .filter((d) => d.status === 'NON_COMPLIANT' || d.status === 'WARNING')
                        .map((d) => (
                          <li
                            key={d.id}
                            className="p-2.5 rounded bg-[#FEF2F2] border border-[#FECACA] text-[#7F1D1D] flex items-start gap-2"
                          >
                            <span className="font-mono font-bold text-[10px] bg-white text-[#B91C1C] border border-[#FECACA] px-1.5 py-0.5 rounded shrink-0">
                              {d.ruleCode}
                            </span>
                            <div>
                              <p className="font-semibold text-[#16181D]">{d.ruleTitle}</p>
                              <p className="text-[11px] text-[#B91C1C] mt-0.5">
                                {d.violationReason || 'Declaration failed statutory guidelines.'}
                              </p>
                            </div>
                          </li>
                        ))}
                    </ul>
                  </div>

                  {/* Legal Action & Compounding Box */}
                  <div className="p-3.5 bg-[#F7F6F2] rounded-md border border-[#E2DFD7] space-y-2 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between text-[#16181D] font-semibold mb-1">
                        <span>Statutory Liability:</span>
                        <span className="text-[#B91C1C] font-bold font-mono tabular-nums">
                          ₹{item.potentialFineInr.toLocaleString('en-IN')} INR
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5A606A]">
                        Offence liable under Section 18 / 36(1) of Legal Metrology Act, 2009.
                      </p>

                      {item.noticeDetails && (
                        <div className="mt-2.5 pt-2.5 border-t border-[#E2DFD7] text-[11px] space-y-1">
                          <p className="font-mono font-semibold text-[#16181D]">
                            Notice Ref: {item.noticeDetails.noticeNumber}
                          </p>
                          <p className="text-[#5A606A] font-mono tabular-nums">
                            Issued: {new Date(item.noticeDetails.issuedDate).toLocaleDateString('en-IN')} · Reply Due:{' '}
                            {new Date(item.noticeDetails.replyDeadlineDate).toLocaleDateString('en-IN')}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Officer Actions */}
                    <div className="pt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenReportModal(item)}
                        className="px-3 py-1.5 bg-[#1B3B6F] hover:bg-[#152E58] text-white rounded text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3 h-3" />
                        Full Evidence Report
                      </button>

                      {!hasNotice && !isCompounded && userRole !== 'brand' && (
                        <button
                          type="button"
                          onClick={() => onOpenNoticeModal(item)}
                          className="px-3 py-1.5 bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          Issue Statutory Notice
                        </button>
                      )}

                      {hasNotice && !isCompounded && userRole !== 'brand' && (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(item.id, 'COMPOUNDED')}
                          className="px-3 py-1.5 bg-[#15803D] hover:bg-[#166534] text-white rounded text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <CheckCircle className="w-3 h-3" />
                          Record Compounding Fee Received
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
