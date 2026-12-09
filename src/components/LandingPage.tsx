import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Camera,
  CheckCircle2,
  Database,
  Pause,
  Play,
  QrCode,
  ScanLine,
  ShieldCheck,
  SkipForward,
  XCircle,
} from 'lucide-react';

interface LandingPageProps {
  onStartLiveInspection: () => void;
  onInspectDataset: () => void;
  onOpenAbout: () => void;
  totalDatasetSkus: number;
}

interface SimulatorCommodity {
  id: string;
  label: string;
  shape: 'box' | 'bottle' | 'carton';
  skuGtin: string;
  mrpCallout: string;
  qtyCallout: string;
  qrCallout: string;
  compliant: boolean;
  defectNote?: string;
}

const SIMULATED_COMMODITIES: SimulatorCommodity[] = [
  {
    id: 'FMCG-BOX',
    label: 'ActiveCare Detergent Box',
    shape: 'box',
    skuGtin: '8901234567890',
    mrpCallout: 'MRP: ₹249.00 (Incl. Taxes) [VERIFIED]',
    qtyCallout: 'Net Qty: 500 g [STANDARD UNIT OK]',
    qrCallout: 'QR Payload: GS1-890123... [MATCHED]',
    compliant: true,
  },
  {
    id: 'COSM-BOTTLE',
    label: 'VedaGlow Serum Bottle',
    shape: 'bottle',
    skuGtin: '8906090223104',
    mrpCallout: 'MRP: ₹549.00 (Incl. Taxes) [VERIFIED]',
    qtyCallout: 'Net Qty: 30 ml [STANDARD UNIT OK]',
    qrCallout: 'QR Payload: GS1-890609... [MATCHED]',
    compliant: true,
  },
  {
    id: 'ELEC-CARTON',
    label: 'SoundCore Earbuds Carton',
    shape: 'carton',
    skuGtin: '8904321800419',
    mrpCallout: 'MRP: ₹2499.00 (Incl. Taxes) [VERIFIED]',
    qtyCallout: 'Net Qty: 1 N [STANDARD UNIT OK]',
    qrCallout: 'QR Payload: GS1-890432... [MATCHED]',
    compliant: true,
  },
  {
    id: 'DEFECT-MASALA',
    label: 'Spice Pouch (Defective Test)',
    shape: 'box',
    skuGtin: '8904123400193',
    mrpCallout: 'MRP: ₹90.00 [USP MISSING]',
    qtyCallout: 'Net Qty: 200 gms. [NON-SI UNIT]',
    qrCallout: 'QR Payload: GS1-890412... [FLAGGED]',
    compliant: false,
    defectNote: 'Rule 12 unit "gms." + Rule 6(1)(da) missing USP',
  },
];

const PIPELINE_STAGES = [
  {
    stage: 'Stage 01',
    title: 'Optical Frame & ROI Lock',
    summary:
      'Continuous webcam frame sampling checks luminance, edge sharpness, glare ratio, and region-of-interest stability before invoking extraction.',
    detail: 'Anti-false-reject debounce holds moving packs for crisp optical clarity.',
  },
  {
    stage: 'Stage 02',
    title: 'Dual QR Matrix & Label OCR',
    summary:
      'Parallel off-thread CLAHE barcode/QR decoding executes alongside structured fine-print OCR extraction for prices, units, dates, and addresses.',
    detail: 'Sub-180ms symbology decode paired with Gemini Vision & local OCR fallback.',
  },
  {
    stage: 'Stage 03',
    title: 'Statutory Rule & Dataset Audit',
    summary:
      'Cross-verifies extracted declarations against Legal Metrology (Packaged Commodities) Rules, 2011 and active registered SKU ground truth.',
    detail: 'Flags MRP tampering, missing tax text, invalid PIN codes, and QR mismatches.',
  },
];

