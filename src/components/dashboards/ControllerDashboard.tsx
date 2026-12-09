import React from 'react';
import {
  Coins,
  Download,
  TrendingUp,
  FileCheck,
  Map,
  AlertOctagon,
  UserX,
} from 'lucide-react';
import { InspectionRecord } from '../../types/metrology';

interface ControllerDashboardProps {
  inspections: InspectionRecord[];
  onSelectInspection: (inspection: InspectionRecord) => void;
  onOpenReportModal: (inspection: InspectionRecord) => void;
}

export const ControllerDashboard: React.FC<ControllerDashboardProps> = ({
  inspections,
  onSelectInspection,
  onOpenReportModal,
}) => {
  const total = inspections.length;
  const violations = inspections.filter((i) => i.verdict === 'SERIOUS_VIOLATION').length;
  const totalFineExposure = inspections.reduce((acc, i) => acc + (i.potentialFineInr || 0), 0);
  const compoundedCount = inspections.filter((i) => i.enforcementStatus === 'COMPOUNDED').length;
  const recoveredRevenue = compoundedCount * 25000;
  const ingredientViolationsCount = inspections.filter(
    (i) => i.ingredientAnalysis?.hasIllegalOrBannedIngredient
  ).length;
  const totalIngredientFines = inspections.reduce(
    (acc, i) => acc + (i.ingredientAnalysis?.totalIngredientFineInr || 0),
    0
  );

  // District / State breakdown
  const districts: Record<string, { total: number; violations: number }> = {
    'National Capital Territory of Delhi': { total: 0, violations: 0 },
    'Maharashtra (Mumbai Metropolitan & Ports)': { total: 0, violations: 0 },
    'Karnataka (Bengaluru Urban & Peenya)': { total: 0, violations: 0 },
    'Madhya Pradesh (Indore & Malwa Circle)': { total: 0, violations: 0 },
  };

  inspections.forEach((insp) => {
    const jur = insp.jurisdiction.toLowerCase();
    if (jur.includes('delhi')) {
      districts['National Capital Territory of Delhi'].total += 1;
      if (insp.verdict === 'SERIOUS_VIOLATION')
        districts['National Capital Territory of Delhi'].violations += 1;
    } else if (jur.includes('mumbai') || jur.includes('maharashtra')) {
      districts['Maharashtra (Mumbai Metropolitan & Ports)'].total += 1;
      if (insp.verdict === 'SERIOUS_VIOLATION')
        districts['Maharashtra (Mumbai Metropolitan & Ports)'].violations += 1;
    } else if (jur.includes('bengaluru') || jur.includes('karnataka')) {
      districts['Karnataka (Bengaluru Urban & Peenya)'].total += 1;
      if (insp.verdict === 'SERIOUS_VIOLATION')
        districts['Karnataka (Bengaluru Urban & Peenya)'].violations += 1;
    } else {
      districts['Madhya Pradesh (Indore & Malwa Circle)'].total += 1;
      if (insp.verdict === 'SERIOUS_VIOLATION')
        districts['Madhya Pradesh (Indore & Malwa Circle)'].violations += 1;
    }
  });

  // Recurrent Brand Offender identification
  const brandStats: Record<
    string,
    { total: number; violations: number; fines: number; latestRecord?: InspectionRecord }
  > = {};
  inspections.forEach((insp) => {
    if (!brandStats[insp.brandName]) {
      brandStats[insp.brandName] = { total: 0, violations: 0, fines: 0, latestRecord: insp };
    }
    brandStats[insp.brandName].total += 1;
    if (insp.verdict === 'SERIOUS_VIOLATION') {
      brandStats[insp.brandName].violations += 1;
      brandStats[insp.brandName].fines += insp.potentialFineInr;
      brandStats[insp.brandName].latestRecord = insp;
    }
  });

  const highOffenderBrands = Object.entries(brandStats)
    .filter(([_, s]) => s.violations > 0)
    .sort((a, b) => b[1].violations - a[1].violations);

  return (
    <div className="space-y-5">
      {/* Daylight Controller Banner */}
      <div className="bg-white rounded-lg p-5 border border-[#E2DFD7] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="text-[11px] uppercase tracking-wider font-bold text-[#1B3B6F] bg-[#F7F6F2] px-2 py-0.5 rounded border border-[#E2DFD7]">
              State Controller Executive Console
            </span>
            <span className="text-xs text-[#5A606A] font-mono">
              Controllerate of Legal Metrology
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#16181D]">
            State-Wide Packaging Enforcement & Revenue Recovery Directorate
          </h1>
          <p className="text-xs sm:text-sm text-[#5A606A] mt-1 max-w-2xl">
            Supervise field inspection circles, monitor compounding penalties under Section 48, identify recurrent corporate brand offenders, and authorize judicial prosecutions under the Legal Metrology Act, 2009.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-2 px-4 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white font-semibold text-xs rounded-md transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export Controllerate Return
          </button>
        </div>
      </div>

      {/* Macro Financial & Enforcement Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Compounding Penalties Due
            </span>
            <span className="p-1.5 rounded bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309]">
              <Coins className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#16181D] font-mono tabular-nums">
              ₹{totalFineExposure.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-[#5A606A]">INR</span>
          </div>
          <p className="mt-1.5 text-xs text-[#5A606A]">
            Across {violations} actionable violation notices
          </p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Compounding Fees Realized
            </span>
            <span className="p-1.5 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]">
              <FileCheck className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#15803D] font-mono tabular-nums">
              ₹{recoveredRevenue.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-[#5A606A]">INR deposited</span>
          </div>
          <p className="mt-1.5 text-xs text-[#15803D] font-medium">
            Section 48 compounding settlements
          </p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Repeat Offender Brands
            </span>
            <span className="p-1.5 rounded bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C]">
              <AlertOctagon className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#B91C1C] font-mono tabular-nums">
              {highOffenderBrands.length}
            </span>
            <span className="text-xs text-[#5A606A]">brands flagged</span>
          </div>
          <p className="mt-1.5 text-xs text-[#B91C1C] font-medium">
            2nd offence penalty: ₹50,000 / Court Trial
          </p>
        </div>

        <div className="bg-white rounded-lg p-4 border border-[#E2DFD7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Circle Compliance Index
            </span>
            <span className="p-1.5 rounded bg-[#F7F6F2] border border-[#E2DFD7] text-[#1B3B6F]">
              <TrendingUp className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#16181D] font-mono tabular-nums">
              {Math.round(((total - violations) / Math.max(total, 1)) * 100)}%
            </span>
            <span className="text-xs text-[#5A606A]">macro pass rate</span>
          </div>
          <p className="mt-1.5 text-xs text-[#5A606A]">Targeting &gt; 90% statutory adherence</p>
        </div>
      </div>

      {/* Ingredient & Chemical Adulteration Directorate Strip */}
      <div className="bg-[#FEF2F2] rounded-lg border border-[#FECACA] p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded bg-[#B91C1C] text-white shrink-0">
            <AlertOctagon className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#B91C1C] uppercase tracking-wider font-mono">
                Section 36(2) Banned Ingredients & Formulation Adulteration Alert
              </span>
              <span className="text-[10px] font-bold bg-white text-[#B91C1C] px-2 py-0.5 rounded border border-[#FECACA] font-mono tabular-nums">
                {ingredientViolationsCount} Commodities Flagged
              </span>
            </div>
            <p className="text-xs text-[#7F1D1D] mt-0.5">
              Active enforcement proceedings for prohibited industrial dyes (Rhodamine B), toxic chemical adulterants, and deceptive syrup substitutes.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 bg-white px-3 py-2 rounded border border-[#FECACA] shrink-0">
          <div>
            <span className="text-[10px] uppercase font-bold text-[#5A606A] block">
              Formulation Compounding Fine
            </span>
            <span className="text-base font-bold text-[#B91C1C] font-mono tabular-nums">
              ₹{totalIngredientFines.toLocaleString('en-IN')} INR
            </span>
          </div>
        </div>
      </div>

      {/* Main Grid: Circle Performance & Recurrent Brand Violators */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: District / Circle Surveillance */}
        <div className="bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E2DFD7]">
            <div>
              <h2 className="text-sm font-bold text-[#16181D]">
                District Enforcement Circles Performance
              </h2>
              <p className="text-xs text-[#5A606A] mt-0.5">
                Comparative compliance and violation frequency across active territorial jurisdictions
              </p>
            </div>
            <Map className="w-4 h-4 text-[#1B3B6F]" />
          </div>

          <div className="space-y-3">
            {Object.entries(districts).map(([circle, data]) => {
              const compliance =
                data.total > 0
                  ? Math.round(((data.total - data.violations) / data.total) * 100)
                  : 100;

              return (
                <div
                  key={circle}
                  className="p-3 rounded-md border border-[#E2DFD7] bg-[#F7F6F2]/60 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-bold text-[#16181D]">{circle}</span>
                    <span className="font-mono tabular-nums font-semibold text-[#5A606A] shrink-0">
                      {compliance}% ({data.violations} violations)
                    </span>
                  </div>

                  <div className="w-full bg-white border border-[#E2DFD7] rounded-sm h-2 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        compliance >= 80
                          ? 'bg-[#15803D]'
                          : compliance >= 60
                          ? 'bg-[#B45309]'
                          : 'bg-[#B91C1C]'
                      }`}
                      style={{ width: `${compliance}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Recurrent Corporate Brand Offenders */}
        <div className="bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E2DFD7]">
            <div>
              <h2 className="text-sm font-bold text-[#16181D]">
                Corporate Non-Compliance & Recidivism Register
              </h2>
              <p className="text-xs text-[#5A606A] mt-0.5">
                Entities with repeated infractions subject to escalated prosecution under Section 36(1)
              </p>
            </div>
            <UserX className="w-4 h-4 text-[#B91C1C]" />
          </div>

          <div className="space-y-2.5">
            {highOffenderBrands.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#5A606A]">
                No recurrent non-compliant brands in the selected view.
              </div>
            ) : (
              highOffenderBrands.map(([brand, stats]) => (
                <div
                  key={brand}
                  onClick={() => stats.latestRecord && onSelectInspection(stats.latestRecord)}
                  className="p-3 rounded-md border border-[#FECACA] bg-[#FEF2F2]/60 hover:bg-[#FEF2F2] flex items-center justify-between gap-4 cursor-pointer transition-colors"
                >
                  <div>
                    <h4 className="text-xs font-bold text-[#16181D]">{brand}</h4>
                    <p className="text-[11px] font-mono tabular-nums text-[#B91C1C] mt-0.5">
                      {stats.violations} infractions · Penalty: ₹{stats.fines.toLocaleString('en-IN')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {stats.latestRecord && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenReportModal(stats.latestRecord!);
                        }}
                        className="text-[10px] font-semibold text-[#1B3B6F] bg-white border border-[#E2DFD7] px-2 py-0.5 rounded hover:bg-[#F7F6F2] cursor-pointer"
                      >
                        Dossier
                      </button>
                    )}
                    <span className="text-[10px] font-mono font-bold bg-[#B91C1C] text-white px-2 py-0.5 rounded">
                      Actionable
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-3 bg-[#F7F6F2] rounded-md border border-[#E2DFD7] text-xs text-[#5A606A]">
            <span className="font-semibold text-[#16181D]">Controller Directive:</span> For brands failing to compound within 15 days or exhibiting habitual non-compliance on Net Quantity (Rule 12), prosecution complaints should be forwarded to the Chief Judicial Magistrate (CJM).
          </div>
        </div>
      </div>
    </div>
  );
};
