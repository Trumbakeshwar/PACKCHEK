import React, { useState } from 'react';
import {
  ShieldCheck,
  ScanLine,
  LayoutDashboard,
  Database,
  BellRing,
  BookOpen,
  UserCheck,
  Cpu,
  PanelLeftClose,
  PanelLeftOpen,
  MapPin,
  Menu,
  X,
  LogIn,
  LogOut,
  FileSpreadsheet,
  RotateCcw,
} from 'lucide-react';
import type { QcStationSession } from '../utils/qcSession';

export type NavTab =
  | 'landing'
  | 'login'
  | 'about'
  | 'dashboard'
  | 'scan'
  | 'repository'
  | 'dataset'
  | 'alerts'
  | 'rulebook'
  | 'conveyor';

export interface GlobalHudNavbarProps {
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  qcSession: QcStationSession | null;
  authUser?: {
    id: string;
    name: string;
    email: string;
    role: 'inspector' | 'brand' | 'controller';
    designation: string;
  } | null;
  onLogout: () => void;
  onResetDemoData?: () => void;
}

export const GlobalHudNavbar: React.FC<GlobalHudNavbarProps> = ({
  activeTab,
  onNavigate,
  qcSession,
  authUser,
  onLogout,
  onResetDemoData,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const isPortalGroupActive =
    activeTab === 'dashboard' ||
    activeTab === 'scan' ||
    activeTab === 'repository' ||
    activeTab === 'alerts' ||
    activeTab === 'rulebook';

  const hudLinks: Array<{ id: NavTab; label: string; isActive: boolean }> = [
    { id: 'landing', label: 'Overview', isActive: activeTab === 'landing' },
    { id: 'conveyor', label: 'Live Inspector', isActive: activeTab === 'conveyor' },
    { id: 'dataset', label: 'Synthetic Dataset', isActive: activeTab === 'dataset' },
    { id: 'dashboard', label: 'Audit Portal', isActive: isPortalGroupActive },
    { id: 'about', label: 'About Project', isActive: activeTab === 'about' },
  ];

  const activeInspectorName = qcSession?.inspectorName || authUser?.name || null;
  const activeStationLabel = qcSession?.station || null;
  const isOnline = Boolean(qcSession || authUser);

  const handleLinkClick = (tab: NavTab) => {
    onNavigate(tab);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 h-14 bg-[#0B1120]/92 backdrop-blur-md border-b border-slate-800/90 text-slate-100 no-print">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleLinkClick('landing')}
            className="flex items-center gap-2 text-sm sm:text-base font-bold tracking-tight text-slate-50 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-5 h-5 text-[#10B981] shrink-0" />
            <span>LM-PCC Inspector</span>
          </button>
        </div>

        {/* Zone 2: Primary HUD Links with Glowing Laser-Green Active Bar */}
        <nav
          aria-label="Primary HUD Navigation"
          className="hidden md:flex items-center h-full gap-6"
        >
          {hudLinks.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleLinkClick(item.id)}
              className={`relative h-full inline-flex items-center text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                item.isActive
                  ? 'text-[#10B981]'
                  : 'text-slate-300 hover:text-slate-50'
              }`}
            >
              <span>{item.label}</span>
              {item.isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] bg-[#10B981] shadow-[0_0_10px_rgba(16,185,129,0.9)]"
                />
              )}
            </button>
          ))}
        </nav>

        {/* Zone 3: Reset Demo Trigger + QC Station Online Status / QC Login + Logout */}
        <div className="flex items-center justify-end gap-2 shrink-0 min-w-[140px]">
          {onResetDemoData && (
            <button
              type="button"
              onClick={onResetDemoData}
              title="Reset Demo Data to default state"
              aria-label="Reset Demo Data"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700/80 bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-slate-100 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden xl:inline">Reset Demo Data</span>
            </button>
          )}

          {isOnline && activeInspectorName ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleLinkClick('login')}
                title={
                  activeStationLabel
                    ? `${activeInspectorName} · ${activeStationLabel}`
                    : activeInspectorName
                }
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-emerald-500/40 bg-[#10B981]/10 text-xs font-mono text-emerald-300 hover:bg-[#10B981]/20 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.9)] shrink-0"
                />
                <span className="font-bold">QC Station Online</span>
                <span className="hidden xl:inline text-slate-300 truncate max-w-[140px]">
                  · {activeInspectorName}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  setMobileOpen(false);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 text-rose-400" />
                <span>Logout</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => handleLinkClick('login')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'login'
                  ? 'bg-[#10B981] text-[#0B1120]'
                  : 'bg-[#10B981] hover:bg-emerald-400 text-[#0B1120]'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>QC Login</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle HUD menu"
            className="md:hidden p-1.5 rounded border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer shrink-0"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile HUD Navigation Drawer */}
      {mobileOpen && (
        <div className="md:hidden bg-[#0B1120] border-b border-slate-800 px-4 py-3 space-y-1.5">
          {hudLinks.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleLinkClick(item.id)}
              className={`w-full text-left px-3 py-2 rounded-md text-xs font-semibold flex items-center justify-between cursor-pointer ${
                item.isActive
                  ? 'bg-[#10B981]/15 text-[#10B981] border border-emerald-500/40'
                  : 'text-slate-300 hover:bg-slate-900'
              }`}
            >
              <span>{item.label}</span>
              {item.isActive && <span className="font-mono text-[10px]">ACTIVE</span>}
            </button>
          ))}
          {onResetDemoData && (
            <button
              type="button"
              onClick={() => {
                onResetDemoData();
                setMobileOpen(false);
              }}
              className="w-full text-left px-3 py-2 rounded-md text-xs font-semibold flex items-center gap-2 text-cyan-300 hover:bg-slate-900 border border-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Demo Data</span>
            </button>
          )}
        </div>
      )}
    </header>
  );
};