const CHECKLIST_GAUGES = [
  {
    rule: 'Rule 6(1)(e)',
    title: 'Maximum Retail Price (MRP)',
    spec: 'Must declare ₹ value with "Inclusive of all taxes" wording and zero over-stickering.',
    tolerance: 'Zero sticker tampering · Tax text mandatory',
  },
  {
    rule: 'Rule 6(1)(c) & Rule 12',
    title: 'Net Quantity & SI Units',
    spec: 'Standard lowercase SI metric symbols (g, kg, ml, L, N) — prohibits "gms." or "Gms".',
    tolerance: 'Strict SI unit validation',
  },
  {
    rule: 'Rule 6(1)(da)',
    title: 'Unit Sale Price (USP)',
    spec: 'Requires ₹ per g / kg / ml / L / N adjacent to the primary MRP declaration.',
    tolerance: 'G.S.R. 779(E) mandate',
  },
  {
    rule: 'Rule 6(1)(d)',
    title: 'Mfg / Packing & Expiry Date',
    spec: 'Visible Month & Year of manufacture, packing, or import alongside Best Before / Expiry.',
    tolerance: 'MM/YYYY or MMM-YY format',
  },
  {
    rule: 'Rule 6(1)(a)',
    title: 'Manufacturer / Importer Address',
    spec: 'Full registered entity name, complete street/industrial address, and valid 6-digit Indian PIN.',
    tolerance: '6-digit PIN regex check',
  },
  {
    rule: 'Rule 6(1)(f)',
    title: 'Consumer Care Details',
    spec: 'Dedicated grievance officer or care cell phone/toll-free number and valid email address.',
    tolerance: 'Phone + Email dual check',
  },
  {
    rule: 'Rule 6(1)(g)',
    title: 'Country of Origin',
    spec: 'Explicit declaration of origin country required on all imported pre-packaged goods.',
    tolerance: 'Mandatory for imports',
  },
  {
    rule: 'GS1 / Dataset Match',
    title: 'QR-to-Label Ground Truth',
    spec: 'Matches scanned GTIN, QR Digital Link payload, MRP, and net quantity against SKU registry.',
    tolerance: 'Mod-10 checksum verified',
  },
];

function CountUpReadout({
  target,
  prefix = '',
  suffix = '',
}: {
  target: number;
  prefix?: string;
  suffix?: string;
}) {
  const [display, setDisplay] = useState(target);
  const hasAnimatedRef = useRef(false);
  const elRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const node = elRef.current;
    if (!node || hasAnimatedRef.current) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      setDisplay(target);
      hasAnimatedRef.current = true;
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !hasAnimatedRef.current) {
          hasAnimatedRef.current = true;
          const duration = 650;
          const start = performance.now();
          const step = (now: number) => {
            const p = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - p, 3);
            setDisplay(Math.round(eased * target));
            if (p < 1) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
          observer.disconnect();
        }
      },
      { threshold: 0.25 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [target]);

  return (
    <span ref={elRef} className="font-mono tabular-nums">
      {prefix}
      {display}
      {suffix}
    </span>
  );
}

const MILLIMETER_TICKS = Array.from({ length: 49 }, (_, i) => i);

