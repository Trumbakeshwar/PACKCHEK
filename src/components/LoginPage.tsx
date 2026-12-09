import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Lock,
  ScanLine,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  ASSEMBLY_LINE_STATIONS,
  QcStationSession,
} from '../utils/qcSession';
import { safeParseJson } from '../utils/safeFetchJson';

interface LoginPageProps {
  activeSession: QcStationSession | null;
  onLoginSuccess: (
    session: QcStationSession,
    serverUser?: {
      id: string;
      name: string;
      email: string;
      role: 'inspector' | 'brand' | 'controller';
      designation: string;
    } | null
  ) => void;
  onLogout: () => void;
  onGoToDashboard: () => void;
  onGoToLiveInspector: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  activeSession,
  onLoginSuccess,
  onLogout,
  onGoToDashboard,
  onGoToLiveInspector,
}) => {
  const [inspectorIdOrEmail, setInspectorIdOrEmail] = useState('');
  const [passcode, setPasscode] = useState('');
  const [station, setStation] = useState<string>(ASSEMBLY_LINE_STATIONS[0]);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const identifier = inspectorIdOrEmail.trim();
    if (!identifier || !passcode) {
      setError('Enter both an Inspector ID / Email and Security Passcode, or use Demo Quick-Access below.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: identifier, password: passcode }),
      });
      const data = await safeParseJson<Record<string, any>>(res);

      if (res.ok && data?.user) {
        const session: QcStationSession = {
          inspectorId: data.user.id || identifier,
          inspectorName: data.user.name || identifier,
          email: data.user.email || identifier,
          station,
          role: data.user.role || 'inspector',
          mode: 'SERVER_VERIFIED',
          signedInAt: new Date().toISOString(),
        };
        setPasscode('');
        onLoginSuccess(session, data.user);
        return;
      }

      if (res.status === 503) {
        setError(
          'Server JWT authentication is not configured in this preview environment. Click "Quick Access: Demo Metrology Inspector" below to activate the station immediately.'
        );
        return;
      }

      setError(
        data?.error ||
          'Invalid Inspector ID / Email or Passcode. Use server officer credentials or click "Quick Access: Demo Metrology Inspector" for evaluation.'
      );
    } catch {
      setError(
        'Unable to reach authentication server. Use "Quick Access: Demo Metrology Inspector" for offline/demo evaluation.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoQuickLogin = () => {
    setError(null);
    const demoSession: QcStationSession = {
      inspectorId: 'QC-DEMO-01',
      inspectorName: 'Demo Metrology Inspector',
      email: 'demo.inspector@lmpcr.local',
      station,
      role: 'inspector',
      mode: 'DEMO',
      signedInAt: new Date().toISOString(),
    };
    onLoginSuccess(demoSession, null);
  };

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-[#0B1120] text-slate-100 hud-blueprint-grid relative overflow-hidden flex items-center py-10 px-4 sm:px-6 lg:px-8">
      {/* Subtle animated conveyor track ribbon in background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-8 h-6 border-y border-slate-800/70 bg-slate-950/50 overflow-hidden opacity-60"
      >
        <div className="flex items-center gap-12 h-full w-[140%] animate-conveyor-track">
          {Array.from({ length: 28 }).map((_, idx) => (
            <span key={idx} className="w-3 h-full bg-slate-800/80 skew-x-[-24deg] shrink-0" />
          ))}
        </div>
      </div>

      <div className="max-w-5xl w-full mx-auto relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Context Column */}
        <div className="lg:col-span-5 flex flex-col justify-between bg-[#0F172A] border border-slate-800 rounded-xl p-6 space-y-6">
          <div className="space-y-4">
            <div className="text-xs font-mono text-[#10B981] font-semibold">
              Authorized QC Station Terminal
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50 text-balance">
              Legal Metrology Inspection Terminal Access
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Bind your inspector profile and active packaging conveyor station before running live camera audits, dataset cross-verification, and Section 36 violation logging.
            </p>
          </div>

          <div className="space-y-3 border-t border-slate-800 pt-4 text-xs">
            <div className="flex items-start gap-2.5 text-slate-300">
              <ShieldCheck className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-slate-100">Role-Scoped Enforcement</div>
                <div className="text-slate-400">
                  Persists active QC station binding across reloads with instant session sign-out.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-2.5 text-slate-300">
              <ScanLine className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-slate-100">Zero-Friction Demo Evaluation</div>
                <div className="text-slate-400">
                  Faculty and reviewers can bypass credential setup using the Demo Inspector trigger.
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
            <span>LMPCR 2011 · QC AUTH GATE</span>
            <span className="text-[#10B981]">READY</span>
          </div>
        </div>

        {/* Right Terminal Form Card with Optical Corner Reticle Brackets */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="lg:col-span-7 relative bg-[#11192C] border border-slate-800 rounded-xl p-6 sm:p-8 flex flex-col justify-center"
        >
          {/* Animated Corner Reticle Brackets */}
          <span
            aria-hidden="true"
            className="absolute top-3 left-3 w-4 h-4 border-t-2 border-l-2 border-[#10B981]"
          />
          <span
            aria-hidden="true"
            className="absolute top-3 right-3 w-4 h-4 border-t-2 border-r-2 border-[#10B981]"
          />
          <span
            aria-hidden="true"
            className="absolute bottom-3 left-3 w-4 h-4 border-b-2 border-l-2 border-[#10B981]"
          />
          <span
            aria-hidden="true"
            className="absolute bottom-3 right-3 w-4 h-4 border-b-2 border-r-2 border-[#10B981]"
          />

          {activeSession ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
                <div>
                  <div className="text-xs font-mono text-[#10B981] font-bold">
                    QC STATION ONLINE
                  </div>
                  <h2 className="text-xl font-bold text-slate-50 mt-0.5">
                    {activeSession.inspectorName}
                  </h2>
                </div>
                <span className="px-2.5 py-1 rounded border border-emerald-500/40 bg-[#10B981]/10 text-[#10B981] text-xs font-mono font-semibold">
                  {activeSession.mode === 'SERVER_VERIFIED' ? 'VERIFIED SESSION' : 'DEMO STATION'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono bg-[#0B1120] border border-slate-800 rounded-lg p-4">
                <div>
                  <div className="text-slate-400 text-[10px]">INSPECTOR ID</div>
                  <div className="text-slate-100 font-semibold mt-0.5">
                    {activeSession.inspectorId}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 text-[10px]">ACTIVE STATION</div>
                  <div className="text-cyan-300 font-semibold mt-0.5">
                    {activeSession.station}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onGoToLiveInspector}
                  className="px-4 py-2.5 rounded-lg bg-[#10B981] hover:bg-emerald-400 text-[#0B1120] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  Open Live Inspector
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onGoToDashboard}
                  className="px-4 py-2.5 rounded-lg border border-slate-700 bg-[#0F172A] hover:bg-slate-800 text-slate-100 text-xs font-semibold cursor-pointer"
                >
                  Open Audit Portal
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="ml-auto px-3.5 py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold cursor-pointer"
                >
                  Logout Station
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-slate-50">
                  QC Terminal Sign-In
                </h2>
                <p className="text-xs text-slate-400">
                  Authenticate an inspection officer or launch Demo Mode for live project walkthroughs.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg border border-rose-500/50 bg-rose-500/10 text-rose-200 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                <div>
                  <label
                    htmlFor="qc-inspector-id"
                    className="block font-semibold text-slate-200 mb-1.5"
                  >
                    Inspector ID / Email
                  </label>
                  <input
                    id="qc-inspector-id"
                    type="text"
                    value={inspectorIdOrEmail}
                    onChange={(e) => setInspectorIdOrEmail(e.target.value)}
                    placeholder="inspector@lmpcr.gov.in"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-700 bg-[#0B1120] text-slate-100 placeholder:text-slate-500 focus:border-[#10B981] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="qc-passcode"
                    className="block font-semibold text-slate-200 mb-1.5"
                  >
                    Security Passcode
                  </label>
                  <input
                    id="qc-passcode"
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter officer security passcode"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-700 bg-[#0B1120] text-slate-100 placeholder:text-slate-500 focus:border-[#10B981] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="qc-station"
                    className="block font-semibold text-slate-200 mb-1.5"
                  >
                    Assembly Line Station Selector
                  </label>
                  <select
                    id="qc-station"
                    value={station}
                    onChange={(e) => setStation(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-700 bg-[#0B1120] text-slate-100 focus:border-[#10B981] focus:outline-none cursor-pointer"
                  >
                    {ASSEMBLY_LINE_STATIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 rounded-lg bg-slate-100 hover:bg-white text-[#0B1120] font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Lock className="w-3.5 h-3.5" />
                  {isSubmitting ? 'Verifying Credentials...' : 'Authenticate QC Station'}
                </button>
              </form>

              <div className="relative py-1 flex items-center justify-center">
                <div className="border-t border-slate-800 w-full" />
                <span className="bg-[#11192C] px-3 text-[11px] font-mono text-slate-500 shrink-0">
                  OR LIVE PROJECT EVALUATION
                </span>
                <div className="border-t border-slate-800 w-full" />
              </div>

              {/* Prominent Demo Quick-Login Button with Scan-Line Hover Effect */}
              <button
                type="button"
                onClick={handleDemoQuickLogin}
                className="group relative overflow-hidden w-full py-3 px-4 rounded-lg border border-[#10B981]/60 bg-[#10B981]/15 hover:bg-[#10B981]/25 text-[#10B981] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 -left-full w-1/2 bg-gradient-to-r from-transparent via-emerald-300/25 to-transparent skew-x-[-20deg] transition-transform duration-500 group-hover:translate-x-[320%]"
                />
                <UserCheck className="w-4 h-4 relative z-10" />
                <span className="relative z-10">Quick Access: Demo Metrology Inspector</span>
              </button>
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
};