export interface WorkspaceShellProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  userRole: 'inspector' | 'brand' | 'controller';
  setUserRole: (role: 'inspector' | 'brand' | 'controller') => void;
  unresolvedAlertsCount: number;
  conveyorAddonEnabled: boolean;
  setConveyorAddonEnabled: (enabled: boolean) => void;
  jurisdictionFilter: string;
  setJurisdictionFilter: (circle: string) => void;
  rulesVersion?: string;
  onQuickScan: () => void;
  authUser?: {
    id: string;
    name: string;
    email: string;
    role: 'inspector' | 'brand' | 'controller';
    designation: string;
  } | null;
  onOpenAuthModal?: () => void;
  onSignOut?: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  isAddon?: boolean;
}> = [
  {
    id: 'dashboard',
    label: 'Enforcement Dashboard',
    shortLabel: 'Dashboard',
    icon: LayoutDashboard,
  },
  {
    id: 'scan',
    label: 'Label & Product Scanner',
    shortLabel: 'Scanner',
    icon: ScanLine,
  },
  {
    id: 'repository',
    label: 'Inspection Registry',
    shortLabel: 'Registry',
    icon: Database,
  },
  {
    id: 'dataset',
    label: 'Dataset',
    shortLabel: 'Dataset',
    icon: FileSpreadsheet,
  },
  {
    id: 'alerts',
    label: 'Authority Alerts',
    shortLabel: 'Alerts',
    icon: BellRing,
  },
  {
    id: 'rulebook',
    label: 'Statutory Rulebook & Docs',
    shortLabel: 'Rulebook',
    icon: BookOpen,
  },
  {
    id: 'conveyor',
    label: 'Assembly Line AI',
    shortLabel: 'Conveyor AI',
    icon: Cpu,
    isAddon: true,
  },
];

