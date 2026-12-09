/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { GlobalHudNavbar, WorkspaceShell, NavTab } from './components/Navbar';
import { LandingPage } from './components/LandingPage';
import { LoginPage } from './components/LoginPage';
import { AboutPage } from './components/AboutPage';
import { DashboardView } from './components/DashboardView';
import { ScanView } from './components/ScanView';
import { RepositoryView } from './components/RepositoryView';
import { AlertsView } from './components/AlertsView';
import { RulebookView } from './components/RulebookView';
import { AssemblyLineView } from './components/AssemblyLineView';
import { DatasetView } from './components/DatasetView';
import { NoticeModal } from './components/NoticeModal';
import { ReportModal } from './components/ReportModal';
import {
  ActivityEvent,
  DynamicRulesDataset,
  InspectionRecord,
  SyntheticDatasetRecord,
} from './types/metrology';
import { SAMPLE_PACKAGES } from './data/samplePackages';
import { INITIAL_RULES_DATASET } from './data/rulesData';
import { PRELOADED_LEGAL_METROLOGY_DATASET } from './data/legalMetrologyDataset';
import {
  ASSEMBLY_LINE_STATIONS,
  QcStationSession,
  clearQcStationSession,
  loadQcStationSession,
  saveQcStationSession,
} from './utils/qcSession';
import { useToast } from './components/ToastProvider';
import {
  clearAllDemoStorage,
  clearPersistedDataset,
  clearPersistedRulesDataset,
  loadPersistedDataset,
  loadPersistedInspections,
  loadPersistedRulesDataset,
  loadPersistedUserRole,
  savePersistedDataset,
  savePersistedInspections,
  savePersistedRulesDataset,
  savePersistedUserRole,
} from './utils/appPersistence';
import { extractApiErrorMessage, safeParseJson } from './utils/safeFetchJson';

function resolveTabFromPathname(pathname: string): NavTab {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  switch (normalized) {
    case '/':
      return 'landing';
    case '/login':
      return 'login';
    case '/about':
      return 'about';
    case '/inspector':
    case '/conveyor':
      return 'conveyor';
    case '/dataset':
      return 'dataset';
    case '/dashboard':
    case '/portal':
      return 'dashboard';
    case '/scan':
      return 'scan';
    case '/repository':
      return 'repository';
    case '/alerts':
      return 'alerts';
    case '/rulebook':
      return 'rulebook';
    default:
      return 'landing';
  }
}

function tabToPathname(tab: NavTab): string {
  switch (tab) {
    case 'landing':
      return '/';
    case 'login':
      return '/login';
    case 'about':
      return '/about';
    case 'conveyor':
      return '/inspector';
    case 'dataset':
      return '/dataset';
    case 'dashboard':
      return '/dashboard';
    case 'scan':
      return '/scan';
    case 'repository':
      return '/repository';
    case 'alerts':
      return '/alerts';
    case 'rulebook':
      return '/rulebook';
  }
}

function buildInitialActivities(records: InspectionRecord[]): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  records.forEach((insp) => {
    events.push({
      id: `ACT-SCAN-${insp.id}`,
      type: 'SCAN',
      timestamp: insp.inspectionDate,
      inspectionId: insp.id,
      productName: insp.productName,
      brandName: insp.brandName,
      actor: insp.inspectorName,
      title: 'Commodity Label Scanned',
      description:
        insp.violationsCount > 0
          ? `${insp.violationsCount} statutory violation${insp.violationsCount === 1 ? '' : 's'} detected in ${insp.jurisdiction}`
          : `Passed all 8 LMPCR declarations in ${insp.jurisdiction}`,
      verdict: insp.verdict,
      complianceScore: insp.complianceScore,
      fineInr: insp.potentialFineInr,
    });

    if (insp.noticeDetails?.issuedDate) {
      events.push({
        id: `ACT-NOT-${insp.id}`,
        type: 'NOTICE_ISSUED',
        timestamp: insp.noticeDetails.issuedDate,
        inspectionId: insp.id,
        productName: insp.productName,
        brandName: insp.brandName,
        actor: insp.noticeDetails.officerDesignation || insp.inspectorName,
        title: `Statutory Notice ${insp.noticeDetails.noticeNumber} Dispatched`,
        description: `Compliance status updated to NOTICE ISSUED for ${insp.noticeDetails.recipientName}`,
        previousStatus: 'PENDING_REVIEW',
        newStatus: insp.enforcementStatus,
        fineInr: insp.potentialFineInr,
      });
    }
  });

  return events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

