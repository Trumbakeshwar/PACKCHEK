import React, { useState } from 'react';
import {
  Activity,
  ScanLine,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Send,
  ArrowRight,
  Clock,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Scale,
} from 'lucide-react';
import { ActivityEvent, InspectionRecord } from '../types/metrology';

interface RecentActivityWidgetProps {
  activities: ActivityEvent[];
  inspections: InspectionRecord[];
  onSelectInspection: (inspection: InspectionRecord) => void;
}

function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Recently';
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 0) {
    return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  }
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatExactTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatStatusLabel(status?: string): string {
  if (!status) return '';
  return status.replace(/_/g, ' ');
}

export const RecentActivityWidget: React.FC<RecentActivityWidgetProps> = ({
  activities,
  inspections,
  onSelectInspection,
}) => {
  const [filter, setFilter] = useState<'all' | 'scans' | 'updates'>('all');
  const [showAll, setShowAll] = useState(false);

  const sortedActivities = [...activities].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const filteredActivities = sortedActivities.filter((event) => {
    if (filter === 'scans') return event.type === 'SCAN';
    if (filter === 'updates') {
      return (
        event.type === 'STATUS_UPDATE' ||
        event.type === 'NOTICE_ISSUED' ||
        event.type === 'RULES_UPDATED'
      );
    }
    return true;
  });

  const visibleLimit = 6;
  const displayedActivities = showAll
    ? filteredActivities
    : filteredActivities.slice(0, visibleLimit);

  const scanCount = sortedActivities.filter((e) => e.type === 'SCAN').length;
  const updateCount = sortedActivities.filter(
    (e) =>
      e.type === 'STATUS_UPDATE' ||
      e.type === 'NOTICE_ISSUED' ||
      e.type === 'RULES_UPDATED'
  ).length;

  const handleRowClick = (inspectionId: string) => {
    const match = inspections.find((i) => i.id === inspectionId);
    if (match) {
      onSelectInspection(match);
    }
  };

  return (
    <section className="bg-white rounded-lg border border-[#E2DFD7] overflow-hidden">
      {/* Widget Header */}
      <div className="p-4 sm:p-5 border-b border-[#E2DFD7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2 rounded bg-[#1B3B6F] text-white shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-[#16181D]">Recent Activity</h2>
              <span className="text-[11px] font-mono tabular-nums font-semibold text-[#5A606A] bg-[#F7F6F2] px-2 py-0.5 rounded border border-[#E2DFD7]">
                {sortedActivities.length} events
              </span>
            </div>
            <p className="text-xs text-[#5A606A] mt-0.5">
              Chronological ledger of recent commodity scans, status updates, and live regulatory changes
            </p>
          </div>
        </div>

        {/* Category Filter Switcher */}
        <div className="flex items-center gap-1 p-1 bg-[#F7F6F2] border border-[#E2DFD7] rounded-md text-xs font-medium self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-2.5 py-1 rounded transition-colors cursor-pointer font-mono tabular-nums ${
              filter === 'all'
                ? 'bg-[#1B3B6F] text-white font-semibold'
                : 'text-[#5A606A] hover:text-[#16181D]'
            }`}
          >
            All ({sortedActivities.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('scans')}
            className={`px-2.5 py-1 rounded transition-colors cursor-pointer font-mono tabular-nums ${
              filter === 'scans'
                ? 'bg-[#1B3B6F] text-white font-semibold'
                : 'text-[#5A606A] hover:text-[#16181D]'
            }`}
          >
            Scans ({scanCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('updates')}
            className={`px-2.5 py-1 rounded transition-colors cursor-pointer font-mono tabular-nums ${
              filter === 'updates'
                ? 'bg-[#1B3B6F] text-white font-semibold'
                : 'text-[#5A606A] hover:text-[#16181D]'
            }`}
          >
            Updates ({updateCount})
          </button>
        </div>
      </div>

      {/* Chronological Timeline List */}
      {displayedActivities.length === 0 ? (
        <div className="p-8 text-center text-xs text-[#5A606A]">
          No activity recorded for the selected filter yet. Scan a product or update an inspection status to populate the timeline.
        </div>
      ) : (
        <div className="divide-y divide-[#E2DFD7]">
          {displayedActivities.map((event, idx) => {
            const linkedInspection = inspections.find((i) => i.id === event.inspectionId);

            let iconNode = <ScanLine className="w-4 h-4 text-[#1B3B6F]" />;
            let iconBg = 'bg-[#F7F6F2] border-[#E2DFD7]';
            let badgeText = 'SCANNED';
            let badgeStyle = 'bg-[#F7F6F2] text-[#16181D] border-[#E2DFD7]';

            if (event.type === 'SCAN') {
              if (event.verdict === 'COMPLIANT') {
                iconNode = <CheckCircle2 className="w-4 h-4 text-[#15803D]" />;
                iconBg = 'bg-[#F0FDF4] border-[#BBF7D0]';
                badgeText = 'COMPLIANT';
                badgeStyle = 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]';
              } else if (event.verdict === 'MINOR_NON_COMPLIANCE') {
                iconNode = <AlertTriangle className="w-4 h-4 text-[#B45309]" />;
                iconBg = 'bg-[#FFFBEB] border-[#FDE68A]';
                badgeText = 'MINOR ISSUE';
                badgeStyle = 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
              } else if (event.verdict === 'INCOMPLETE') {
                iconNode = <AlertTriangle className="w-4 h-4 text-[#B45309]" />;
                iconBg = 'bg-[#FFFBEB] border-[#FDE68A]';
                badgeText = 'INCOMPLETE';
                badgeStyle = 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
              } else {
                iconNode = <XCircle className="w-4 h-4 text-[#B91C1C]" />;
                iconBg = 'bg-[#FEF2F2] border-[#FECACA]';
                badgeText = 'VIOLATION';
                badgeStyle = 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
              }
            } else if (event.type === 'NOTICE_ISSUED') {
              iconNode = <Send className="w-4 h-4 text-[#B91C1C]" />;
              iconBg = 'bg-[#FEF2F2] border-[#FECACA]';
              badgeText = 'NOTICE ISSUED';
              badgeStyle = 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
            } else if (event.type === 'RULES_UPDATED') {
              iconNode = <Scale className="w-4 h-4 text-[#1B3B6F]" />;
              iconBg = 'bg-[#F7F6F2] border-[#E2DFD7]';
              badgeText = 'LIVE RULESET';
              badgeStyle = 'bg-[#F7F6F2] text-[#1B3B6F] border-[#E2DFD7]';
            } else if (event.type === 'STATUS_UPDATE') {
              iconNode = <RefreshCw className="w-4 h-4 text-[#1B3B6F]" />;
              iconBg = 'bg-[#F7F6F2] border-[#E2DFD7]';
              badgeText = formatStatusLabel(event.newStatus) || 'STATUS UPDATED';
              if (event.newStatus === 'COMPOUNDED' || event.newStatus === 'CLOSED') {
                iconNode = <CheckCircle2 className="w-4 h-4 text-[#15803D]" />;
                iconBg = 'bg-[#F0FDF4] border-[#BBF7D0]';
                badgeStyle = 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]';
              } else {
                badgeStyle = 'bg-[#F7F6F2] text-[#1B3B6F] border-[#E2DFD7]';
              }
            }

            return (
              <div
                key={`${event.id}-${idx}`}
                onClick={() => handleRowClick(event.inspectionId)}
                className={`px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                  linkedInspection ? 'hover:bg-[#F7F6F2]/70 cursor-pointer group' : 'bg-white'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`p-2 rounded border shrink-0 mt-0.5 ${iconBg}`}>{iconNode}</div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[#16181D]">{event.title}</span>
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border uppercase ${badgeStyle}`}
                      >
                        {badgeText}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#5A606A]">
                        {event.inspectionId}
                      </span>
                    </div>

                    <p className="text-xs text-[#16181D]">
                      <span className="font-semibold">{event.productName}</span>
                      <span className="text-[#E2DFD7] mx-1.5">|</span>
                      <span className="text-[#5A606A]">{event.brandName}</span>
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#5A606A]">
                      <span>{event.description}</span>
                      {event.type === 'STATUS_UPDATE' && event.previousStatus && event.newStatus && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] bg-[#F7F6F2] text-[#16181D] px-1.5 py-0.5 rounded border border-[#E2DFD7]">
                          {formatStatusLabel(event.previousStatus)}
                          <ArrowRight className="w-2.5 h-2.5" />
                          {formatStatusLabel(event.newStatus)}
                        </span>
                      )}
                      {typeof event.complianceScore === 'number' && event.type === 'SCAN' && (
                        <span className="font-mono tabular-nums text-[10px] font-semibold text-[#16181D] bg-[#F7F6F2] px-1.5 py-0.5 rounded border border-[#E2DFD7]">
                          Score: {event.complianceScore}/100
                        </span>
                      )}
                      {typeof event.fineInr === 'number' && event.fineInr > 0 && (
                        <span className="font-mono tabular-nums text-[10px] font-semibold text-[#B91C1C] bg-[#FEF2F2] px-1.5 py-0.5 rounded border border-[#FECACA]">
                          Fine: ₹{event.fineInr.toLocaleString('en-IN')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Timestamp & Actor */}
                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1 shrink-0 pl-10 sm:pl-0">
                  <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums font-semibold text-[#16181D]">
                    <Clock className="w-3 h-3 text-[#5A606A]" />
                    <span>{formatRelativeTime(event.timestamp)}</span>
                    {linkedInspection && (
                      <ExternalLink className="w-3 h-3 text-[#1B3B6F] opacity-0 group-hover:opacity-100 transition-opacity" />
                    )}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-[#5A606A]">
                    {formatExactTimestamp(event.timestamp)}
                  </div>
                  <div className="text-[10px] text-[#5A606A] hidden sm:block max-w-[180px] truncate">
                    {event.actor}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Expand / Collapse Footer */}
      {filteredActivities.length > visibleLimit && (
        <div className="px-5 py-2.5 bg-[#F7F6F2] border-t border-[#E2DFD7] flex items-center justify-between text-xs">
          <span className="text-[#5A606A] font-mono tabular-nums">
            Showing {displayedActivities.length} of {filteredActivities.length} events
          </span>
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="font-semibold text-[#1B3B6F] hover:underline flex items-center gap-1 cursor-pointer"
          >
            {showAll ? (
              <>
                Show Recent Only <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                View All Activity ({filteredActivities.length}) <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
};
