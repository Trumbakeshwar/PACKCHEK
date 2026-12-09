import React, { useState } from 'react';
import {
  Skull,
  ShieldAlert,
  Scale,
  FileWarning,
  Flame,
  TrendingDown,
  Sparkles,
  Lightbulb,
  Send,
  ArrowRight,
} from 'lucide-react';
import { DynamicRulesDataset, IngredientAnalysis } from '../types/metrology';
import { INITIAL_RULES_DATASET } from '../data/rulesData';
import { evaluateIngredientsDeterministically } from '../utils/scanEngine';
import { safeParseJson } from '../utils/safeFetchJson';

interface IngredientAuditCardProps {
  analysis: IngredientAnalysis;
  complianceScore: number | null;
  productName?: string;
  category?: string;
  rulesDataset?: DynamicRulesDataset;
}

export const IngredientAuditCard: React.FC<IngredientAuditCardProps> = ({
  analysis: initialAnalysis,
  complianceScore,
  productName = 'Packaged Commodity',
  category = 'General Merchandise',
  rulesDataset = INITIAL_RULES_DATASET,
}) => {
  const [currentAnalysis, setCurrentAnalysis] = useState<IngredientAnalysis>(initialAnalysis);
  const [customInput, setCustomInput] = useState('');
  const [isTestingCustom, setIsTestingCustom] = useState(false);
  const [showTester, setShowTester] = useState(false);

  // Sync if prop updates
  React.useEffect(() => {
    setCurrentAnalysis(initialAnalysis);
  }, [initialAnalysis]);

  // Immediately re-evaluate active declared ingredients when rulesDataset updates (e.g. prohibited ingredient added in rulebook)
  React.useEffect(() => {
    if (
      currentAnalysis.declaredIngredients &&
      currentAnalysis.declaredIngredients.length > 0 &&
      currentAnalysis.ingredientOnlyVerdict !== 'NOT_APPLICABLE'
    ) {
      const recomputed = evaluateIngredientsDeterministically(
        currentAnalysis.declaredIngredients,
        productName,
        category,
        rulesDataset
      );
      setCurrentAnalysis(recomputed);
    }
  }, [rulesDataset?.version, rulesDataset?.prohibitedIngredients?.length]);

  const hasViolations = currentAnalysis.hasIllegalOrBannedIngredient;
  const isNotApplicable = currentAnalysis.ingredientOnlyVerdict === 'NOT_APPLICABLE';
  const isUnverified = currentAnalysis.ingredientOnlyVerdict === 'UNVERIFIED';

  const handleTestCustom = async () => {
    if (!customInput.trim()) return;
    setIsTestingCustom(true);
    const parsedList = customInput
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const res = await fetch('/api/check-ingredients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ingredients: customInput,
          productName,
          category,
          customRuleset: rulesDataset,
        }),
      });
      if (res.ok) {
        const data = await safeParseJson<{ ingredientAnalysis?: IngredientAnalysis }>(res);
        if (data?.ingredientAnalysis) {
          setCurrentAnalysis(data.ingredientAnalysis);
          return;
        }
      }
      // Offline fallback: evaluate locally against active rules
      const offlineEval = evaluateIngredientsDeterministically(
        parsedList,
        productName,
        category,
        rulesDataset
      );
      setCurrentAnalysis(offlineEval);
    } catch {
      // Network unreachable fallback
      const offlineEval = evaluateIngredientsDeterministically(
        parsedList,
        productName,
        category,
        rulesDataset
      );
      setCurrentAnalysis(offlineEval);
    } finally {
      setIsTestingCustom(false);
    }
  };

  return (
    <div
      className={`rounded-xl border p-5 shadow-xs transition-all space-y-4 ${
        hasViolations
          ? 'bg-rose-50/50 border-rose-300 ring-1 ring-rose-200'
          : isNotApplicable
          ? 'bg-slate-50/70 border-slate-200'
          : 'bg-emerald-50/40 border-emerald-200'
      }`}
    >
      {/* Top Banner: Strict Ingredient-Only Legal Determination */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-black/10">
        <div className="flex items-center gap-2.5">
          <div
            className={`p-2.5 rounded-lg ${
              hasViolations
                ? 'bg-rose-600 text-white shadow-sm'
                : isNotApplicable
                ? 'bg-slate-600 text-white'
                : 'bg-emerald-600 text-white'
            }`}
          >
            {hasViolations ? <Skull className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded font-mono ${
                  hasViolations
                    ? 'bg-rose-600 text-white'
                    : isNotApplicable
                    ? 'bg-slate-700 text-white'
                    : isUnverified
                    ? 'bg-amber-700 text-white'
                    : 'bg-emerald-700 text-white'
                }`}
              >
                {hasViolations
                  ? '⚠️ ILLEGAL UNDER LAW (BASED ON INGREDIENTS)'
                  : isNotApplicable
                  ? 'N/A — NON-FOOD COMMODITY (INGREDIENTS NOT APPLICABLE)'
                  : isUnverified
                  ? 'UNVERIFIED — INGREDIENTS NOT EXTRACTED'
                  : '✓ LEGAL INGREDIENT FORMULATION'}
              </span>
              <span className="text-xs text-slate-500 font-mono hidden sm:inline">
                Pure Formulation Analysis
              </span>
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1">
              Ingredient-Based Legality, Penalty & Health Violation Diagnostic
            </h3>
            <p className="text-[11px] text-slate-600">
              Evaluated strictly on declared formulation and chemical purity, independent of packaging labels or font sizing.
            </p>
          </div>
        </div>

        {/* Fine & Score calculated strictly based on ingredients */}
        <div className="flex items-center gap-4 bg-white/95 p-3 rounded-xl border border-black/10 shrink-0 shadow-xs">
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-500 block">
              Ingredient Statutory Fine
            </span>
            <span
              className={`text-lg font-extrabold font-mono ${
                hasViolations ? 'text-rose-600' : 'text-slate-800'
              }`}
            >
              ₹ {currentAnalysis.totalIngredientFineInr.toLocaleString('en-IN')}{' '}
              <span className="text-[10px] text-slate-500 font-sans">INR</span>
            </span>
            <span className="text-[9px] text-slate-400 block font-mono">Sec. 36(2) schedule</span>
          </div>

          <div className="h-8 w-px bg-slate-200" />

          <div>
            <span className="text-[10px] uppercase font-bold text-slate-500 block">
              Ingredient Score
            </span>
            <div className="flex items-baseline gap-1">
              <span
                className={`text-lg font-extrabold font-mono ${
                  isNotApplicable
                    ? 'text-slate-600'
                    : currentAnalysis.ingredientLegalityScore < 50
                    ? 'text-rose-600'
                    : currentAnalysis.ingredientLegalityScore < 80
                    ? 'text-amber-600'
                    : 'text-emerald-700'
                }`}
              >
                {isNotApplicable ? 'N/A' : currentAnalysis.ingredientLegalityScore}
              </span>
              {!isNotApplicable && <span className="text-[10px] text-slate-500 font-mono">/100</span>}
            </div>
            <span className="text-[9px] text-slate-500 block">
              {hasViolations
                ? 'Formulation Penalized'
                : isNotApplicable
                ? 'Non-Food Category'
                : '100% Purity Cleared'}
            </span>
          </div>
        </div>
      </div>

      {/* Primary Statement: "Why It Is Illegal Based On Ingredients" */}
      <div
        className={`p-3.5 rounded-lg border text-xs leading-relaxed ${
          hasViolations
            ? 'bg-rose-100/70 border-rose-300 text-rose-950'
            : isNotApplicable
            ? 'bg-slate-100 border-slate-300 text-slate-800'
            : 'bg-emerald-100/60 border-emerald-300 text-emerald-950'
        }`}
      >
        <span className="font-bold block mb-1 uppercase tracking-wide text-[11px]">
          {hasViolations
            ? '🚨 Why This Product Is Illegal (Based Solely on Ingredients):'
            : isNotApplicable
            ? 'ℹ Non-Food / Non-Consumable Item:'
            : '✓ Ingredient Legality Findings:'}
        </span>
        <p className="font-medium">{currentAnalysis.legalVerdictSummary}</p>

        {!isNotApplicable &&
          (currentAnalysis.fssaiNumber ||
            (currentAnalysis.detectedAllergens && currentAnalysis.detectedAllergens.length > 0) ||
            (currentAnalysis.nutritionHighlights &&
              currentAnalysis.nutritionHighlights.length > 0)) && (
            <div className="mt-2 pt-2 border-t border-black/10 flex flex-wrap items-center gap-2 text-[11px]">
              {currentAnalysis.fssaiNumber && (
                <span className="px-2 py-0.5 rounded bg-white border border-emerald-300 font-mono text-emerald-900">
                  FSSAI Lic: {currentAnalysis.fssaiNumber} (
                  {currentAnalysis.fssaiFormatValid ? '14-digit valid ✓' : 'check format'})
                </span>
              )}
              {currentAnalysis.detectedAllergens && currentAnalysis.detectedAllergens.length > 0 && (
                <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-300 font-medium text-amber-900">
                  Allergens: {currentAnalysis.detectedAllergens.join(', ')}
                </span>
              )}
              {currentAnalysis.nutritionHighlights &&
                currentAnalysis.nutritionHighlights.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-slate-700">
                    Nutrition: {currentAnalysis.nutritionHighlights.slice(0, 4).join(' · ')}
                  </span>
                )}
            </div>
          )}
      </div>

      {/* Flagged Ingredients with Detailed Explanations */}
      {hasViolations && (
        <div className="space-y-3 pt-1">
          <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5 uppercase tracking-wide">
            <Flame className="w-3.5 h-3.5 text-rose-600" />
            Detected Offending Ingredients ({currentAnalysis.flaggedIngredients.length} flagged):
          </h4>

          <div className="space-y-3">
            {currentAnalysis.flaggedIngredients.map((item, idx) => (
              <div
                key={idx}
                className="bg-white rounded-lg p-4 border border-rose-300 shadow-xs space-y-3"
              >
                {/* Header: Name, Severity, and Fine */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-rose-100">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600 shrink-0" />
                    <h5 className="text-xs font-extrabold text-rose-950 font-mono">
                      {item.name}
                    </h5>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800 uppercase font-mono">
                      {item.category.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs shrink-0">
                    <span className="text-[11px] text-slate-500 font-medium">Statutory Fine:</span>
                    <span className="text-rose-700 font-extrabold font-mono text-sm bg-rose-50 px-2.5 py-0.5 rounded border border-rose-200">
                      ₹ {item.fineInr.toLocaleString('en-IN')} INR
                    </span>
                  </div>
                </div>

                {/* Explicit "Why It Is Illegal" Block */}
                <div className="p-3 bg-rose-50/80 rounded-md border border-rose-200 text-xs text-rose-950 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-rose-900">
                    <FileWarning className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Exact Legal & Toxicological Reason Why It Is Illegal:</span>
                  </div>
                  <p className="text-[11px] text-rose-900 pl-5 leading-relaxed font-medium">
                    {item.whyIllegal}
                  </p>
                </div>

                {/* Specific Suggestion on How to Fix and Make Legal */}
                {item.remediationSuggestion && (
                  <div className="p-3 bg-teal-50/80 rounded-md border border-teal-200 text-xs text-teal-950 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-teal-900">
                      <Lightbulb className="w-4 h-4 text-teal-600 shrink-0" />
                      <span>Actionable Suggestion to Make Formulation Legal:</span>
                    </div>
                    <p className="text-[11px] text-teal-900 pl-5 leading-relaxed font-medium">
                      {item.remediationSuggestion}
                    </p>
                  </div>
                )}

                {/* Statutory Reference & Compounding Provision */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                  <span className="flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <strong>Statutory Provision:</strong> {item.statutoryViolation}
                  </span>
                  <span className="font-semibold text-rose-700 flex items-center gap-1 mt-1 sm:mt-0 font-mono">
                    <TrendingDown className="w-3.5 h-3.5" />
                    Score Impact: Deducted due to formulation risk
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Actionable Formulation Suggestions Summary */}
      {currentAnalysis.actionableSuggestions && currentAnalysis.actionableSuggestions.length > 0 && (
        <div className="p-4 bg-white rounded-lg border border-teal-200/80 shadow-xs space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pb-2 border-b border-teal-100">
            <span className="text-xs font-bold text-teal-950 flex items-center gap-1.5 uppercase tracking-wide">
              <Lightbulb className="w-4 h-4 text-teal-600" />
              Statutory Suggestions (Strictly Based on Ingredients — Not Other Criteria):
            </span>
            <span className="text-[10px] text-teal-700 bg-teal-50 px-2 py-0.5 rounded font-mono font-semibold border border-teal-200">
              Formulation-Only Advisory
            </span>
          </div>
          <p className="text-[11px] text-slate-500 italic">
            *Notice: The following remedial suggestions are generated exclusively from chemical formulation and statutory food/cosmetic standards. Packaging font dimensions, label margins, and packer address fields are strictly excluded from this advisory.
          </p>
          <ul className="space-y-2 text-xs text-slate-800 pt-1">
            {currentAnalysis.actionableSuggestions.map((sug, i) => (
              <li key={i} className="flex items-start gap-2.5 bg-teal-50/50 p-2.5 rounded-md border border-teal-100">
                <ArrowRight className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <span className="font-medium text-teal-950 leading-relaxed">{sug}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Declared Ingredients List (Chips) */}
      <div className="pt-2 border-t border-black/10">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-semibold text-slate-600">
            Declared Ingredients Extracted from Packaging:
          </span>
          <button
            onClick={() => setShowTester(!showTester)}
            className="text-[11px] text-emerald-700 hover:text-emerald-800 font-bold underline cursor-pointer"
          >
            {showTester ? 'Hide Ingredient Tester' : '+ Test Any Ingredients List Directly'}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {currentAnalysis.declaredIngredients.length === 0 ? (
            <span className="text-[11px] font-mono text-slate-500">
              {isNotApplicable ? 'N/A (Not a food or consumable item)' : 'None extracted'}
            </span>
          ) : (
            currentAnalysis.declaredIngredients.map((ing, i) => {
            const isFlagged = currentAnalysis.flaggedIngredients.some(
              (f) => ing.toLowerCase().includes(f.name.toLowerCase().slice(0, 8))
            );

            return (
              <span
                key={i}
                className={`text-[11px] font-mono px-2 py-1 rounded border ${
                  isFlagged
                    ? 'bg-rose-100 text-rose-900 border-rose-300 font-bold shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200'
                }`}
              >
                {isFlagged ? '⚠️ ' : ''}
                {ing}
              </span>
            );
          })
          )}
        </div>

        {/* Interactive Custom Ingredients Tester Drawer */}
        {showTester && (
          <div className="mt-3 p-3.5 bg-slate-900 text-white rounded-lg border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Direct Ingredients Legality Tester
              </span>
              <span className="text-[10px] text-slate-400">
                Type or paste ingredients separated by commas
              </span>
            </div>

            <textarea
              rows={2}
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="e.g. Ground Red Chilli, Rhodamine B, Starch  OR  Pure Natural Honey, Inverted Sugar Syrup, HFCS"
              className="w-full p-2 text-xs rounded bg-slate-950 border border-slate-700 text-white font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />

            <div className="flex items-center justify-between">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                <span>Quick samples:</span>
                <button
                  type="button"
                  onClick={() => setCustomInput('Chilli Powder, Rhodamine B, Starch (12%)')}
                  className="text-amber-400 hover:underline cursor-pointer"
                >
                  Rhodamine B
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setCustomInput('Pure Honey, Inverted Sugar Syrup, High Fructose Corn Syrup')}
                  className="text-amber-400 hover:underline cursor-pointer"
                >
                  Invert Honey
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setCustomInput('Ground Turmeric, Lead Chromate, Metanil Yellow, Chalk')}
                  className="text-amber-400 hover:underline cursor-pointer"
                >
                  Lead Turmeric
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setCustomInput('Maida Flour, Yeast, Potassium Bromate, Potassium Iodate')}
                  className="text-amber-400 hover:underline cursor-pointer"
                >
                  Potassium Bromate
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setCustomInput('Wheat Flour, Water, Yeast, Salt, Vegetable Oil')}
                  className="text-emerald-400 hover:underline cursor-pointer"
                >
                  Clean Bread
                </button>
              </div>

              <button
                type="button"
                onClick={handleTestCustom}
                disabled={isTestingCustom || !customInput.trim()}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3 h-3" />
                {isTestingCustom ? 'Auditing...' : 'Evaluate Ingredients Legality'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