const TAB_DESCRIPTIONS: Record<NavTab, { title: string; subtitle: string }> = {
  landing: {
    title: 'Smart Metrology & Conveyor Vision',
    subtitle: 'Legal Metrology Act, 2009 · LMPCR 2011',
  },
  login: {
    title: 'QC Station Terminal Access',
    subtitle: 'Authorized Inspector & Assembly Line Station Sign-In',
  },
  about: {
    title: 'About Project & Regulatory Architecture',
    subtitle: 'Automated Vision + QR Signal Flow under LMPCR 2011',
  },
  dashboard: {
    title: 'Enforcement & Compliance Overview',
    subtitle: 'Department of Consumer Affairs · Legal Metrology Act, 2009',
  },
  scan: {
    title: 'Label, Formulation & GS1 Barcode Workbench',
    subtitle: 'Rule 6 / Rule 12 Declaration Audit, Font Diagnostics & GS1 Verification',
  },
  repository: {
    title: 'Scanned Products & Inspection Registry',
    subtitle: 'Searchable Enforcement Archive · CSV & Statutory Audit Export',
  },
  dataset: {
    title: 'Compliance Dataset & Synthetic Test Bench',
    subtitle: 'Synthetic Legal Metrology Packaged Commodities Dataset (v1.0) · Live Ground-Truth Source',
  },
  alerts: {
    title: 'Authority Violation Alerts & Escalation Log',
    subtitle: 'Section 18 / Section 36 Notice Dispatch & Section 48 Compounding',
  },
  rulebook: {
    title: 'Statutory Rulebook (LMPCR 2011) & Architecture',
    subtitle: 'Live Regulatory Dataset, Font Schedules, Penalties & Pipeline Docs',
  },
  conveyor: {
    title: 'Assembly Line AI & Conveyor Automation',
    subtitle: 'Optional Factory Add-On · Live Gantry Optical Watchdog & PLC Actuators',
  },
};

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeTab,
  setActiveTab,
  userRole,
  setUserRole,
  unresolvedAlertsCount,
  conveyorAddonEnabled,
  setConveyorAddonEnabled,
  jurisdictionFilter,
  setJurisdictionFilter,
  rulesVersion = 'LMPCR-2011.2026.1',
  onQuickScan,
  authUser,
  onOpenAuthModal,
  onSignOut,
  children,
}) => {
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeMeta = TAB_DESCRIPTIONS[activeTab];

  const handleNavSelect = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const renderRailContent = (isMobile = false) => {
    const compact = !isMobile && railCollapsed;

    return (
      <div className="flex flex-col h-full bg-[#FFFFFF] border-r border-[#E2DFD7] text-[#16181D]">
        {/* Brand Identity & Collapse Trigger */}
        <div
          className={`h-14 border-b border-[#E2DFD7] flex items-center shrink-0 ${
            compact ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-[#1B3B6F] flex items-center justify-center text-white shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            {!compact && (
              <div className="min-w-0">
                <div className="text-xs font-bold tracking-tight text-[#16181D] truncate">
                  Audit Workspace
                </div>
                <div className="text-[10px] font-mono text-[#5A606A] truncate">
                  LMPCR 2011 · GOI
                </div>
              </div>
            )}
          </div>

          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-1.5 rounded-md text-[#5A606A] hover:text-[#16181D] hover:bg-[#F7F6F2] cursor-pointer"
              aria-label="Close navigation drawer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            !compact && (
              <button
                type="button"
                onClick={() => setRailCollapsed(true)}
                className="p-1.5 rounded-md text-[#5A606A] hover:text-[#16181D] hover:bg-[#F7F6F2] cursor-pointer"
                title="Collapse navigation rail"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {/* Expand button when collapsed */}
        {compact && (
          <div className="flex justify-center py-2 border-b border-[#E2DFD7]">
            <button
              type="button"
              onClick={() => setRailCollapsed(false)}
              className="p-1.5 rounded-md text-[#5A606A] hover:text-[#16181D] hover:bg-[#F7F6F2] cursor-pointer"
              title="Expand navigation rail"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Primary Workspace Links */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-1">
          {!compact && (
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Compliance Modules
            </div>
          )}

          {NAV_ITEMS.filter((i) => !i.isAddon).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavSelect(item.id)}
                title={compact ? item.label : undefined}
                className={`w-full flex items-center gap-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer relative ${
                  compact ? 'justify-center px-2 py-2.5' : 'px-3 py-2.5'
                } ${
                  isActive
                    ? 'bg-[#1B3B6F] text-white font-semibold'
                    : 'text-[#16181D] hover:bg-[#F7F6F2]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive
                      ? 'text-white'
                      : item.id === 'alerts'
                      ? 'text-[#B91C1C]'
                      : 'text-[#5A606A]'
                  }`}
                />
                {!compact && <span className="truncate flex-1 text-left">{item.label}</span>}
                {item.id === 'alerts' && unresolvedAlertsCount > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      compact
                        ? 'absolute top-1 right-1 px-1 py-0 text-[9px] bg-[#B91C1C] text-white'
                        : isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]'
                    }`}
                  >
                    {unresolvedAlertsCount}
                  </span>
                )}
              </button>
            );
          })}

          <div className="my-3 border-t border-[#E2DFD7]" />

          {!compact && (
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#5A606A]">
              Optional Factory Add-On
            </div>
          )}

          {NAV_ITEMS.filter((i) => i.isAddon).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavSelect(item.id)}
                title={compact ? item.label : undefined}
                className={`w-full flex items-center gap-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  compact ? 'justify-center px-2 py-2.5' : 'px-3 py-2.5'
                } ${
                  isActive
                    ? 'bg-[#1B3B6F] text-white font-semibold'
                    : 'text-[#16181D] hover:bg-[#F7F6F2]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive
                      ? 'text-white'
                      : conveyorAddonEnabled
                      ? 'text-[#15803D]'
                      : 'text-[#5A606A]'
                  }`}
                />
                {!compact && (
                  <>
                    <span className="truncate flex-1 text-left">{item.label}</span>
                    <span
                      className={`font-mono text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                        isActive
                          ? 'bg-white/20 text-white border-white/30'
                          : conveyorAddonEnabled
                          ? 'bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]'
                          : 'bg-[#F7F6F2] text-[#5A606A] border-[#E2DFD7]'
                      }`}
                    >
                      {conveyorAddonEnabled ? 'ON' : 'ADD-ON'}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Mode Switch & Active Ruleset Citation */}
        <div className={`border-t border-[#E2DFD7] p-3 space-y-2.5 shrink-0 ${compact ? 'px-2' : ''}`}>
          <button
            type="button"
            onClick={() => setConveyorAddonEnabled(!conveyorAddonEnabled)}
            role="switch"
            aria-checked={conveyorAddonEnabled}
            title={
              conveyorAddonEnabled
                ? 'Add-On Enabled: Conveyor & Actuator Automation'
                : 'Mode: Standard Compliance Portal'
            }
            className={`w-full flex items-center rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
              compact ? 'justify-center p-2' : 'justify-between px-2.5 py-2 gap-2'
            } ${
              conveyorAddonEnabled
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                : 'bg-[#F7F6F2] border-[#E2DFD7] text-[#5A606A] hover:text-[#16181D]'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Cpu className="w-3.5 h-3.5 shrink-0" />
              {!compact && (
                <span className="truncate text-left leading-tight">
                  {conveyorAddonEnabled ? 'Add-On: Conveyor ON' : 'Standard Portal Mode'}
                </span>
              )}
            </span>
            {!compact && (
              <span
                className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 shrink-0 transition-colors ${
                  conveyorAddonEnabled ? 'bg-[#15803D]' : 'bg-[#C7C3B9]'
                }`}
              >
                <span
                  className={`h-3 w-3 rounded-full bg-white transition-transform ${
                    conveyorAddonEnabled ? 'translate-x-3' : 'translate-x-0'
                  }`}
                />
              </span>
            )}
          </button>

          {!compact && (
            <div className="px-1 flex items-center justify-between text-[10px] font-mono tabular-nums text-[#5A606A]">
              <span>RULESET</span>
              <span className="font-semibold text-[#16181D]">{rulesVersion}</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-[#F7F6F2] text-[#16181D] flex font-sans">
      {/* Persistent Desktop Left Navigation Rail */}
      <aside
        className={`hidden md:block shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] transition-all duration-200 no-print ${
          railCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        {renderRailContent(false)}
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex no-print">
          <div
            className="fixed inset-0 bg-[#16181D]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[85vw] h-full shadow-xl">
            {renderRailContent(true)}
          </div>
        </div>
      )}

      {/* Right Workspace Column (Toolbar + Scrollable Main + Footer) */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Contextual Workspace Sub-Bar (non-sticky so GlobalHudNavbar remains primary single sticky header) */}
        <div className="bg-[#FFFFFF] border-b border-[#E2DFD7] px-4 sm:px-6 py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 rounded-md border border-[#E2DFD7] text-[#16181D] hover:bg-[#F7F6F2] cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-[#16181D] tracking-tight truncate">
                {activeMeta.title}
              </h1>
              <p className="text-[11px] text-[#5A606A] hidden sm:block truncate">
                {activeMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2 shrink-0 max-w-full">
            {/* Jurisdiction / Circle Filter */}
            <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E2DFD7] bg-[#F7F6F2] text-xs">
              <MapPin className="w-3.5 h-3.5 text-[#5A606A] shrink-0" />
              <select
                value={jurisdictionFilter}
                onChange={(e) => setJurisdictionFilter(e.target.value)}
                aria-label="Filter by Enforcement Jurisdiction Circle"
                className="bg-transparent text-xs font-medium text-[#16181D] focus:outline-none cursor-pointer pr-1"
              >
                <option value="ALL">All Enforcement Circles</option>
                <option value="Delhi">New Delhi Central</option>
                <option value="Maharashtra">Mumbai / Maharashtra</option>
                <option value="Karnataka">Bengaluru / Karnataka</option>
                <option value="Madhya Pradesh">Indore / Madhya Pradesh</option>
                <option value="Rajasthan">Jaipur / Rajasthan</option>
                <option value="Uttarakhand">Dehradun / Uttarakhand</option>
              </select>
            </div>

            {/* Active Role Switcher */}
            <div className="flex items-center gap-0.5 bg-[#F7F6F2] rounded-md p-0.5 border border-[#E2DFD7] text-xs">
              <span className="text-[#5A606A] px-2 hidden lg:inline-flex items-center gap-1 text-[11px] font-medium">
                <UserCheck className="w-3.5 h-3.5" />
                Role:
              </span>
              <button
                type="button"
                onClick={() => setUserRole('inspector')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  userRole === 'inspector'
                    ? 'bg-[#1B3B6F] text-white'
                    : 'text-[#5A606A] hover:text-[#16181D]'
                }`}
              >
                Inspector
              </button>
              <button
                type="button"
                onClick={() => setUserRole('controller')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  userRole === 'controller'
                    ? 'bg-[#1B3B6F] text-white'
                    : 'text-[#5A606A] hover:text-[#16181D]'
                }`}
              >
                Controller
              </button>
              <button
                type="button"
                onClick={() => setUserRole('brand')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  userRole === 'brand'
                    ? 'bg-[#1B3B6F] text-white'
                    : 'text-[#5A606A] hover:text-[#16181D]'
                }`}
              >
                Brand Audit
              </button>
            </div>

            {/* Live Violation Alert Counter */}
            <button
              type="button"
              onClick={() => setActiveTab('alerts')}
              title="Open Authority Violation Alerts"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                unresolvedAlertsCount > 0
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C] hover:bg-[#FEE2E2]'
                  : 'bg-[#FFFFFF] border-[#E2DFD7] text-[#5A606A] hover:text-[#16181D]'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span className="font-mono tabular-nums font-bold">{unresolvedAlertsCount}</span>
              <span className="hidden sm:inline">Alerts</span>
            </button>

            {!authUser && onOpenAuthModal && (
              <button
                type="button"
                onClick={onOpenAuthModal}
                title="Sign in with server-verified officer credentials"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#E2DFD7] bg-[#FFFFFF] text-[#1B3B6F] text-xs font-semibold hover:bg-[#F7F6F2] cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Officer Auth</span>
              </button>
            )}

            {authUser && onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                title={`Signed in as ${authUser.name} (${authUser.role}).`}
                className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D] text-xs font-semibold hover:bg-[#DCFCE7] cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">{authUser.name}</span>
              </button>
            )}

            {/* Quick Scan Trigger */}
            <button
              type="button"
              onClick={onQuickScan}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1B3B6F] hover:bg-[#152E58] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <ScanLine className="w-3.5 h-3.5" />
              Quick Scan
            </button>
          </div>
        </div>

        {/* Main Workspace Container */}
        <div className="flex-1 flex flex-col min-w-0">{children}</div>
      </div>
    </div>
  );
};