export const LandingPage: React.FC<LandingPageProps> = ({
  onStartLiveInspection,
  onInspectDataset,
  onOpenAbout,
  totalDatasetSkus,
}) => {
  const [simPlaying, setSimPlaying] = useState(true);
  const [itemIndex, setItemIndex] = useState(0);
  const [simPhase, setSimPhase] = useState<'ENTERING' | 'SCANNING' | 'STAMPED' | 'EXITING'>(
    'SCANNING'
  );
  const [selectedGauge, setSelectedGauge] = useState<string>(CHECKLIST_GAUGES[0].rule);

  const activeItem = SIMULATED_COMMODITIES[itemIndex % SIMULATED_COMMODITIES.length];

  useEffect(() => {
    if (!simPlaying) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setSimPhase('STAMPED');
      return;
    }

    const phaseDurations: Record<typeof simPhase, number> = {
      ENTERING: 650,
      SCANNING: 1700,
      STAMPED: 1200,
      EXITING: 550,
    };

    const timer = window.setTimeout(() => {
      if (simPhase === 'ENTERING') setSimPhase('SCANNING');
      else if (simPhase === 'SCANNING') setSimPhase('STAMPED');
      else if (simPhase === 'STAMPED') setSimPhase('EXITING');
      else {
        setItemIndex((prev) => (prev + 1) % SIMULATED_COMMODITIES.length);
        setSimPhase('ENTERING');
      }
    }, phaseDurations[simPhase]);

    return () => window.clearTimeout(timer);
  }, [simPhase, simPlaying]);

  const cycleNextCommodity = () => {
    setItemIndex((prev) => (prev + 1) % SIMULATED_COMMODITIES.length);
    setSimPhase('SCANNING');
  };

  const toggleDefectPreview = () => {
    const defectIdx = SIMULATED_COMMODITIES.findIndex((c) => !c.compliant);
    if (itemIndex === defectIdx) {
      setItemIndex(0);
    } else if (defectIdx >= 0) {
      setItemIndex(defectIdx);
    }
    setSimPhase('STAMPED');
  };

  const packageTranslateX =
    simPhase === 'ENTERING' ? -220 : simPhase === 'EXITING' ? 230 : 0;

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 hud-blueprint-grid relative overflow-x-hidden">
      {/* Top Millimeter Calibration Ruler Strip */}
      <div
        aria-hidden="true"
        className="w-full border-b border-slate-800/80 bg-[#0B1120]/90 px-4 py-1.5 overflow-hidden"
      >
        <div className="max-w-7xl mx-auto flex items-end justify-between text-[9px] font-mono tabular-nums text-slate-500">
          {MILLIMETER_TICKS.map((tick) => (
            <div key={tick} className="flex flex-col items-center">
              {tick % 8 === 0 && <span className="mb-0.5 text-slate-400">{tick * 5}mm</span>}
              <span
                className={`block w-px ${
                  tick % 8 === 0
                    ? 'h-2.5 bg-emerald-500/70'
                    : tick % 4 === 0
                    ? 'h-1.5 bg-slate-600'
                    : 'h-1 bg-slate-800'
                }`}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Section 1: Hero Section with Animated Conveyor & Laser Vision Simulator */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-14 lg:pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          {/* Left Copy & Primary CTA */}
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <div className="text-xs font-medium text-emerald-400 tracking-wide">
              Legal Metrology (Packaged Commodities) Rules, 2011 · India
            </div>

            <h1 className="text-[clamp(2.2rem,3.8vw,3.35rem)] font-bold tracking-tight text-slate-50 leading-[1.08] text-balance">
              Precision Legal Metrology &amp; QR Inspection at Assembly Line Speed
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
              Automated optical inspection powered by real-time Computer Vision, OCR declaration extraction, and GS1 QR cross-verification to catch non-compliant packaging defects under Indian statutory rules.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <button
                type="button"
                onClick={onStartLiveInspection}
                className="relative inline-flex items-center gap-2.5 px-5 py-3 rounded-lg bg-[#10B981] hover:bg-emerald-400 text-[#0B1120] text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="relative flex items-center justify-center w-5 h-5">
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full border-2 border-[#0B1120]/60 animate-radar-ring"
                  />
                  <Camera className="w-4 h-4 relative z-10" />
                </span>
                Start Live Camera Inspection
              </button>

              <button
                type="button"
                onClick={onInspectDataset}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-slate-700 hover:border-emerald-500/70 bg-[#11192C] hover:bg-slate-800/80 text-slate-100 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Database className="w-4 h-4 text-cyan-400" />
                Inspect Synthetic Dataset
              </button>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 font-mono tabular-nums">
              <span>{totalDatasetSkus} Preloaded Compliance SKUs</span>
              <span aria-hidden="true">·</span>
              <span>Rule 6 / Rule 7 / Rule 12 Engine</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenAbout}
                className="text-cyan-400 hover:text-cyan-300 underline underline-offset-4 cursor-pointer"
              >
                View Regulatory Architecture
              </button>
            </div>
          </div>

          {/* Right Column: Interactive Hero Visual — Live Conveyor Belt Simulator */}
          <div className="lg:col-span-6 flex flex-col">
            <div className="flex-1 bg-[#0F172A] border border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between">
              {/* Optical Gantry Header */}
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-[#0B1120]/70 text-xs">
                <div className="flex items-center gap-2 font-mono text-slate-200 min-w-0">
                  <ScanLine className="w-4 h-4 text-[#10B981] shrink-0" />
                  <span className="truncate font-semibold">
                    Live Optical Viewfinder · {activeItem.label}
                  </span>
                </div>
                <span
                  className={`font-mono text-[11px] font-bold shrink-0 ${
                    simPhase === 'STAMPED'
                      ? activeItem.compliant
                        ? 'text-[#10B981]'
                        : 'text-[#EF4444]'
                      : 'text-[#F59E0B]'
                  }`}
                >
                  {simPhase === 'SCANNING'
                    ? 'LASER SCAN ACTIVE'
                    : simPhase === 'STAMPED'
                    ? activeItem.compliant
                      ? 'COMPLIANT'
                      : 'DEFECT DETECTED'
                    : 'BELT FEED'}
                </span>
              </div>

              {/* Conveyor Stage + Reticle Frame */}
              <div className="relative px-4 pt-6 pb-8 min-h-[300px] flex flex-col justify-between bg-[#080D1A]">
                {/* Millimeter calibration ticks inside viewfinder top */}
                <div
                  aria-hidden="true"
                  className="flex justify-between px-6 text-[9px] font-mono tabular-nums text-slate-600 mb-2"
                >
                  <span>00</span>
                  <span>25</span>
                  <span>50</span>
                  <span>75</span>
                  <span>100 mm</span>
                </div>

                {/* Central Optical Reticle + Gliding Package */}
                <div className="relative mx-auto w-full max-w-[440px] h-[196px] flex items-center justify-center overflow-hidden">
                  {/* Corner Reticle Brackets */}
                  <div
                    aria-hidden="true"
                    className={`absolute inset-x-10 inset-y-1 pointer-events-none transition-colors duration-200 ${
                      simPhase === 'STAMPED' && !activeItem.compliant
                        ? 'text-[#EF4444]'
                        : 'text-[#10B981]'
                    }`}
                  >
                    <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-current" />
                    <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-current" />
                    <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-current" />
                    <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-current" />
                  </div>

                  {/* Gliding Commodity Package */}
                  <motion.div
                    key={activeItem.id}
                    initial={{ x: -210, opacity: 0.25 }}
                    animate={{
                      x: packageTranslateX,
                      opacity: simPhase === 'EXITING' ? 0.2 : 1,
                    }}
                    transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
                    className={`relative z-10 w-[264px] rounded-lg border p-3.5 bg-[#11192C] ${
                      simPhase === 'STAMPED' && !activeItem.compliant
                        ? 'border-[#EF4444]'
                        : simPhase === 'STAMPED'
                        ? 'border-[#10B981]'
                        : 'border-slate-700'
                    }`}
                  >
                    {/* Sweeping Horizontal Laser Scan Beam */}
                    {(simPhase === 'SCANNING' || simPhase === 'ENTERING') && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-cyan-400 via-[#10B981] to-cyan-400 shadow-[0_0_12px_rgba(16,185,129,0.9)] z-20 animate-hud-laser pointer-events-none"
                      />
                    )}

                    <div className="flex items-start justify-between gap-2.5">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="text-[10px] font-mono text-cyan-400">
                          GTIN {activeItem.skuGtin}
                        </div>
                        <div className="text-xs font-bold text-slate-50 truncate">
                          {activeItem.label}
                        </div>
                        <div className="space-y-1 text-[10px] font-mono text-slate-300 pt-1">
                          <div>
                            {activeItem.compliant
                              ? 'MRP ₹249.00 (Incl. of all taxes)'
                              : 'MRP ₹90.00 [USP Missing]'}
                          </div>
                          <div>
                            {activeItem.shape === 'bottle'
                              ? 'Net Qty: 30 ml'
                              : activeItem.shape === 'carton'
                              ? 'Net Qty: 1 N'
                              : activeItem.compliant
                              ? 'Net Qty: 500 g'
                              : 'Net Wt: 200 gms.'}
                          </div>
                          <div className="text-slate-400">Mfg: 11/2026 · Origin: India</div>
                        </div>
                      </div>

                      {/* Stylized QR Matrix Grid */}
                      <div className="w-14 h-14 bg-white p-1 rounded shrink-0 flex items-center justify-center border border-slate-700">
                        <QrCode className="w-11 h-11 text-[#0B1120]" />
                      </div>
                    </div>

                    {/* Verification Stamp Overlay */}
                    {simPhase === 'STAMPED' && (
                      <motion.div
                        initial={{ scale: 1.18, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: 0.18 }}
                        className={`mt-2.5 px-2 py-1 rounded border text-[11px] font-mono font-bold flex items-center justify-center gap-1.5 ${
                          activeItem.compliant
                            ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                            : 'bg-[#EF4444]/15 border-[#EF4444] text-[#EF4444]'
                        }`}
                      >
                        {activeItem.compliant ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>COMPLIANT ✓</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3.5 h-3.5" />
                            <span>NON-COMPLIANT ✕</span>
                          </>
                        )}
                      </motion.div>
                    )}
                  </motion.div>
                </div>

                {/* Live HUD Callout Tags with Leader Connectors */}
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px] font-mono">
                  <motion.div
                    initial={{ opacity: 0.5, y: 4 }}
                    animate={{
                      opacity: simPhase === 'ENTERING' ? 0.5 : 1,
                      y: simPhase === 'ENTERING' ? 4 : 0,
                    }}
                    className={`px-2.5 py-2 rounded border bg-[#11192C] ${
                      activeItem.compliant
                        ? 'border-emerald-500/40 text-emerald-300'
                        : 'border-amber-500/50 text-amber-300'
                    }`}
                  >
                    <div className="text-[9px] text-slate-400 mb-0.5">OCR · RULE 6(1)(e)</div>
                    <div className="font-semibold leading-snug">{activeItem.mrpCallout}</div>
                  </motion.div>

                  <motion.div
                    initial={{ opacity: 0.5, y: 4 }}
                    animate={{
                      opacity: simPhase === 'ENTERING' ? 0.5 : 1,
                      y: simPhase === 'ENTERING' ? 4 : 0,
                    }}
                    className={`px-2.5 py-2 rounded border bg-[#11192C] ${
                      activeItem.compliant
                        ? 'border-emerald-500/40 text-emerald-300'
                        : 'border-rose-500/50 text-rose-300'
                    }`}
                  >
                    <div className="text-[9px] text-slate-400 mb-0.5">SI UNIT · RULE 12</div>
                    <div className="font-semibold leading-snug">{activeItem.qtyCallout}</div>
                  </motion.div>

                  <motion.div
                    initial={{ opacity: 0.5, y: 4 }}
                    animate={{
                      opacity: simPhase === 'ENTERING' ? 0.5 : 1,
                      y: simPhase === 'ENTERING' ? 4 : 0,
                    }}
                    className={`px-2.5 py-2 rounded border bg-[#11192C] ${
                      activeItem.compliant
                        ? 'border-cyan-500/40 text-cyan-300'
                        : 'border-rose-500/50 text-rose-300'
                    }`}
                  >
                    <div className="text-[9px] text-slate-400 mb-0.5">GS1 MATRIX</div>
                    <div className="font-semibold leading-snug">{activeItem.qrCallout}</div>
                  </motion.div>
                </div>

                {/* Animated Conveyor Belt Track */}
                <div
                  aria-hidden="true"
                  className="mt-4 h-3.5 w-full rounded bg-slate-900 border border-slate-800 overflow-hidden relative"
                >
                  <div
                    className={`flex items-center gap-10 h-full w-[140%] ${
                      simPlaying ? 'animate-conveyor-track' : ''
                    }`}
                  >
                    {Array.from({ length: 24 }).map((_, i) => (
                      <span key={i} className="w-2.5 h-full bg-slate-700/70 skew-x-[-24deg] shrink-0" />
                    ))}
                  </div>
                </div>
              </div>

              {/* Interactive Conveyor Controls Bar */}
              <div className="px-4 py-2.5 border-t border-slate-800 bg-[#0B1120]/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSimPlaying((p) => !p)}
                    className="px-2.5 py-1.5 rounded border border-slate-700 bg-[#11192C] hover:bg-slate-800 text-slate-100 font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {simPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {simPlaying ? 'Pause Belt' : 'Resume Belt'}
                  </button>
                  <button
                    type="button"
                    onClick={cycleNextCommodity}
                    className="px-2.5 py-1.5 rounded border border-slate-700 bg-[#11192C] hover:bg-slate-800 text-slate-100 font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    Next Commodity
                  </button>
                </div>

                <button
                  type="button"
                  onClick={toggleDefectPreview}
                  className={`px-2.5 py-1.5 rounded border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    !activeItem.compliant
                      ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                      : 'border-amber-500/50 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                  }`}
                >
                  {activeItem.compliant ? 'Preview Defect Flagging' : 'Return to Compliant Pass'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Animated Telemetry & Metrics Bar */}
      <section className="border-y border-slate-800 bg-[#0F172A]/85">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="flex items-baseline justify-between md:block border-b md:border-b-0 md:border-r border-slate-800 pb-4 md:pb-0 md:pr-6">
            <div className="text-2xl sm:text-3xl font-bold text-[#10B981]">
              <CountUpReadout prefix="< " target={180} suffix="ms" />
            </div>
            <div className="text-xs sm:text-sm font-semibold text-slate-100 mt-1">
              QR Decode Latency
            </div>
            <div className="text-xs text-slate-400 mt-0.5 hidden sm:block">
              Off-thread CLAHE contrast normalization &amp; GS1 Digital Link parsing
            </div>
          </div>

          <div className="flex items-baseline justify-between md:block border-b md:border-b-0 md:border-r border-slate-800 pb-4 md:pb-0 md:pr-6">
            <div className="text-2xl sm:text-3xl font-bold text-slate-50">
              <CountUpReadout target={8} suffix=" Checks" />
            </div>
            <div className="text-xs sm:text-sm font-semibold text-slate-100 mt-1">
              Mandatory Packaged Commodity Checks
            </div>
            <div className="text-xs text-slate-400 mt-0.5 hidden sm:block">
              Full statutory coverage across Rule 6(1)(a)–(g) &amp; Unit Sale Price
            </div>
          </div>

          <div className="flex items-baseline justify-between md:block">
            <div className="text-2xl sm:text-3xl font-bold text-cyan-400">
              <CountUpReadout target={100} suffix="% Match" />
            </div>
            <div className="text-xs sm:text-sm font-semibold text-slate-100 mt-1">
              Real-Time Dataset Cross-Verification
            </div>
            <div className="text-xs text-slate-400 mt-0.5 hidden sm:block">
              Instant ground-truth verification against {totalDatasetSkus} preloaded or custom CSV SKUs
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: How It Works — Animated Assembly Pipeline (3 Connected Stages) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
        <div className="max-w-2xl space-y-2">
          <div className="text-xs font-medium text-cyan-400">
            Dual-Pipeline Optical Architecture
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50 text-balance">
            Three Synchronized Inspection Stages
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            Frames captured at the conveyor gantry flow sequentially through optical quality gating, parallel QR &amp; OCR extraction, and automated statutory verification.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 relative">
          {PIPELINE_STAGES.map((item, idx) => (
            <div key={item.stage} className="relative flex flex-col">
              {/* Animated data-flow connector beam between stage cards on desktop */}
              {idx < PIPELINE_STAGES.length - 1 && (
                <div
                  aria-hidden="true"
                  className="hidden lg:block absolute top-1/2 -right-6 w-6 h-[2px] bg-slate-800 overflow-hidden z-10"
                >
                  <div className="h-full w-4 bg-gradient-to-r from-transparent via-[#10B981] to-transparent animate-signal-pulse" />
                </div>
              )}

              <div className="flex-1 rounded-xl border border-slate-800 bg-[#11192C]/80 backdrop-blur-sm p-6 flex flex-col justify-between space-y-4 hover:border-emerald-500/50 transition-colors">
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-[#10B981] font-bold">{item.stage}</span>
                    <span className="text-slate-500">0{idx + 1} / 03</span>
                  </div>
                  <h3 className="text-lg font-bold text-slate-50">{item.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {item.summary}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-800/80 text-xs font-mono text-cyan-300">
                  {item.detail}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section 4: Interactive Legal Metrology Checklist Gauges */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-medium text-[#F59E0B]">
              Legal Metrology Inspection Gauges
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-50 text-balance">
              Mandatory Packaged Commodity Declarations Audited
            </h2>
          </div>
          <button
            type="button"
            onClick={onStartLiveInspection}
            className="px-4 py-2 rounded-lg border border-emerald-500/50 bg-[#10B981]/10 hover:bg-[#10B981]/20 text-[#10B981] text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-4 h-4" />
            Launch Inspector on Active Gauge
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {CHECKLIST_GAUGES.map((gauge) => {
            const isSelected = selectedGauge === gauge.rule;
            return (
              <button
                key={gauge.rule}
                type="button"
                onClick={() => setSelectedGauge(gauge.rule)}
                className={`group relative text-left rounded-xl border p-4 transition-colors cursor-pointer flex flex-col justify-between space-y-3 ${
                  isSelected
                    ? 'bg-[#11192C] border-[#10B981]'
                    : 'bg-[#0F172A] border-slate-800 hover:border-slate-600'
                }`}
              >
                {/* Hover / Active Corner Reticle Brackets */}
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 left-1.5 w-2.5 h-2.5 border-t border-l border-[#10B981] transition-opacity ${
                    isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 right-1.5 w-2.5 h-2.5 border-t border-r border-[#10B981] transition-opacity ${
                    isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className={`absolute bottom-1.5 left-1.5 w-2.5 h-2.5 border-b border-l border-[#10B981] transition-opacity ${
                    isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className={`absolute bottom-1.5 right-1.5 w-2.5 h-2.5 border-b border-r border-[#10B981] transition-opacity ${
                    isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                />

                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono font-semibold text-cyan-400">
                    {gauge.rule}
                  </div>
                  <div className="text-sm font-bold text-slate-50">{gauge.title}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{gauge.spec}</p>
                </div>

                <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>{gauge.tolerance}</span>
                  <span className="text-[#10B981] font-semibold">
                    {isSelected ? 'ACTIVE' : 'SELECT'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
