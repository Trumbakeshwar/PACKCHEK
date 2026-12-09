import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Camera,
  Cpu,
  Database,
  GraduationCap,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
} from 'lucide-react';

interface AboutPageProps {
  onOpenLiveInspector: () => void;
  onOpenDataset: () => void;
}

const SIGNAL_FLOW_NODES = [
  {
    id: 'webcam',
    title: 'Live Webcam',
    role: 'Image Acquisition',
    metric: '0.25–5 FPS Stream',
    description:
      'Captures high-resolution frames from USB webcams, uploaded packaging stills, or industrial IP gantry streams inside an aligned optical ROI.',
    icon: Camera,
  },
  {
    id: 'canvas-loop',
    title: 'OpenCV / Canvas Frame Loop',
    role: 'Optical Quality Gate',
    metric: 'Sharpness & Exposure',
    description:
      'Analyzes pixel luma, Laplacian edge sharpness, specular glare, and frame-fingerprint change to prevent blurry packages from causing false rejects.',
    icon: Cpu,
  },
  {
    id: 'qr-ocr',
    title: 'QR Decoder & Vision OCR',
    role: 'Parallel Extraction',
    metric: '< 180ms QR Decode',
    description:
      'Runs off-thread CLAHE contrast-enhanced jsQR/ZXing decoding alongside structured Vision OCR to extract MRP, Net Quantity, Dates, PIN, and Consumer Care.',
    icon: QrCode,
  },
  {
    id: 'dataset',
    title: 'Synthetic Dataset Verification',
    role: 'Ground-Truth Check',
    metric: 'GTIN + Label Match',
    description:
      'Cross-references detected GTIN, QR payload, and OCR declarations against the active Legal Metrology Compliance Dataset to surface tampering or omissions.',
    icon: Database,
  },
  {
    id: 'dashboard',
    title: 'Audit Dashboard',
    role: 'Verdict & Notice Log',
    metric: 'LMPCR 2011 Verdict',
    description:
      'Produces PASS / NON-COMPLIANT verdicts, Section 36 penalty estimates, auto-generated inspection reports, and CSV/printable statutory audit trails.',
    icon: LayoutDashboard,
  },
];

const TEAM_MEMBERS = [
  {
    roleTitle: 'Computer Vision & OCR',
    name: 'Lead Vision & Symbology Engineer',
    contribution:
      'Designed the optical sharpness/glare watchdog, ROI canvas cropper, and multi-pass CLAHE QR/barcode decoding pipeline.',
    stack: 'Canvas 2D · Web Workers · jsQR · ZXing · Vision OCR',
  },
  {
    roleTitle: 'Full-Stack & UI/UX',
    name: 'Systems & Interface Architect',
    contribution:
      'Built the Express API gateway, Smart Metrology HUD shell, QC station session lifecycle, and live conveyor telemetry views.',
    stack: 'React 19 · TypeScript · Express · Tailwind CSS · Motion',
  },
  {
    roleTitle: 'Legal Metrology Dataset & Validation',
    name: 'Regulatory & Benchmark Analyst',
    contribution:
      'Curated the synthetic Indian packaged commodities dataset and automated Rule 6 / Rule 7 / Rule 12 compliance validation tests.',
    stack: 'LMPCR 2011 Rules · GS1 Mod-10 · Vitest Verification',
  },
];

