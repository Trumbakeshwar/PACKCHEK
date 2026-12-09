import React, { useMemo, useState } from 'react';
import {
  UserCheck,
  ShieldCheck,
  Building2,
  Scale,
  BarChart3,
  PackageCheck,
  ShieldAlert,
  Bell,
  Layers,
  X,
} from 'lucide-react';
import { ActivityEvent, InspectionRecord } from '../types/metrology';
import { InspectorDashboard } from './dashboards/InspectorDashboard';
import { ControllerDashboard } from './dashboards/ControllerDashboard';
import { BrandAuditDashboard } from './dashboards/BrandAuditDashboard';
import { RecentActivityWidget } from './RecentActivityWidget';

interface DashboardViewProps {
  inspections: InspectionRecord[];
  activities: ActivityEvent[];
  onOpenScan: () => void;
  onOpenCamera: () => void;
  onSelectInspection: (inspection: InspectionRecord) => void;
  onOpenAlerts: () => void;
  onOpenNoticeModal: (inspection: InspectionRecord) => void;
  onOpenReportModal: (inspection: InspectionRecord) => void;
  userRole: 'inspector' | 'brand' | 'controller';
  setUserRole: (role: 'inspector' | 'brand' | 'controller') => void;
}

type KpiFilterMode = 'ALL' | 'COMPLIANT' | 'VIOLATIONS' | 'ALERTS_DISPATCHED';

