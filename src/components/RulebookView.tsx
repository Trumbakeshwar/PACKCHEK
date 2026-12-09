import React, { useState } from 'react';
import {
  BookOpen,
  Calculator,
  Scale,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ExternalLink,
  Plus,
  Edit3,
  RotateCcw,
  Globe,
  ShieldAlert,
  AlertCircle,
  Check,
  FileCheck,
} from 'lucide-react';
import {
  ActivityEvent,
  DynamicRulesDataset,
  ProhibitedIngredientRule,
  RuleReference,
} from '../types/metrology';
import { INITIAL_RULES_DATASET } from '../data/rulesData';
import { extractApiErrorMessage, safeParseJson } from '../utils/safeFetchJson';

interface RulebookAuthUser {
  id: string;
  name: string;
  email: string;
  role: 'inspector' | 'brand' | 'controller';
  designation: string;
}

interface RulebookViewProps {
  rulesDataset: DynamicRulesDataset;
  onRulesUpdated: (updated: DynamicRulesDataset, activity?: ActivityEvent) => void;
  userRole: 'inspector' | 'brand' | 'controller';
  authUser?: RulebookAuthUser | null;
  onOpenAuthModal?: () => void;
}

export const RulebookView: React.FC<RulebookViewProps> = ({
  rulesDataset,
  onRulesUpdated,
  userRole,
  authUser = null,
  onOpenAuthModal,
}) => {
  const [calcQuantity, setCalcQuantity] = useState<number>(250);
  const [calcUnit, setCalcUnit] = useState<'g' | 'kg' | 'ml' | 'l'>('g');
  const [calcPackageType, setCalcPackageType] = useState<'printed' | 'moulded'>('printed');
  const [calcPdpArea, setCalcPdpArea] = useState<number>(150);

  // Real-time Govt Sync State
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Live Rule Amendment Editor State
  const [editingRuleCode, setEditingRuleCode] = useState<string | null>(null);
  const [editRuleForm, setEditRuleForm] = useState<Partial<RuleReference>>({});
  const [isSavingAmendment, setIsSavingAmendment] = useState(false);

  // Add Prohibited Ingredient Form State
  const [showAddIngredient, setShowAddIngredient] = useState(false);
  const [newIngredientName, setNewIngredientName] = useState('');
  const [newIngredientKeywords, setNewIngredientKeywords] = useState('');
  const [newIngredientFine, setNewIngredientFine] = useState<number>(50000);
  const [newIngredientReason, setNewIngredientReason] = useState('');
  const [newIngredientStatute, setNewIngredientStatute] = useState(
    'Section 36(2) Legal Metrology Act & FSSAI Live Notification'
  );
  const [newIngredientRemediation, setNewIngredientRemediation] = useState('');

  // Inline Penalty Editor State
  const [editingPenaltyCode, setEditingPenaltyCode] = useState<string | null>(null);
  const [editFirstFine, setEditFirstFine] = useState<number>(25000);
  const [editSecondFine, setEditSecondFine] = useState<number>(50000);

  const canMutateServerRules = authUser?.role === 'controller';
  const canSyncGovtServer = Boolean(
    authUser && (authUser.role === 'inspector' || authUser.role === 'controller')
  );

  // Calculate required font size based on Rule 7 Schedule II (max of Quantity-based and PDP-Area-based)
  const getRequiredFontSize = (
    qty: number,
    unit: string,
    type: 'printed' | 'moulded',
    pdpCm2: number
  ) => {
    let normalizedGrams = qty;
    if (unit === 'kg' || unit === 'l') normalizedGrams = qty * 1000;

    let qtyMin = 1.0;
    if (normalizedGrams <= 50) qtyMin = type === 'printed' ? 1.0 : 2.0;
    else if (normalizedGrams <= 200) qtyMin = type === 'printed' ? 2.0 : 4.0;
    else if (normalizedGrams <= 1000) qtyMin = type === 'printed' ? 4.0 : 6.0;
    else qtyMin = 6.0;

    let areaMin = 1.0;
    if (pdpCm2 <= 50) areaMin = type === 'printed' ? 1.0 : 2.0;
    else if (pdpCm2 <= 100) areaMin = type === 'printed' ? 2.0 : 4.0;
    else if (pdpCm2 <= 500) areaMin = type === 'printed' ? 4.0 : 6.0;
    else areaMin = 6.0;

    return Math.max(qtyMin, areaMin);
  };

  const calculatedMinMm = getRequiredFontSize(calcQuantity, calcUnit, calcPackageType, calcPdpArea);

  const buildLocalAmendmentDataset = (
    mutator: (draft: DynamicRulesDataset, nowIso: string) => string
  ): { updated: DynamicRulesDataset; activity: ActivityEvent } => {
    const nowIso = new Date().toISOString();
    const draft: DynamicRulesDataset = JSON.parse(JSON.stringify(rulesDataset));
    const changeDescription = mutator(draft, nowIso);
    const versionSeq = nowIso.slice(11, 19).replace(/:/g, '');
    draft.version = `LMPCR-2011.AMEND.${nowIso.slice(0, 10).replace(/-/g, '')}-${versionSeq.slice(0, 4)}`;
    draft.lastSyncedAt = nowIso;
    draft.syncStatus = 'MANUAL_AMENDMENT';
    draft.syncAuthorityNote = `Live regulatory amendment active in Demo Sandbox: ${changeDescription}`;
    const activity: ActivityEvent = {
      id: `ACT-RULES-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type: 'RULES_UPDATED',
      timestamp: nowIso,
      inspectionId: draft.version,
      productName: `Ruleset ${draft.version}`,
      brandName: 'Demo Sandbox Amendment Engine',
      actor: userRole === 'controller' ? 'State Controller (Demo)' : 'Legal Metrology Officer (Demo)',
      title: 'Live Government Rule Amendment Applied (Demo Sandbox)',
      description: changeDescription,
    };
    return { updated: draft, activity };
  };

  const handleLiveGovtSync = async () => {
    setSyncError(null);
    setSyncMessage(null);
    if (!canSyncGovtServer) {
      setSyncError(
        authUser
          ? 'Live Government Gazette grounding requires Inspector or Controller privileges.'
          : 'Officer sign-in required for live Government Gazette search grounding. Click "Officer Sign-In" to authenticate.'
      );
      if (!authUser) onOpenAuthModal?.();
      return;
    }

    setIsSyncing(true);
    try {
      const res = await fetch('/api/rules/sync', { method: 'POST', credentials: 'include' });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!res.ok || !data) {
        throw new Error(extractApiErrorMessage(res, data, `Server responded with ${res.status}`));
      }
      if (data.rulesDataset) {
        onRulesUpdated(data.rulesDataset, data.activity);
        setSyncMessage(
          `Synchronized live with Government of India sources (${data.rulesDataset.version}). ${
            data.appliedChangesCount || 0
          } notification updates processed.`
        );
      }
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to sync with Government Gazette search grounding.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleResetBaseline = async () => {
    setSyncError(null);
    setSyncMessage(null);
    if (authUser && !canMutateServerRules) {
      setSyncError('Server ruleset baseline reset requires Controller role credentials.');
      return;
    }

    if (!canMutateServerRules) {
      const baseline: DynamicRulesDataset = JSON.parse(JSON.stringify(INITIAL_RULES_DATASET));
      const nowIso = new Date().toISOString();
      const activity: ActivityEvent = {
        id: `ACT-RULES-RST-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: 'RULES_UPDATED',
        timestamp: nowIso,
        inspectionId: baseline.version,
        productName: `Ruleset ${baseline.version}`,
        brandName: 'Statutory Baseline Restored (Demo)',
        actor: 'Demo Sandbox Administrator',
        title: 'Rules Dataset Restored to Verified 2026 Baseline',
        description: baseline.syncAuthorityNote,
      };
      onRulesUpdated(baseline, activity);
      setSyncMessage('Rules dataset restored to verified 2026 Indian statutory baseline.');
      return;
    }

    try {
      const res = await fetch('/api/rules/reset', { method: 'POST', credentials: 'include' });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!res.ok || !data) {
        throw new Error(extractApiErrorMessage(res, data, `Server responded with ${res.status}`));
      }
      if (data.rulesDataset) {
        onRulesUpdated(data.rulesDataset, data.activity);
        setSyncMessage('Rules dataset restored to verified 2026 Indian statutory baseline.');
      }
    } catch (err: any) {
      setSyncError(err?.message || 'Could not reset rules dataset.');
    }
  };

  const startEditRule = (rule: RuleReference) => {
    setEditingRuleCode(rule.code);
    setEditRuleForm({
      title: rule.title,
      description: rule.description,
      amendmentReference: rule.amendmentReference,
      effectiveDate: rule.effectiveDate,
      penaltyProvision: rule.penaltyProvision,
    });
  };

  const handleSaveRuleAmendment = async () => {
    if (!editingRuleCode) return;
    setSyncError(null);
    setSyncMessage(null);

    if (authUser && !canMutateServerRules) {
      setSyncError('Server rule amendments require Controller sign-in.');
      return;
    }

    if (!canMutateServerRules) {
      const { updated, activity } = buildLocalAmendmentDataset((draft, nowIso) => {
        const idx = draft.rules.findIndex((r) => r.code === editingRuleCode);
        if (idx >= 0) {
          draft.rules[idx] = {
            ...draft.rules[idx],
            ...editRuleForm,
            lastUpdated: nowIso,
            isAmendedRecently: true,
          };
          return `Amended ${draft.rules[idx].code} (${draft.rules[idx].amendmentReference})`;
        }
        return `Amended ${editingRuleCode}`;
      });
      onRulesUpdated(updated, activity);
      setEditingRuleCode(null);
      setSyncMessage(
        `Amendment applied locally for ${editingRuleCode} (Demo Sandbox). All scans & reports now enforce this rule.`
      );
      return;
    }

    setIsSavingAmendment(true);
    try {
      const res = await fetch('/api/rules/rule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'rule',
          officerName: userRole === 'controller' ? 'State Controller of Legal Metrology' : 'Senior Legal Metrology Officer',
          payload: {
            code: editingRuleCode,
            ...editRuleForm,
          },
        }),
      });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!res.ok || !data) throw new Error(extractApiErrorMessage(res, data, 'Failed to update rule.'));
      onRulesUpdated(data.rulesDataset, data.activity);
      setEditingRuleCode(null);
      setSyncMessage(`Live amendment enacted for ${editingRuleCode}. All scans & reports now enforce this rule immediately.`);
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to save rule amendment.');
    } finally {
      setIsSavingAmendment(false);
    }
  };

  const handleAddProhibitedIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newIngredientName.trim() || !newIngredientKeywords.trim()) return;
    setSyncError(null);
    setSyncMessage(null);

    if (authUser && !canMutateServerRules) {
      setSyncError('Server prohibited ingredient enactments require Controller sign-in.');
      return;
    }

    const keywordsList = newIngredientKeywords
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    const fineVal = Number(newIngredientFine) || 50000;
    const cleanName = newIngredientName.trim();

    if (!canMutateServerRules) {
      const { updated, activity } = buildLocalAmendmentDataset((draft, nowIso) => {
        const newRule: ProhibitedIngredientRule = {
          id: `ING-AMEND-${Date.now()}`,
          name: cleanName,
          keywords: keywordsList,
          category: 'BANNED_SUBSTANCE',
          whyIllegal:
            newIngredientReason.trim() ||
            'Prohibited under latest Government of India food/cosmetic safety notification.',
          statutoryViolation: newIngredientStatute.trim(),
          fineInr: fineVal,
          severity: 'CRITICAL',
          remediationSuggestion:
            newIngredientRemediation.trim() ||
            'Eliminate prohibited additive and reformulate with FSSAI-approved natural extracts.',
          amendmentReference: `Demo Gazette Amendment ${nowIso.slice(0, 10)}`,
          active: true,
        };
        draft.prohibitedIngredients.unshift(newRule);
        return `Enacted prohibited substance rule: ${newRule.name} (Fine ₹${newRule.fineInr.toLocaleString('en-IN')})`;
      });
      onRulesUpdated(updated, activity);
      setShowAddIngredient(false);
      setNewIngredientName('');
      setNewIngredientKeywords('');
      setNewIngredientReason('');
      setNewIngredientRemediation('');
      setSyncMessage(
        `New prohibited substance rule enacted in Demo Sandbox (${cleanName}). Active immediately across scanner & ingredient checker.`
      );
      return;
    }

    setIsSavingAmendment(true);
    try {
      const res = await fetch('/api/rules/rule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'ingredient',
          officerName: 'FSSAI & Legal Metrology Joint Directive',
          payload: {
            name: cleanName,
            keywords: keywordsList,
            fineInr: fineVal,
            whyIllegal:
              newIngredientReason.trim() ||
              'Prohibited under latest Government of India food/cosmetic safety notification.',
            statutoryViolation: newIngredientStatute.trim(),
            remediationSuggestion:
              newIngredientRemediation.trim() ||
              'Eliminate prohibited additive and reformulate with FSSAI-approved natural extracts.',
          },
        }),
      });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!res.ok || !data) throw new Error(extractApiErrorMessage(res, data, 'Failed to enact ingredient rule.'));
      onRulesUpdated(data.rulesDataset, data.activity);
      setShowAddIngredient(false);
      setNewIngredientName('');
      setNewIngredientKeywords('');
      setNewIngredientReason('');
      setNewIngredientRemediation('');
      setSyncMessage(
        `New prohibited substance rule enacted in real time (${cleanName}). Active immediately across scanner & ingredient checker.`
      );
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to enact ingredient ban.');
    } finally {
      setIsSavingAmendment(false);
    }
  };

  const handleToggleIngredientRule = async (id: string, currentActive: boolean) => {
    setSyncError(null);
    setSyncMessage(null);
    if (authUser && !canMutateServerRules) {
      setSyncError('Toggling server prohibited ingredient rules requires Controller sign-in.');
      return;
    }

    if (!canMutateServerRules) {
      const { updated, activity } = buildLocalAmendmentDataset((draft) => {
        const idx = draft.prohibitedIngredients.findIndex((i) => i.id === id);
        if (idx >= 0) {
          draft.prohibitedIngredients[idx] = {
            ...draft.prohibitedIngredients[idx],
            active: !currentActive,
          };
          return `${!currentActive ? 'Enabled' : 'Disabled'} prohibited substance rule: ${draft.prohibitedIngredients[idx].name}`;
        }
        return `Updated prohibited substance ${id}`;
      });
      onRulesUpdated(updated, activity);
      return;
    }

    try {
      const res = await fetch('/api/rules/rule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'ingredient',
          payload: { id, active: !currentActive },
        }),
      });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!res.ok || !data) throw new Error(extractApiErrorMessage(res, data, 'Failed to toggle rule.'));
      if (data.rulesDataset) {
        onRulesUpdated(data.rulesDataset, data.activity);
      }
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to toggle rule.');
    }
  };

  const handleSavePenaltyEdit = async (offenceCode: string) => {
    setSyncError(null);
    setSyncMessage(null);
    if (authUser && !canMutateServerRules) {
      setSyncError('Updating server penalty slabs requires Controller sign-in.');
      return;
    }

    const firstFine = Number(editFirstFine) || 25000;
    const secondFine = Number(editSecondFine) || 50000;

    if (!canMutateServerRules) {
      const { updated, activity } = buildLocalAmendmentDataset((draft) => {
        const idx = draft.penaltySchedule.findIndex((p) => p.offenceCode === offenceCode);
        if (idx >= 0) {
          draft.penaltySchedule[idx] = {
            ...draft.penaltySchedule[idx],
            firstOffenceFineInr: firstFine,
            secondOffenceFineInr: secondFine,
          };
        }
        return `Updated penalty slab ${offenceCode}: 1st Offence ₹${firstFine.toLocaleString('en-IN')}`;
      });
      onRulesUpdated(updated, activity);
      setEditingPenaltyCode(null);
      setSyncMessage(`Updated statutory penalty slab ${offenceCode} in Demo Sandbox. Scanner fines updated.`);
      return;
    }

    setIsSavingAmendment(true);
    try {
      const res = await fetch('/api/rules/rule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'penalty',
          payload: {
            offenceCode,
            firstOffenceFineInr: firstFine,
            secondOffenceFineInr: secondFine,
          },
        }),
      });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!res.ok || !data) throw new Error(extractApiErrorMessage(res, data, 'Failed to update penalty.'));
      onRulesUpdated(data.rulesDataset, data.activity);
      setEditingPenaltyCode(null);
      setSyncMessage(`Updated statutory penalty slab ${offenceCode} in real time.`);
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to save penalty schedule.');
    } finally {
      setIsSavingAmendment(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Regulatory Engine & Real-Time Gazette Sync Banner */}
      <div className="bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono font-bold text-[#1B3B6F] bg-[#F7F6F2] px-2.5 py-0.5 rounded border border-[#E2DFD7]">
                Active Ruleset: {rulesDataset.version}
              </span>
              <span
                className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded border ${
                  rulesDataset.syncStatus === 'SYNCHRONIZED'
                    ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                    : rulesDataset.syncStatus === 'MANUAL_AMENDMENT'
                    ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                    : 'bg-[#F7F6F2] text-[#16181D] border-[#E2DFD7]'
                }`}
              >
                {rulesDataset.syncStatus === 'SYNCHRONIZED'
                  ? '● LIVE GAZETTE SYNCED'
                  : rulesDataset.syncStatus === 'MANUAL_AMENDMENT'
                  ? '● LIVE AMENDMENT ACTIVE'
                  : '● 2026 STATUTORY BASELINE'}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#5A606A]">
                Updated: {new Date(rulesDataset.lastSyncedAt).toLocaleString('en-IN')}
              </span>
            </div>

            <h2 className="text-base sm:text-lg font-bold text-[#16181D] flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#1B3B6F]" />
              Live Indian Legal Metrology, Jan Vishwas 2023 &amp; FSSAI Regulatory Engine
            </h2>
            <p className="text-xs text-[#5A606A]">{rulesDataset.syncAuthorityNote}</p>
            <p className="text-[11px] font-medium text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded px-2.5 py-1 inline-block mt-1">
              Reference Only — Statutory rules, compounding fines, and notice templates require verification against official Government of India Gazette sources.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLiveGovtSync}
              disabled={isSyncing}
              className="px-3.5 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Querying Live Govt. Gazettes...' : 'Sync Latest Govt. Amendments'}
            </button>

            <button
              type="button"
              onClick={handleResetBaseline}
              className="px-3 py-2 bg-white hover:bg-[#F7F6F2] text-[#16181D] border border-[#E2DFD7] rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Baseline
            </button>
          </div>
        </div>

        {syncMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{syncMessage}</span>
          </div>
        )}

        {syncError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{syncError}</span>
          </div>
        )}

        {/* Grounded Web Sources */}
        {rulesDataset.groundingSources && rulesDataset.groundingSources.length > 0 && (
          <div className="pt-3 border-t border-slate-100">
            <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5 mb-2">
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              Verified Official &amp; Grounded Statutory Sources:
            </span>
            <div className="flex flex-wrap gap-2">
              {rulesDataset.groundingSources.map((src, i) => (
                <a
                  key={i}
                  href={src.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11px] text-blue-700 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded border border-blue-200 transition-colors"
                >
                  <span className="truncate max-w-[260px]">{src.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Latest Enacted Amendments & Gazette Notifications Timeline */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileCheck className="w-4 h-4 text-emerald-600" />
              Latest Enacted Statutory Amendments &amp; Government Circulars (2022–2026)
            </h3>
            <p className="text-xs text-slate-500">
              All inspections and compliance audit reports automatically apply these active notifications
            </p>
          </div>
          <span className="font-mono text-[11px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
            {rulesDataset.gazetteNotifications.length} Active Notifications
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {rulesDataset.gazetteNotifications.map((gaz) => (
            <div
              key={gaz.id}
              className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                  {gaz.gazetteNumber}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  Effective: {gaz.effectiveDate}
                </span>
              </div>
              <h4 className="font-bold text-slate-900">{gaz.title}</h4>
              <p className="text-[11px] text-slate-600 leading-relaxed">{gaz.summary}</p>
              <div className="flex flex-wrap items-center justify-between gap-1 pt-1 text-[10px] text-slate-500">
                <span>{gaz.authority}</span>
                {gaz.affectedRules.length > 0 && (
                  <span className="font-mono font-semibold text-slate-700">
                    Affects: {gaz.affectedRules.join(', ')}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Jan Vishwas Act 2023 Updated Penalty & Compounding Schedule */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Scale className="w-4 h-4 text-slate-700" />
              Statutory Penalty &amp; Compounding Schedule (Amended by Jan Vishwas Act, 2023)
            </h3>
            <p className="text-xs text-slate-500">
              Live fine tiers used across automated label scans, notices, and audit dossiers
            </p>
          </div>
          <span className="text-[11px] font-mono font-semibold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded border border-amber-200">
            Real-Time Fine Lookup Active
          </span>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-[11px]">
              <tr>
                <th className="p-2.5">Statutory Provision</th>
                <th className="p-2.5">1st Offence</th>
                <th className="p-2.5">2nd Offence</th>
                <th className="p-2.5">Subsequent / Prosecution &amp; Jan Vishwas 2023 Reform</th>
                {userRole !== 'brand' && <th className="p-2.5 text-right">Live Update</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[11px]">
              {rulesDataset.penaltySchedule.map((p) => {
                const isEditing = editingPenaltyCode === p.offenceCode;
                return (
                  <tr key={p.offenceCode} className="hover:bg-slate-50/70">
                    <td className="p-2.5">
                      <span className="font-bold text-slate-900 block">{p.provision}</span>
                      <span className="text-slate-500 text-[10px]">{p.description}</span>
                    </td>
                    <td className="p-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="number"
                          value={editFirstFine}
                          onChange={(e) => setEditFirstFine(Number(e.target.value))}
                          className="w-24 px-2 py-1 border border-slate-300 rounded text-xs font-mono"
                        />
                      ) : (
                        `₹ ${p.firstOffenceFineInr.toLocaleString('en-IN')}`
                      )}
                    </td>
                    <td className="p-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="number"
                          value={editSecondFine}
                          onChange={(e) => setEditSecondFine(Number(e.target.value))}
                          className="w-24 px-2 py-1 border border-slate-300 rounded text-xs font-mono"
                        />
                      ) : (
                        `₹ ${p.secondOffenceFineInr.toLocaleString('en-IN')}`
                      )}
                    </td>
                    <td className="p-2.5 text-slate-600 max-w-md">
                      <span className="font-semibold text-slate-800 block">{p.subsequentPenalty}</span>
                      <span className="text-[10px] text-teal-800">{p.janVishwasUpdate}</span>
                    </td>
                    {userRole !== 'brand' && (
                      <td className="p-2.5 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleSavePenaltyEdit(p.offenceCode)}
                              disabled={isSavingAmendment}
                              className="px-2 py-1 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPenaltyCode(null)}
                              className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[10px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPenaltyCode(p.offenceCode);
                              setEditFirstFine(p.firstOffenceFineInr);
                              setEditSecondFine(p.secondOffenceFineInr);
                            }}
                            className="text-slate-600 hover:text-slate-900 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            Amend
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Tool: Font Size Calculator */}
      <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-xl p-5 shadow-xs border border-slate-700">
        <div className="flex items-center gap-2 mb-3">
          <Calculator className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-white">
            Rule 7 &amp; Schedule II Interactive PDP Font Height Calculator
          </h3>
        </div>
        <p className="text-xs text-slate-300 max-w-3xl mb-4">
          Under Rule 7 &amp; Schedule II (Tables I &amp; II), mandatory declaration height is governed by whichever statutory threshold (Net Quantity or Principal Display Panel area) requires the larger numeral height.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end bg-slate-950/60 p-4 rounded-lg border border-slate-800">
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Declared Net Qty:
            </label>
            <input
              type="number"
              min="1"
              value={calcQuantity}
              onChange={(e) => setCalcQuantity(Math.max(1, parseFloat(e.target.value) || 1))}
              className="w-full px-3 py-1.5 text-xs rounded bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              SI Metric Unit:
            </label>
            <select
              value={calcUnit}
              onChange={(e) => setCalcUnit(e.target.value as any)}
              className="w-full px-3 py-1.5 text-xs rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="g">Grams (g)</option>
              <option value="kg">Kilograms (kg)</option>
              <option value="ml">Millilitres (ml)</option>
              <option value="l">Litres (L)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              PDP Area (cm²):
            </label>
            <input
              type="number"
              min="10"
              value={calcPdpArea}
              onChange={(e) => setCalcPdpArea(Math.max(10, parseFloat(e.target.value) || 10))}
              className="w-full px-3 py-1.5 text-xs rounded bg-slate-900 border border-slate-700 text-white font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">
              Label Material:
            </label>
            <select
              value={calcPackageType}
              onChange={(e) => setCalcPackageType(e.target.value as any)}
              className="w-full px-3 py-1.5 text-xs rounded bg-slate-900 border border-slate-700 text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="printed">Printed Paper / Foil</option>
              <option value="moulded">Blown / Moulded Container</option>
            </select>
          </div>

          <div className="p-3 bg-emerald-950/80 rounded border border-emerald-800 flex items-center justify-between">
            <span className="text-xs text-emerald-300">Min Height:</span>
            <span className="text-xl font-bold font-mono text-emerald-400">
              {calculatedMinMm.toFixed(1)} mm
            </span>
          </div>
        </div>
      </div>

      {/* Metric Unit Permissibility Matrix (Rule 12) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <h3 className="text-sm font-bold text-slate-900 mb-1">
          Rule 12 Standard SI Metric Unit Representation Matrix (Rule 5 Pack-Size Mandate Omitted)
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Flexible pack quantities are legally permitted post-G.S.R. 779(E) provided Unit Sale Price &amp; strict SI symbols are displayed
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 rounded-lg bg-emerald-50/60 border border-emerald-200 space-y-2">
            <h4 className="font-bold text-emerald-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Permissible Legal Symbols (Mandatory):
            </h4>
            <ul className="space-y-1 text-emerald-950 font-mono text-[11px]">
              <li>✓ Weight: <span className="font-bold">g</span>, <span className="font-bold">kg</span>, <span className="font-bold">mg</span> (lowercase, no period)</li>
              <li>✓ Volume: <span className="font-bold">ml</span>, <span className="font-bold">mL</span>, <span className="font-bold">l</span>, <span className="font-bold">L</span></li>
              <li>✓ Length / Area: <span className="font-bold">m</span>, <span className="font-bold">cm</span>, <span className="font-bold">mm</span>, <span className="font-bold">m²</span></li>
              <li>✓ Count: <span className="font-bold">N</span> or <span className="font-bold">U</span> (e.g. "Net Quantity: 1 N")</li>
            </ul>
          </div>

          <div className="p-3.5 rounded-lg bg-rose-50/60 border border-rose-200 space-y-2">
            <h4 className="font-bold text-rose-900 flex items-center gap-1.5">
              <XCircle className="w-4 h-4 text-rose-600" />
              Prohibited &amp; Illegal Symbols (Section 36(1) Offence):
            </h4>
            <ul className="space-y-1 text-rose-950 font-mono text-[11px]">
              <li>✗ <span className="line-through">gms</span> or <span className="line-through">Gms</span> or <span className="line-through">GM</span> (strictly barred)</li>
              <li>✗ <span className="line-through">Kgs</span> or <span className="line-through">Kg.</span> (plural or punctuation forbidden)</li>
              <li>✗ <span className="line-through">ltrs</span> or <span className="line-through">litres</span> or <span className="line-through">ml.</span></li>
              <li>✗ Non-metric units (e.g. <span className="line-through">lbs</span>, <span className="line-through">oz</span>, <span className="line-through">inches</span>)</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Live Prohibited Ingredients & Chemical Adulterants Statutory Schedule */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600" />
              Live Prohibited Ingredients &amp; Additives Registry ({rulesDataset.prohibitedIngredients.filter((r) => r.active).length} Active Rules)
            </h3>
            <p className="text-xs text-slate-500">
              Any rule added or modified here immediately updates `/api/check-ingredients` and packaging scanner verdicts in real time
            </p>
          </div>
          {userRole !== 'brand' && (
            <button
              type="button"
              onClick={() => setShowAddIngredient(!showAddIngredient)}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {showAddIngredient ? 'Close Form' : 'Enact New Banned Substance Rule'}
            </button>
          )}
        </div>

        {showAddIngredient && (
          <form
            onSubmit={handleAddProhibitedIngredient}
            className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3 text-xs"
          >
            <div className="font-bold text-slate-900">
              Publish Real-Time Prohibited Ingredient / Directive Rule
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Substance / Additive Name *
                </label>
                <input
                  type="text"
                  required
                  value={newIngredientName}
                  onChange={(e) => setNewIngredientName(e.target.value)}
                  placeholder="e.g. Titanium Dioxide (E171) / Coumarin"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Trigger Keywords (comma-separated) *
                </label>
                <input
                  type="text"
                  required
                  value={newIngredientKeywords}
                  onChange={(e) => setNewIngredientKeywords(e.target.value)}
                  placeholder="e.g. titanium dioxide, e171, ins 171"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Statutory Fine (INR) *
                </label>
                <input
                  type="number"
                  required
                  value={newIngredientFine}
                  onChange={(e) => setNewIngredientFine(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Why Illegal (Statutory &amp; Toxicological Ground)
                </label>
                <input
                  type="text"
                  value={newIngredientReason}
                  onChange={(e) => setNewIngredientReason(e.target.value)}
                  placeholder="Cite toxicity, ban notification, or misbranding rationale..."
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Formulation-Only Remediation Suggestion
                </label>
                <input
                  type="text"
                  value={newIngredientRemediation}
                  onChange={(e) => setNewIngredientRemediation(e.target.value)}
                  placeholder="e.g. Substitute with Calcium Carbonate or Rice Starch"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddIngredient(false)}
                className="px-3 py-1.5 text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                onClick={handleAddProhibitedIngredient}
                disabled={isSavingAmendment}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded font-bold cursor-pointer disabled:opacity-50"
              >
                {isSavingAmendment ? 'Enacting...' : 'Publish Rule in Real Time'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {rulesDataset.prohibitedIngredients.map((item) => (
            <div
              key={item.id}
              className={`p-3.5 rounded-lg border space-y-1.5 ${
                item.active
                  ? 'bg-rose-50/60 border-rose-200'
                  : 'bg-slate-50 border-slate-200 opacity-60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="font-bold text-slate-900">{item.name}</h4>
                <span className="font-mono text-[11px] font-extrabold text-rose-700 bg-white px-2 py-0.5 rounded border border-rose-200 shrink-0">
                  ₹ {item.fineInr.toLocaleString('en-IN')}
                </span>
              </div>
              <p className="text-[11px] text-slate-700 leading-relaxed">{item.whyIllegal}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px]">
                <span className="font-mono text-slate-500">{item.amendmentReference}</span>
                {userRole !== 'brand' && (
                  <button
                    type="button"
                    onClick={() => handleToggleIngredientRule(item.id, item.active)}
                    className="font-semibold text-slate-700 hover:text-slate-900 underline cursor-pointer"
                  >
                    {item.active ? 'Disable Rule' : 'Re-Enable Rule'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Detailed Statutory Rules Reference */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-slate-900">
          Mandatory Declarations &amp; Amended Statutory Rules Reference ({rulesDataset.rules.length} Provisions)
        </h3>

        {rulesDataset.rules.map((rule) => {
          const isEditingThis = editingRuleCode === rule.code;
          return (
            <div key={rule.code} className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {rule.code}
                  </span>
                  <h4 className="text-sm font-bold text-slate-900">{rule.title}</h4>
                  {rule.eCommerceApplicable && (
                    <span className="text-[10px] font-mono font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                      E-Commerce Covered
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-slate-500">
                    Effective: {rule.effectiveDate}
                  </span>
                  {userRole !== 'brand' && !isEditingThis && (
                    <button
                      type="button"
                      onClick={() => startEditRule(rule)}
                      className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      Amend Rule
                    </button>
                  )}
                </div>
              </div>

              {isEditingThis ? (
                <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-lg space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Gazette / Amendment Reference
                      </label>
                      <input
                        type="text"
                        value={editRuleForm.amendmentReference || ''}
                        onChange={(e) =>
                          setEditRuleForm({ ...editRuleForm, amendmentReference: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Effective Date
                      </label>
                      <input
                        type="date"
                        value={editRuleForm.effectiveDate || ''}
                        onChange={(e) =>
                          setEditRuleForm({ ...editRuleForm, effectiveDate: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Updated Statutory Rule Description
                    </label>
                    <textarea
                      rows={3}
                      value={editRuleForm.description || ''}
                      onChange={(e) =>
                        setEditRuleForm({ ...editRuleForm, description: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Updated Penalty Provision
                    </label>
                    <input
                      type="text"
                      value={editRuleForm.penaltyProvision || ''}
                      onChange={(e) =>
                        setEditRuleForm({ ...editRuleForm, penaltyProvision: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingRuleCode(null)}
                      className="px-3 py-1.5 text-slate-600 font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveRuleAmendment}
                      disabled={isSavingAmendment}
                      className="px-4 py-1.5 bg-slate-900 text-white rounded font-bold cursor-pointer disabled:opacity-50"
                    >
                      {isSavingAmendment ? 'Publishing...' : 'Enact Live Amendment'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-xs text-slate-600 leading-relaxed">{rule.description}</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-1">
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="font-semibold text-slate-900 block mb-1">
                        Mandatory Legal Requirements:
                      </span>
                      <ul className="list-disc list-inside space-y-0.5 text-slate-600">
                        {rule.mandatoryRequirements.map((m, i) => (
                          <li key={i}>{m}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3 bg-rose-50/50 rounded-lg border border-rose-100">
                      <span className="font-semibold text-rose-900 block mb-1">
                        Common Non-Compliances &amp; Violations:
                      </span>
                      <ul className="list-disc list-inside space-y-0.5 text-rose-700">
                        {rule.commonViolations.map((v, i) => (
                          <li key={i}>{v}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-500 pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        <strong className="text-slate-700">Penalty Provision:</strong> {rule.penaltyProvision}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200 shrink-0">
                      {rule.amendmentReference}
                    </span>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