export const AboutPage: React.FC<AboutPageProps> = ({
  onOpenLiveInspector,
  onOpenDataset,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string>(SIGNAL_FLOW_NODES[2].id);
  const selectedNode =
    SIGNAL_FLOW_NODES.find((n) => n.id === selectedNodeId) || SIGNAL_FLOW_NODES[0];

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 hud-blueprint-grid py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-12">
        {/* Header & Regulatory Mission */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="text-xs font-mono text-[#10B981] font-semibold">
              Regulatory Architecture &amp; System Design
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-50 text-balance">
              Preventing Packaging Non-Compliance Before Goods Leave the Line
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              High-speed FMCG, food, cosmetics, electronics, and pharmaceutical packaging lines handle thousands of units per hour where manual spot checks routinely miss non-standard units (<code className="text-amber-300 font-mono">gms.</code> vs <code className="text-emerald-300 font-mono">g</code>), omitted inclusive-tax MRP wording, unreadable date codes, or tampered retail stickers.
            </p>
            <p className="text-sm text-slate-300 leading-relaxed">
              This platform operationalizes the <strong>Legal Metrology Act, 2009</strong> and the <strong>Legal Metrology (Packaged Commodities) Rules, 2011 (India)</strong> by fusing real-time optical vision, QR Digital Link cross-checking, and a preloaded synthetic benchmark dataset into one auditable inspection terminal.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onOpenLiveInspector}
                className="px-4 py-2.5 rounded-lg bg-[#10B981] hover:bg-emerald-400 text-[#0B1120] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                Open Live Inspector
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenDataset}
                className="px-4 py-2.5 rounded-lg border border-slate-700 bg-[#11192C] hover:bg-slate-800 text-slate-100 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                Explore Synthetic Dataset
              </button>
            </div>
          </div>

          {/* Statutory Scope Summary Card */}
          <div className="lg:col-span-5 bg-[#0F172A] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-50">
              <BookOpen className="w-4 h-4 text-cyan-400" />
              Statutory Rules Enforced
            </div>
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-[#11192C] border border-slate-800">
                <div className="font-mono font-semibold text-[#10B981]">
                  Rule 6(1)(a)–(g) Mandatory Declarations
                </div>
                <p className="text-slate-300 mt-1 leading-relaxed">
                  Audits Manufacturer/Importer address with 6-digit PIN, generic name, Net Quantity, Mfg/Expiry date, MRP inclusive of taxes, Unit Sale Price (USP), Consumer Care phone/email, and Country of Origin.
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#11192C] border border-slate-800">
                <div className="font-mono font-semibold text-[#F59E0B]">
                  Rule 7 &amp; Rule 12 Precision Standards
                </div>
                <p className="text-slate-300 mt-1 leading-relaxed">
                  Enforces Principal Display Panel minimum numeral/letter height schedules and standard lowercase SI metric symbols across weight, volume, and unit counts.
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#11192C] border border-slate-800">
                <div className="font-mono font-semibold text-[#EF4444]">
                  Section 18 &amp; Section 36 Anti-Tampering
                </div>
                <p className="text-slate-300 mt-1 leading-relaxed">
                  Detects MRP over-stickering and discrepancies between printed label text, GS1 QR payload metadata, and the registered dataset ground truth.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Animated System Signal-Flow Diagram */}
        <section className="bg-[#0F172A] border border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-mono text-cyan-400">
                End-to-End Inspection Pipeline
              </div>
              <h2 className="text-xl font-bold text-slate-50 mt-0.5">
                Animated System Signal-Flow Architecture
              </h2>
            </div>
            <span className="text-xs text-slate-400">
              Select any pipeline block to inspect its runtime role
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-stretch">
            {SIGNAL_FLOW_NODES.map((node, idx) => {
              const Icon = node.icon;
              const isSelected = node.id === selectedNode.id;
              return (
                <div key={node.id} className="relative flex items-stretch">
                  {idx < SIGNAL_FLOW_NODES.length - 1 && (
                    <div
                      aria-hidden="true"
                      className="hidden lg:flex items-center absolute top-1/2 -right-4 w-4 h-4 -translate-y-1/2 z-10 overflow-hidden"
                    >
                      <div className="w-full h-[2px] bg-slate-700 relative overflow-hidden">
                        <div className="w-2.5 h-full bg-[#10B981] animate-signal-pulse" />
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(node.id)}
                    className={`w-full text-left rounded-lg border p-4 transition-colors cursor-pointer flex flex-col justify-between space-y-3 ${
                      isSelected
                        ? 'bg-[#11192C] border-[#10B981]'
                        : 'bg-[#0B1120] border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Icon
                        className={`w-4 h-4 ${
                          isSelected ? 'text-[#10B981]' : 'text-cyan-400'
                        }`}
                      />
                      <span className="font-mono text-[10px] tabular-nums text-slate-400">
                        0{idx + 1}
                      </span>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-100">{node.title}</div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {node.metric}
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Selected Stage Specification Panel */}
          <div className="p-4 rounded-lg border border-slate-800 bg-[#11192C] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-[#10B981] font-semibold">
                {selectedNode.title} · {selectedNode.role}
              </div>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {selectedNode.description}
              </p>
            </div>
            <div className="font-mono text-xs text-cyan-300 shrink-0 px-3 py-1.5 rounded border border-slate-700 bg-[#0B1120]">
              {selectedNode.metric}
            </div>
          </div>
        </section>

        {/* Project Team & Academic Credits */}
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <div className="text-xs font-mono text-[#F59E0B]">
                Engineering &amp; Academic Credits
              </div>
              <h2 className="text-2xl font-bold text-slate-50 mt-0.5">
                Project Team &amp; Architecture Ownership
              </h2>
            </div>
            <div className="inline-flex items-center gap-2 text-xs font-mono text-slate-300 border border-slate-800 bg-[#0F172A] px-3 py-2 rounded-lg">
              <GraduationCap className="w-4 h-4 text-[#10B981]" />
              <span>Department of Computer Science &amp; Engineering · Academic Evaluation 2026</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {TEAM_MEMBERS.map((member) => (
              <div
                key={member.roleTitle}
                className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="text-[11px] font-mono font-semibold text-[#10B981]">
                    {member.roleTitle}
                  </div>
                  <h3 className="text-base font-bold text-slate-50">{member.name}</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">{member.contribution}</p>
                </div>
                <div className="pt-3 border-t border-slate-800 text-[11px] font-mono text-cyan-300">
                  {member.stack}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#11192C] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-slate-100">
                  Institution &amp; Faculty Guide Mentorship
                </div>
                <div className="text-slate-300">
                  Guided under Academic Review · Project Mentor &amp; Department Review Committee · Built for transparent live compliance verification with zero external setup required.
                </div>
              </div>
            </div>
            <span className="text-xs font-mono text-slate-400 shrink-0">
              LMPCR 2011 · GOI
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