export const DashboardView: React.FC<DashboardViewProps> = ({
  inspections,
  activities,
  onOpenScan,
  onOpenCamera,
  onSelectInspection,
  onOpenAlerts,
  onOpenNoticeModal,
  onOpenReportModal,
  userRole,
  setUserRole,
}) => {
  const [kpiFilter, setKpiFilter] = useState<KpiFilterMode>('ALL');

  const kpiStats = useMemo(() => {
    const total = inspections.length;
    const compliantCount = inspections.filter((i) => i.verdict === 'COMPLIANT').length;
    const complianceRate = total > 0 ? Math.round((compliantCount / total) * 100) : 0;
    const openViolations = inspections.filter(
      (i) => i.verdict !== 'COMPLIANT' && i.enforcementStatus !== 'CLOSED' && i.enforcementStatus !== 'COMPOUNDED'
    ).length;
    const alertsDispatched = inspections.filter(
      (i) => i.enforcementStatus === 'NOTICE_ISSUED' || i.enforcementStatus === 'HEARING_SCHEDULED' || i.noticeDetails?.dispatchStatus === 'SENT'
    ).length;
    return { total, compliantCount, complianceRate, openViolations, alertsDispatched };
  }, [inspections]);

  const scopedInspections = useMemo(() => {
    if (kpiFilter === 'COMPLIANT') {
      return inspections.filter((i) => i.verdict === 'COMPLIANT');
    }
    if (kpiFilter === 'VIOLATIONS') {
      return inspections.filter(
        (i) => i.verdict !== 'COMPLIANT' && i.enforcementStatus !== 'CLOSED' && i.enforcementStatus !== 'COMPOUNDED'
      );
    }
    if (kpiFilter === 'ALERTS_DISPATCHED') {
      return inspections.filter(
        (i) => i.enforcementStatus === 'NOTICE_ISSUED' || i.enforcementStatus === 'HEARING_SCHEDULED' || i.noticeDetails?.dispatchStatus === 'SENT'
      );
    }
    return inspections;
  }, [inspections, kpiFilter]);

  // Rule & Category Breakdown metrics computed strictly from active inspection records
  const ruleBreakdown = useMemo(() => {
    const buckets: Record<string, { label: string; ruleCode: string; count: number; severe: number }> = {};

    inspections.forEach((insp) => {
      insp.declarations.forEach((decl) => {
        if (decl.status === 'NON_COMPLIANT' || decl.status === 'WARNING') {
          const key = decl.ruleCode;
          if (!buckets[key]) {
            buckets[key] = {
              ruleCode: decl.ruleCode,
              label: decl.ruleTitle,
              count: 0,
              severe: 0,
            };
          }
          buckets[key].count += 1;
          if (decl.status === 'NON_COMPLIANT') {
            buckets[key].severe += 1;
          }
        }
      });

      if (insp.ingredientAnalysis?.hasIllegalOrBannedIngredient) {
        const key = 'Sec. 36(2)';
        if (!buckets[key]) {
          buckets[key] = {
            ruleCode: 'Sec. 36(2)',
            label: 'Prohibited / Adulterated Ingredients',
            count: 0,
            severe: 0,
          };
        }
        buckets[key].count += 1;
        buckets[key].severe += 1;
      }
    });

    const sorted = Object.values(buckets).sort((a, b) => b.count - a.count).slice(0, 6);
    const maxCount = Math.max(...sorted.map((s) => s.count), 1);
    return { items: sorted, maxCount };
  }, [inspections]);

  const categoryBreakdown = useMemo(() => {
    const counts: Record<string, { category: string; total: number; nonCompliant: number }> = {};
    inspections.forEach((insp) => {
      if (!counts[insp.category]) {
        counts[insp.category] = { category: insp.category, total: 0, nonCompliant: 0 };
      }
      counts[insp.category].total += 1;
      if (insp.verdict !== 'COMPLIANT') {
        counts[insp.category].nonCompliant += 1;
      }
    });
    return Object.values(counts).sort((a, b) => b.total - a.total);
  }, [inspections]);

  const toggleKpiFilter = (target: KpiFilterMode) => {
    setKpiFilter((prev) => (prev === target ? 'ALL' : target));
  };

  return (
    <div className="space-y-5">
      {/* Top Compact Hairline KPI Strip (Click-to-Filter) */}
      <div className="bg-white rounded-lg border border-[#E2DFD7] overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E2DFD7]">
          <button
            type="button"
            onClick={() => setKpiFilter('ALL')}
            className={`p-4 text-left transition-colors cursor-pointer ${
              kpiFilter === 'ALL' ? 'bg-[#F7F6F2]' : 'hover:bg-[#F7F6F2]/60'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
                Inspected SKUs
              </span>
              <Layers className="w-3.5 h-3.5 text-[#1B3B6F]" />
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-[#16181D]">
                {kpiStats.total}
              </span>
              <span className="text-[11px] font-mono text-[#5A606A]">Active circle</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleKpiFilter('COMPLIANT')}
            className={`p-4 text-left transition-colors cursor-pointer ${
              kpiFilter === 'COMPLIANT' ? 'bg-[#F0FDF4]' : 'hover:bg-[#F7F6F2]/60'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
                Compliance Rate
              </span>
              <PackageCheck className="w-3.5 h-3.5 text-[#15803D]" />
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-[#15803D]">
                {kpiStats.complianceRate}%
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#5A606A]">
                {kpiStats.compliantCount}/{kpiStats.total} passed
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleKpiFilter('VIOLATIONS')}
            className={`p-4 text-left transition-colors cursor-pointer ${
              kpiFilter === 'VIOLATIONS' ? 'bg-[#FEF2F2]' : 'hover:bg-[#F7F6F2]/60'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
                Open Rule Violations
              </span>
              <ShieldAlert className="w-3.5 h-3.5 text-[#B91C1C]" />
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-[#B91C1C]">
                {kpiStats.openViolations}
              </span>
              <span className="text-[11px] font-mono text-[#B91C1C]">Click to filter</span>
            </div>
          </button>

          <div className="p-4 flex flex-col justify-between hover:bg-[#F7F6F2]/60 transition-colors">
            <button
              type="button"
              onClick={() => toggleKpiFilter('ALERTS_DISPATCHED')}
              className="text-left w-full cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
                  Authority Alerts Dispatched
                </span>
                <Bell className="w-3.5 h-3.5 text-[#B45309]" />
              </div>
            </button>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <button
                type="button"
                onClick={() => toggleKpiFilter('ALERTS_DISPATCHED')}
                className="text-2xl font-bold font-mono tabular-nums text-[#16181D] cursor-pointer"
              >
                {kpiStats.alertsDispatched}
              </button>
              <button
                type="button"
                onClick={onOpenAlerts}
                className="text-[11px] font-semibold text-[#1B3B6F] hover:underline cursor-pointer"
              >
                Open Desk →
              </button>
            </div>
          </div>
        </div>

        {kpiFilter !== 'ALL' && (
          <div className="px-4 py-2 bg-[#F7F6F2] border-t border-[#E2DFD7] flex items-center justify-between text-xs">
            <span className="text-[#5A606A]">
              Showing filtered ledger:{' '}
              <strong className="font-mono text-[#16181D]">{kpiFilter.replace(/_/g, ' ')}</strong>{' '}
              ({scopedInspections.length} records)
            </span>
            <button
              type="button"
              onClick={() => setKpiFilter('ALL')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B3B6F] hover:underline cursor-pointer"
            >
              <X className="w-3 h-3" />
              Reset Filter
            </button>
          </div>
        )}
      </div>

      {/* Role Selector Header Strip */}
      <div className="bg-white rounded-lg border border-[#E2DFD7] px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-[#16181D] flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-[#1B3B6F]" />
            Active Role Perspective
          </span>
          <span className="text-[#E2DFD7]">|</span>
          <span className="text-[#5A606A] hidden md:inline">
            Tailored operational metrics, inspection queues, and statutory enforcement actions
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F7F6F2] border border-[#E2DFD7] rounded-md text-xs w-full sm:w-auto justify-center">
          <button
            type="button"
            onClick={() => setUserRole('inspector')}
            className={`px-3 py-1.5 rounded font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              userRole === 'inspector'
                ? 'bg-[#1B3B6F] text-white'
                : 'text-[#5A606A] hover:text-[#16181D]'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
            Field Inspector
          </button>
          <button
            type="button"
            onClick={() => setUserRole('controller')}
            className={`px-3 py-1.5 rounded font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              userRole === 'controller'
                ? 'bg-[#1B3B6F] text-white'
                : 'text-[#5A606A] hover:text-[#16181D]'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            State Controller
          </button>
          <button
            type="button"
            onClick={() => setUserRole('brand')}
            className={`px-3 py-1.5 rounded font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              userRole === 'brand'
                ? 'bg-[#1B3B6F] text-white'
                : 'text-[#5A606A] hover:text-[#16181D]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Brand Compliance
          </button>
        </div>
      </div>

      {/* Render Dedicated Role-Specific Dashboard */}
      {userRole === 'inspector' && (
        <InspectorDashboard
          inspections={scopedInspections}
          onOpenScan={onOpenScan}
          onOpenCamera={onOpenCamera}
          onSelectInspection={onSelectInspection}
          onOpenNoticeModal={onOpenNoticeModal}
        />
      )}

      {userRole === 'controller' && (
        <ControllerDashboard
          inspections={scopedInspections}
          onSelectInspection={onSelectInspection}
          onOpenReportModal={onOpenReportModal}
        />
      )}

      {userRole === 'brand' && (
        <BrandAuditDashboard
          inspections={scopedInspections}
          onOpenScan={onOpenScan}
          onOpenCamera={onOpenCamera}
          onSelectInspection={onSelectInspection}
          onOpenReportModal={onOpenReportModal}
        />
      )}

      {/* Category & Rule Violation Frequency Breakdown Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E2DFD7]">
            <div>
              <h2 className="text-sm font-bold text-[#16181D] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#1B3B6F]" />
                Triggered Rule & Declaration Infraction Breakdown
              </h2>
              <p className="text-xs text-[#5A606A] mt-0.5">
                Frequency of mandatory Legal Metrology (Packaged Commodities) Rules, 2011 & Section 36 violations across audited SKUs
              </p>
            </div>
            <span className="text-[11px] font-mono text-[#5A606A] bg-[#F7F6F2] px-2 py-0.5 rounded border border-[#E2DFD7]">
              LMPCR Audit
            </span>
          </div>

          {ruleBreakdown.items.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#5A606A]">
              No triggered rule violations in the current dataset.
            </div>
          ) : (
            <div className="space-y-3">
              {ruleBreakdown.items.map((item) => {
                const widthPct = Math.round((item.count / ruleBreakdown.maxCount) * 100);
                return (
                  <div key={item.ruleCode} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[11px] font-bold text-[#1B3B6F] bg-[#F7F6F2] px-1.5 py-0.5 rounded border border-[#E2DFD7] shrink-0">
                          {item.ruleCode}
                        </span>
                        <span className="font-medium text-[#16181D] truncate">{item.label}</span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-[#5A606A] shrink-0">
                        <strong className="text-[#B91C1C]">{item.severe}</strong> fail ·{' '}
                        <strong className="text-[#16181D]">{item.count}</strong> total
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#F7F6F2] border border-[#E2DFD7] rounded-sm overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          item.severe > 0 ? 'bg-[#B91C1C]' : 'bg-[#B45309]'
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4">
          <div className="pb-3 border-b border-[#E2DFD7]">
            <h2 className="text-sm font-bold text-[#16181D]">Commodity Category Exposure</h2>
            <p className="text-xs text-[#5A606A] mt-0.5">
              Audit distribution & failure concentration by sector
            </p>
          </div>

          <div className="space-y-2.5">
            {categoryBreakdown.map((cat) => {
              const passRate = Math.round(((cat.total - cat.nonCompliant) / Math.max(cat.total, 1)) * 100);
              return (
                <div
                  key={cat.category}
                  className="p-2.5 rounded border border-[#E2DFD7] bg-[#F7F6F2]/60 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold text-[#16181D] truncate">{cat.category}</span>
                    <span className="font-mono tabular-nums text-[11px] text-[#5A606A] shrink-0">
                      {cat.total} SKU{cat.total !== 1 ? 's' : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className={cat.nonCompliant > 0 ? 'text-[#B91C1C] font-semibold' : 'text-[#15803D] font-semibold'}>
                      {cat.nonCompliant} flagged
                    </span>
                    <span className="text-[#5A606A]">{passRate}% compliant</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Chronological Recent Activity Widget (Scans & Compliance Status Updates) */}
      <RecentActivityWidget
        activities={activities}
        inspections={inspections}
        onSelectInspection={onSelectInspection}
      />
    </div>
  );
};