function mergeUniqueActivities(incoming: ActivityEvent[], existing: ActivityEvent[]): ActivityEvent[] {
  const seen = new Set<string>();
  const merged: ActivityEvent[] = [];
  for (const evt of [...incoming, ...existing]) {
    if (!evt?.id || seen.has(evt.id)) continue;
    seen.add(evt.id);
    merged.push(evt);
  }
  return merged;
}

export default function App() {
  const { showToast } = useToast();
  const initialTab: NavTab =
    typeof window !== 'undefined' ? resolveTabFromPathname(window.location.pathname) : 'landing';

  const [qcSession, setQcSession] = useState<QcStationSession | null>(() => loadQcStationSession());
  const [activeTab, setActiveTab] = useState<NavTab>(initialTab);
  const [userRole, setUserRole] = useState<'inspector' | 'brand' | 'controller'>(
    () => loadQcStationSession()?.role ?? loadPersistedUserRole() ?? 'inspector'
  );
  const [conveyorAddonEnabled, setConveyorAddonEnabled] = useState<boolean>(
    initialTab === 'conveyor'
  );
  const [jurisdictionFilter, setJurisdictionFilter] = useState<string>('ALL');

  const navigateToTab = useCallback((tab: NavTab) => {
    if (tab === 'conveyor') {
      setConveyorAddonEnabled(true);
    }
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const targetPath = tabToPathname(tab);
      if (window.location.pathname !== targetPath) {
        try {
          window.history.pushState({}, '', targetPath);
        } catch {
          // Ignore sandboxed history errors
        }
      }
      if (tab === 'landing' || tab === 'login' || tab === 'about') {
        try {
          window.scrollTo({ top: 0, behavior: 'auto' });
        } catch {
          // Ignore jsdom scroll errors
        }
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const resolved = resolveTabFromPathname(window.location.pathname);
      if (resolved === 'conveyor') {
        setConveyorAddonEnabled(true);
      }
      setActiveTab(resolved);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Inspections collection (persisted safely in localStorage with default fallback)
  const [inspections, setInspections] = useState<InspectionRecord[]>(
    () => loadPersistedInspections() ?? SAMPLE_PACKAGES.map((s) => s.mockInspection)
  );

  const [activities, setActivities] = useState<ActivityEvent[]>(() =>
    buildInitialActivities(
      loadPersistedInspections() ?? SAMPLE_PACKAGES.map((s) => s.mockInspection)
    )
  );

  const [currentInspection, setCurrentInspection] = useState<InspectionRecord | null>(
    () => (loadPersistedInspections() ?? SAMPLE_PACKAGES.map((s) => s.mockInspection))[0] ?? null
  );

  const [rulesDataset, setRulesDataset] = useState<DynamicRulesDataset>(
    () => loadPersistedRulesDataset() ?? INITIAL_RULES_DATASET
  );
  const [complianceDataset, setComplianceDataset] = useState<SyntheticDatasetRecord[]>(
    () => loadPersistedDataset()?.records ?? PRELOADED_LEGAL_METROLOGY_DATASET
  );
  const [datasetSourceLabel, setDatasetSourceLabel] = useState<string>(
    () => loadPersistedDataset()?.sourceLabel ?? 'Built-in Preloaded (v1.0)'
  );
  const [pendingDatasetSimId, setPendingDatasetSimId] = useState<string | null>(null);

  useEffect(() => {
    savePersistedUserRole(userRole);
  }, [userRole]);

  useEffect(() => {
    savePersistedInspections(inspections);
  }, [inspections]);

  // Modals & server-verified auth session state
  const [noticeModalInspection, setNoticeModalInspection] = useState<InspectionRecord | null>(null);
  const [reportModalInspection, setReportModalInspection] = useState<InspectionRecord | null>(null);
  const [openCameraOnScan, setOpenCameraOnScan] = useState(false);
  const [authUser, setAuthUser] = useState<{
    id: string;
    name: string;
    email: string;
    role: 'inspector' | 'brand' | 'controller';
    designation: string;
  } | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const refreshActivities = async () => {
    try {
      const res = await fetch('/api/activities');
      if (res.ok) {
        const data = await safeParseJson<{ activities?: ActivityEvent[] }>(res);
        if (data?.activities) {
          setActivities(data.activities);
        }
      }
    } catch (err) {
      console.warn('Could not refresh activities from backend:', err);
    }
  };

  // Fetch live inspections, activities, rules & active auth session from backend on mount
  useEffect(() => {
    async function loadData() {
      try {
        const [inspRes, actRes, rulesRes, authRes] = await Promise.all([
          fetch('/api/inspections'),
          fetch('/api/activities'),
          fetch('/api/rules'),
          fetch('/api/auth/me', { credentials: 'include' }),
        ]);
        if (inspRes.ok) {
          const data = await safeParseJson<{ inspections?: InspectionRecord[] }>(inspRes);
          if (data?.inspections && data.inspections.length > 0) {
            setInspections((prev) => {
              const serverIds = new Set(data.inspections!.map((s: InspectionRecord) => s.id));
              const localOnly = prev.filter((p) => !serverIds.has(p.id));
              return [...localOnly, ...data.inspections!];
            });
            if (!currentInspection) {
              setCurrentInspection(data.inspections[0]);
            }
          }
        }
        if (actRes.ok) {
          const actData = await safeParseJson<{ activities?: ActivityEvent[] }>(actRes);
          if (actData?.activities && actData.activities.length > 0) {
            setActivities((prev) => mergeUniqueActivities(actData.activities!, prev));
          }
        }
        if (rulesRes.ok) {
          const rulesData = await safeParseJson<{ rulesDataset?: DynamicRulesDataset }>(rulesRes);
          if (rulesData?.rulesDataset) {
            const localRules = loadPersistedRulesDataset();
            if (!localRules || localRules.syncStatus === 'BASELINE') {
              setRulesDataset(rulesData.rulesDataset);
            }
          }
        }
        if (authRes.ok) {
          const authData = await safeParseJson<{
            authenticated?: boolean;
            user?: {
              id: string;
              name: string;
              email: string;
              role: 'inspector' | 'brand' | 'controller';
              designation: string;
            };
          }>(authRes);
          if (authData?.authenticated && authData.user) {
            setAuthUser(authData.user);
            setUserRole(authData.user.role);
          }
        }
      } catch (err) {
        console.warn('Using local seeded inspections:', err);
      }
    }
    loadData();
  }, []);

  const handleAuthLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: authEmail.trim(), password: authPassword }),
      });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!res.ok) {
        throw new Error(extractApiErrorMessage(res, data, `Authentication failed (HTTP ${res.status})`));
      }
      if (data?.user) {
        setAuthUser(data.user);
        setUserRole(data.user.role);
        const syncedSession: QcStationSession = {
          inspectorId: data.user.id || data.user.email,
          inspectorName: data.user.name,
          email: data.user.email,
          station: qcSession?.station || ASSEMBLY_LINE_STATIONS[0],
          role: data.user.role,
          mode: 'SERVER_VERIFIED',
          signedInAt: new Date().toISOString(),
        };
        saveQcStationSession(syncedSession);
        setQcSession(syncedSession);
        setIsAuthModalOpen(false);
        setAuthPassword('');
        showToast('QC Inspector Logged In', {
          description: `${data.user.name} · Server-verified terminal session active.`,
          variant: 'success',
        });
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Sign-in failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLoginSuccess = (
    session: QcStationSession,
    serverUser?: {
      id: string;
      name: string;
      email: string;
      role: 'inspector' | 'brand' | 'controller';
      designation: string;
    } | null
  ) => {
    saveQcStationSession(session);
    setQcSession(session);
    setUserRole(session.role);
    if (serverUser) {
      setAuthUser(serverUser);
    }
    showToast('QC Inspector Logged In', {
      description: `${session.inspectorName} · ${session.station}`,
      variant: 'success',
    });
    navigateToTab('dashboard');
  };

  const handleSignOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    setAuthUser(null);
    setQcSession(null);
    clearQcStationSession();
    showToast('Signed Out of QC Station', {
      description: 'Active inspector session cleared.',
      variant: 'info',
    });
  };

  const handleResetDemoData = useCallback(() => {
    const seededInspections = SAMPLE_PACKAGES.map((s) => s.mockInspection);
    clearAllDemoStorage();
    clearQcStationSession();
    fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    setAuthUser(null);
    setQcSession(null);
    setUserRole('inspector');
    setJurisdictionFilter('ALL');
    setPendingDatasetSimId(null);
    setComplianceDataset(PRELOADED_LEGAL_METROLOGY_DATASET);
    setDatasetSourceLabel('Built-in Preloaded (v1.0)');
    setInspections(seededInspections);
    setActivities(buildInitialActivities(seededInspections));
    setCurrentInspection(seededInspections[0] ?? null);
    setRulesDataset(INITIAL_RULES_DATASET);
    showToast('Demo Data Restored', {
      description: `Reset dataset (${PRELOADED_LEGAL_METROLOGY_DATASET.length} SKUs), logs, and session to default.`,
      variant: 'info',
    });
  }, [showToast]);

  const handleRulesUpdated = (updated: DynamicRulesDataset, activity?: ActivityEvent) => {
    setRulesDataset(updated);
    if (updated.syncStatus === 'BASELINE') {
      clearPersistedRulesDataset();
    } else {
      savePersistedRulesDataset(updated);
    }
    if (activity) {
      setActivities((prev) => mergeUniqueActivities([activity], prev));
    }
    if (authUser) {
      refreshActivities();
    }
  };

  // When a new scan completes or an inline OCR declaration edit updates an inspection
  const handleScanComplete = (newInspection: InspectionRecord) => {
    setInspections((prev) => {
      const exists = prev.findIndex((i) => i.id === newInspection.id);
      if (exists >= 0) {
        const copy = [...prev];
        copy[exists] = newInspection;
        return copy;
      }
      return [newInspection, ...prev];
    });
    setCurrentInspection(newInspection);
    setActivities((prev) =>
      mergeUniqueActivities(
        [
          {
            id: `ACT-SCAN-${newInspection.id}-${Date.now()}`,
            type: 'SCAN',
            timestamp: newInspection.inspectionDate || new Date().toISOString(),
            inspectionId: newInspection.id,
            productName: newInspection.productName,
            brandName: newInspection.brandName,
            actor: newInspection.inspectorName,
            title:
              newInspection.verdict === 'INCOMPLETE'
                ? 'Commodity Scan Incomplete / Not Verifiable'
                : 'Commodity Label Scanned',
            description:
              newInspection.verdict === 'INCOMPLETE'
                ? `Missing ${newInspection.missingRequiredRules?.length || 1} required declaration(s)`
                : newInspection.violationsCount > 0
                ? `${newInspection.violationsCount} statutory violation${newInspection.violationsCount === 1 ? '' : 's'} detected via optical scan`
                : 'Passed automated LMPCR 2011 compliance verification',
            verdict: newInspection.verdict,
            complianceScore: newInspection.complianceScore,
            fineInr: newInspection.potentialFineInr,
          },
        ],
        prev
      )
    );
    refreshActivities();
  };

  // Update active inspection locally (e.g. inline declaration OCR edit live re-validation)
  const handleInspectionInlineUpdate = (updated: InspectionRecord) => {
    setCurrentInspection(updated);
    setInspections((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
  };

  // Sync a conveyor inspection (auto-report, Save to Repo, or Escalate to Authority Alerts) without altering active tab
  const handleSyncConveyorInspection = (
    inspection: InspectionRecord,
    activity?: ActivityEvent
  ) => {
    setInspections((prev) => {
      const idx = prev.findIndex((i) => i.id === inspection.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = inspection;
        return copy;
      }
      return [inspection, ...prev];
    });
    if (activity) {
      setActivities((prev) => {
        const exists = prev.some((a) => a.id === activity.id);
        return exists ? prev : [activity, ...prev];
      });
    } else if (authUser) {
      refreshActivities();
    }
  };

  // When notice is issued
  const handleNoticeIssued = (updated: InspectionRecord) => {
    const prevRecord = inspections.find((i) => i.id === updated.id);
    setInspections((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
    if (currentInspection?.id === updated.id) {
      setCurrentInspection(updated);
    }
    if (updated.noticeDetails && prevRecord?.enforcementStatus !== 'NOTICE_ISSUED') {
      setActivities((prev) => [
        {
          id: `ACT-NOT-${updated.id}-${Date.now()}`,
          type: 'NOTICE_ISSUED',
          timestamp: updated.noticeDetails!.issuedDate || new Date().toISOString(),
          inspectionId: updated.id,
          productName: updated.productName,
          brandName: updated.brandName,
          actor: updated.noticeDetails!.officerDesignation || updated.inspectorName,
          title: `Statutory Notice ${updated.noticeDetails!.noticeNumber} Dispatched`,
          description: `Compliance status updated to NOTICE ISSUED for ${updated.noticeDetails!.recipientName}`,
          previousStatus: prevRecord?.enforcementStatus || 'PENDING_REVIEW',
          newStatus: updated.enforcementStatus,
          fineInr: updated.potentialFineInr,
        },
        ...prev,
      ]);
    }
    refreshActivities();
  };

  // When status is changed
  const handleUpdateStatus = async (id: string, newStatus: InspectionRecord['enforcementStatus']) => {
    try {
      const res = await fetch(`/api/inspections/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ enforcementStatus: newStatus }),
      });
      if (res.status === 401 || res.status === 403) {
        const errData = await safeParseJson<Record<string, any>>(res);
        setAuthError(errData?.error || 'Officer sign-in required to update enforcement status.');
        setIsAuthModalOpen(true);
        return;
      }
      if (res.ok) {
        const data = await safeParseJson<{ inspection?: InspectionRecord; activity?: ActivityEvent }>(res);
        const updatedInsp = data?.inspection;
        const updatedAct = data?.activity;
        if (updatedInsp) {
          setInspections((prev) => prev.map((i) => (i.id === id ? updatedInsp : i)));
          if (currentInspection?.id === id) {
            setCurrentInspection(updatedInsp);
          }
          if (updatedAct) {
            setActivities((prev) => [updatedAct, ...prev]);
          } else {
            refreshActivities();
          }
        }
      }
    } catch (e) {
      console.error('Failed to update status:', e);
    }
  };

  const filteredInspections = useMemo(() => {
    if (jurisdictionFilter === 'ALL') return inspections;
    const match = inspections.filter((i) =>
      i.jurisdiction.toLowerCase().includes(jurisdictionFilter.toLowerCase())
    );
    return match.length > 0 ? match : inspections;
  }, [inspections, jurisdictionFilter]);

  const unresolvedAlertsCount = inspections.filter(
    (i) =>
      (i.verdict === 'SERIOUS_VIOLATION' || i.verdict === 'MINOR_NON_COMPLIANCE') &&
      i.enforcementStatus === 'PENDING_REVIEW'
  ).length;

  const isHudPage = activeTab === 'landing' || activeTab === 'login' || activeTab === 'about';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen overflow-x-clip flex flex-col">
        <GlobalHudNavbar
          activeTab={activeTab}
          onNavigate={navigateToTab}
          qcSession={qcSession}
          authUser={authUser}
          onLogout={handleSignOut}
          onResetDemoData={handleResetDemoData}
        />

        {isHudPage ? (
          <motion.div
            key={`hud-${activeTab}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#0B1120] text-slate-100 flex flex-col flex-1 min-h-[calc(100vh-3.5rem)]"
          >
            <div className="flex-1">
              {activeTab === 'landing' && (
                <LandingPage
                  onStartLiveInspection={() => navigateToTab('conveyor')}
                  onInspectDataset={() => navigateToTab('dataset')}
                  onOpenAbout={() => navigateToTab('about')}
                  totalDatasetSkus={complianceDataset.length}
                />
              )}

              {activeTab === 'login' && (
                <LoginPage
                  activeSession={qcSession}
                  onLoginSuccess={handleLoginSuccess}
                  onLogout={handleSignOut}
                  onGoToDashboard={() => navigateToTab('dashboard')}
                  onGoToLiveInspector={() => navigateToTab('conveyor')}
                />
              )}

              {activeTab === 'about' && (
                <AboutPage
                  onOpenLiveInspector={() => navigateToTab('conveyor')}
                  onOpenDataset={() => navigateToTab('dataset')}
                />
              )}
            </div>

            <footer className="bg-[#080D1A] border-t border-slate-800/90 text-slate-400 py-4 px-4 sm:px-6 lg:px-8 text-xs no-print">
              <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-200">
                    Legal Metrology Compliance System (LM-PCC)
                  </span>
                  <span>·</span>
                  <span>Legal Metrology (Packaged Commodities) Rules, 2011</span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-400">
                  Smart Metrology &amp; Conveyor Vision · Ruleset {rulesDataset.version}
                </div>
              </div>
            </footer>
          </motion.div>
        ) : (
          <motion.div
            key="workspace-shell"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 flex flex-col"
          >
            <WorkspaceShell
              activeTab={activeTab}
              setActiveTab={navigateToTab}
              userRole={userRole}
              setUserRole={setUserRole}
              unresolvedAlertsCount={unresolvedAlertsCount}
              conveyorAddonEnabled={conveyorAddonEnabled}
              setConveyorAddonEnabled={setConveyorAddonEnabled}
              jurisdictionFilter={jurisdictionFilter}
              setJurisdictionFilter={setJurisdictionFilter}
              rulesVersion={rulesDataset.version}
              authUser={authUser}
              onOpenAuthModal={() => {
                setAuthError(null);
                setIsAuthModalOpen(true);
              }}
              onSignOut={handleSignOut}
              onQuickScan={() => {
                setOpenCameraOnScan(false);
                navigateToTab('scan');
              }}
            >
              {/* Main Content Area */}
              <main
                className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 ${
                  reportModalInspection || noticeModalInspection ? 'no-print' : ''
                }`}
              >
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                >
                {activeTab === 'dashboard' && (
                  <DashboardView
                    inspections={filteredInspections}
                    activities={activities}
                    onOpenScan={() => {
                      setOpenCameraOnScan(false);
                      navigateToTab('scan');
                    }}
                    onOpenCamera={() => {
                      setOpenCameraOnScan(true);
                      navigateToTab('scan');
                    }}
                    onSelectInspection={(insp) => {
                      setCurrentInspection(insp);
                      navigateToTab('scan');
                    }}
                    onOpenAlerts={() => navigateToTab('alerts')}
                    onOpenNoticeModal={(insp) => setNoticeModalInspection(insp)}
                    onOpenReportModal={(insp) => setReportModalInspection(insp)}
                    userRole={userRole}
                    setUserRole={setUserRole}
                  />
                )}

                {activeTab === 'scan' && (
                  <ScanView
                    onScanComplete={handleScanComplete}
                    onInspectionInlineUpdate={handleInspectionInlineUpdate}
                    onOpenNoticeModal={(insp) => setNoticeModalInspection(insp)}
                    onOpenReportModal={(insp) => setReportModalInspection(insp)}
                    currentInspection={currentInspection}
                    setCurrentInspection={setCurrentInspection}
                    userRole={userRole}
                    initialCameraOpen={openCameraOnScan}
                    rulesVersion={rulesDataset.version}
                    rulesDataset={rulesDataset}
                  />
                )}

                {activeTab === 'repository' && (
                  <RepositoryView
                    inspections={filteredInspections}
                    onSelectInspection={(insp) => {
                      setCurrentInspection(insp);
                      navigateToTab('scan');
                    }}
                    onOpenReportModal={(insp) => setReportModalInspection(insp)}
                    onOpenNoticeModal={(insp) => setNoticeModalInspection(insp)}
                    userRole={userRole}
                  />
                )}

                {activeTab === 'dataset' && (
                  <DatasetView
                    dataset={complianceDataset}
                    datasetSourceLabel={datasetSourceLabel}
                    onReplaceDataset={(records, sourceLabel) => {
                      setComplianceDataset(records);
                      setDatasetSourceLabel(sourceLabel);
                      savePersistedDataset(records, sourceLabel);
                    }}
                    onAppendDataset={(records, sourceLabel) => {
                      setComplianceDataset((prev) => {
                        const existingIds = new Set(prev.map((r) => `${r.product_id}:${r.sku_gtin}`));
                        const uniqueAdditions = records.filter(
                          (r) => !existingIds.has(`${r.product_id}:${r.sku_gtin}`)
                        );
                        const merged = [...prev, ...uniqueAdditions];
                        savePersistedDataset(merged, sourceLabel);
                        return merged;
                      });
                      setDatasetSourceLabel(sourceLabel);
                    }}
                    onResetDataset={() => {
                      clearPersistedDataset();
                      setComplianceDataset(PRELOADED_LEGAL_METROLOGY_DATASET);
                      setDatasetSourceLabel('Built-in Preloaded (v1.0)');
                      showToast('Dataset Reset to Default', {
                        description: `Restored ${PRELOADED_LEGAL_METROLOGY_DATASET.length} built-in synthetic SKUs.`,
                        variant: 'info',
                      });
                    }}
                    onSimulateInWebcam={(rec) => {
                      setConveyorAddonEnabled(true);
                      setPendingDatasetSimId(rec.product_id);
                      navigateToTab('conveyor');
                    }}
                  />
                )}

                {activeTab === 'alerts' && (
                  <AlertsView
                    inspections={filteredInspections}
                    onOpenNoticeModal={(insp) => setNoticeModalInspection(insp)}
                    onOpenReportModal={(insp) => setReportModalInspection(insp)}
                    onUpdateStatus={handleUpdateStatus}
                    userRole={userRole}
                  />
                )}

                {activeTab === 'rulebook' && (
                  <RulebookView
                    rulesDataset={rulesDataset}
                    onRulesUpdated={handleRulesUpdated}
                    userRole={userRole}
                    authUser={authUser}
                    onOpenAuthModal={() => {
                      setAuthError(null);
                      setIsAuthModalOpen(true);
                    }}
                  />
                )}

                {activeTab === 'conveyor' && (
                  <AssemblyLineView
                    addonEnabled={conveyorAddonEnabled}
                    setAddonEnabled={setConveyorAddonEnabled}
                    rulesDataset={rulesDataset}
                    onSyncInspectionToApp={handleSyncConveyorInspection}
                    onOpenReportModal={(insp) => setReportModalInspection(insp)}
                    userRole={userRole}
                    complianceDataset={complianceDataset}
                    pendingDatasetSimId={pendingDatasetSimId}
                    onClearPendingDatasetSim={() => setPendingDatasetSimId(null)}
                  />
                )}
              </motion.div>
            </main>

            {/* Footer */}
            <footer className="bg-[#FFFFFF] border-t border-[#E2DFD7] text-[#5A606A] py-4 px-4 sm:px-6 lg:px-8 text-xs no-print">
              <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#16181D]">
                    Legal Metrology Compliance System (LM-PCC)
                  </span>
                  <span>·</span>
                  <span>Legal Metrology (Packaged Commodities) Rules, 2011</span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[#5A606A]">
                  Dept. of Consumer Affairs · Ruleset {rulesDataset.version}
                </div>
              </div>
            </footer>
          </WorkspaceShell>
        </motion.div>
        )}

        {/* Modals */}
      <NoticeModal
        inspection={noticeModalInspection}
        onClose={() => setNoticeModalInspection(null)}
        onNoticeIssued={handleNoticeIssued}
      />

      <ReportModal
        inspection={reportModalInspection}
        rulesDataset={rulesDataset}
        onClose={() => setReportModalInspection(null)}
      />

      {isAuthModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#16181D]/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-lg border border-[#E2DFD7] shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#16181D]">Officer &amp; Auditor Sign-In</h3>
                <p className="text-[11px] text-[#5A606A]">
                  Server-verified JWT session required for statutory notices and rule amendments
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(false)}
                className="text-xs text-[#5A606A] hover:text-[#16181D] cursor-pointer"
              >
                Close
              </button>
            </div>
            {authError && (
              <div className="p-2.5 rounded bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                {authError}
              </div>
            )}
            <form onSubmit={handleAuthLogin} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#16181D] mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="inspector@lmpcr.gov.in"
                  className="w-full px-3 py-2 rounded border border-[#E2DFD7] bg-[#F7F6F2] text-[#16181D]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#16181D] mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded border border-[#E2DFD7] bg-[#F7F6F2] text-[#16181D]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(false)}
                  className="px-3 py-1.5 rounded border border-[#E2DFD7] text-[#5A606A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="px-4 py-1.5 rounded bg-[#1B3B6F] hover:bg-[#152E58] text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isLoggingIn ? 'Signing in...' : 'Sign In'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </MotionConfig>
  );
}
