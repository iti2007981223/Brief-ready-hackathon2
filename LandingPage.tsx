import { HowTo } from '../components/HowTo';
import { QuickPaste } from '../components/QuickPaste';
import { Suspense, lazy, useState } from 'react';
import {
  ArrowRight,
  Check,
  FileDown,
  FileSearch,
  Gauge,
  Link2,
  Mail,
  Play,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { runDeterministicExtraction } from '../lib/extractor';
import { useRouter } from '../lib/router';
import { SAMPLE_INPUTS } from '../lib/sampleData';

const ScopeLockScene3D = lazy(() =>
  import('../components/ScopeLockScene3D').then((m) => ({ default: m.ScopeLockScene3D }))
);

export function LandingPage() {
  const { navigate } = useRouter();
  const {
    setGuestPreviewBrief,
    setWalkthroughOpen,
    setWalkthroughStep,
    enterGuestMode,
    showToast,
  } = useApp();
  const [previewMode, setPreviewMode] = useState<'raw' | 'structured'>('raw');

  const handleTryLiveDemo = () => {
    const sample = SAMPLE_INPUTS[1]; // KalaCraft discovery email
    const { brief, processingTimeMs } = runDeterministicExtraction(sample.rawInput, {
      ownerId: 'demo-preview',
      clientName: sample.clientName,
      projectTitle: sample.projectTitle,
      strictness: 'balanced',
    });
    setGuestPreviewBrief(brief);
    showToast(`Extracted KalaCraft sample in ${processingTimeMs}ms (local parser)`, 'info');
    navigate('/brief/preview');
  };

  const handleStartGuestWorkspace = () => {
    enterGuestMode();
    navigate('/dashboard');
  };

  const features = [
    {
      icon: Gauge,
      title: '7-Dimension 100-Pt Readiness Score',
      description:
        'Live scoring checks Executive Summary, 6 Project Goals, 5 Core Scopes, Budget & Payment Terms, Timeline & Kickoff, Gaps, and 8 Universal Agency Essentials.',
    },
    {
      icon: ShieldCheck,
      title: 'Out-of-Scope & Governance Shield',
      description:
        'Lock explicit Phase 2 exclusions, payment milestones, revision caps, single decision-makers, and warranty windows before writing code.',
    },
    {
      icon: ShieldAlert,
      title: 'Risk Radar & Smart Recommendations',
      description:
        'Catches vague urgency, open-ended asks, and missing items automatically—with one-click quick fixes that boost your readiness score live.',
    },
    {
      icon: Mail,
      title: 'Gap Detector & Follow-Up Email',
      description:
        'Generates targeted client questions grouped by category and copies a polite, ready-to-send clarification email listing only unanswered items.',
    },
    {
      icon: FileDown,
      title: '12-Table Executive PDF, CSV & MD',
      description:
        'Print a boardroom-ready Statement of Work PDF with crisp bordered tables, download a Scope Matrix CSV, Markdown brief, or full JSON schema.',
    },
    {
      icon: Link2,
      title: 'Client Share Portal & Approval Loop',
      description:
        'Send a sanitized read-only link stripped of internal risks and raw notes so clients approve or request revisions directly into your workspace.',
    },
  ];

  return (
    <div className="bg-slate-50 dark:bg-[#0B1120] overflow-x-clip">
      {/* Hero Split with Interactive 3D Scroll-Linked Sculpture */}
      <section className="max-w-7xl mx-auto px-5 pt-12 pb-16 lg:pt-16 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
              AI Extraction · 6 Goals · 5 Scopes · 12-Table PDF
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.35rem] font-extrabold tracking-tight leading-[1.06] text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              Turn messy client notes into scope-locked briefs in 60 seconds.
            </h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
              Paste raw WhatsApp dumps or step through our guided 5-step intake wizard to capture 6 goals, 5 deliverables, 8 agency essentials, smart recommendations, and a client-ready tabular PDF.
            </p>

            <QuickPaste />
            <button
              type="button"
              onClick={handleTryLiveDemo}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-indigo-400 rounded-lg cursor-pointer"
            >
              <FileSearch className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Try Live Demo
            </button>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => {
                  setWalkthroughStep(0);
                  setWalkthroughOpen(true);
                }}
                className="inline-flex items-center gap-1.5 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                60-second demo guide
              </button>
              <span aria-hidden="true">·</span>
              <span>AI-assisted extraction with instant local fallback</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <Suspense
              fallback={
                <div className="w-full h-[380px] sm:h-[440px] lg:h-[480px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-slate-100/80 via-white to-indigo-50/50 dark:from-slate-900/90 dark:via-[#0D1528] dark:to-indigo-950/40 animate-pulse" />
              }
            >
              <ScopeLockScene3D />
            </Suspense>
          </div>
        </div>
      </section>

      <HowTo />

      {/* Interactive Before / After Preview with subtle 3D depth card */}
      <section
        id="preview"
        className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60"
      >
        <div className="max-w-5xl mx-auto px-5 py-16 lg:py-20">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div className="space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                From chaotic message to locked scope
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Toggle between a real messy client WhatsApp dump and BriefReady&apos;s structured brief output.
              </p>
            </div>

            <div
              className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shrink-0"
              role="tablist"
              aria-label="Toggle input and output preview"
            >
              <button
                type="button"
                role="tab"
                aria-selected={previewMode === 'raw'}
                onClick={() => setPreviewMode('raw')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  previewMode === 'raw'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Raw WhatsApp Mess
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={previewMode === 'structured'}
                onClick={() => setPreviewMode('structured')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  previewMode === 'structured'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Structured Brief + PDF
              </button>
            </div>
          </div>

          <div className="[perspective:1400px]">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 overflow-hidden transition-transform duration-300 ease-out hover:[transform:rotateX(1deg)_translateY(-2px)]">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {previewMode === 'raw'
                    ? 'CarePlus Clinic — Unstructured WhatsApp Dump'
                    : 'CarePlus Clinic — Parsed Brief & Gap Matrix'}
                </span>
                <span className="font-mono tabular-nums">
                  {previewMode === 'raw' ? '59 words · zero structure' : 'Scored 34/100 · 5 gaps · 8 essentials'}
                </span>
              </div>

              {previewMode === 'raw' ? (
                <div className="p-6 sm:p-8 animate-fade-slide">
                  <p className="font-mono text-sm leading-7 text-slate-700 dark:text-slate-300">
                    &ldquo;{SAMPLE_INPUTS[0].rawInput}&rdquo;
                  </p>
                  <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-x-6 gap-y-2 text-xs text-amber-700 dark:text-amber-400">
                    <span>No approved budget ceiling</span>
                    <span>·</span>
                    <span>Vague &ldquo;ASAP / tomorrow&rdquo; urgency</span>
                    <span>·</span>
                    <span>Undefined payment scope</span>
                    <span>·</span>
                    <span>Missing 8 agency essentials</span>
                  </div>
                </div>
              ) : (
                <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-6 animate-fade-slide">
                  <div className="md:col-span-7 space-y-5">
                    <div>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                        Detected Scope Deliverables (Target: 5 Scopes)
                      </p>
                      <ul className="space-y-2 text-sm text-slate-800 dark:text-slate-200">
                        <li className="flex items-start gap-2.5">
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                          <span>Appointment booking flow (Agency)</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                          <span>Doctors directory &amp; direct tap-to-call (Agency)</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                          <span>Google Maps embed &amp; WhatsApp inquiry button (Agency)</span>
                        </li>
                      </ul>
                    </div>

                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-semibold text-red-700 dark:text-red-400 mb-2">
                        Flagged Scope-Creep Risks &amp; Missing Essentials
                      </p>
                      <p className="text-sm text-slate-700 dark:text-slate-300">
                        High Risk: &ldquo;Clean like Practo&rdquo; benchmark vs. rapid launch · Missing payment schedule, revision limit, and single decision-maker.
                      </p>
                    </div>
                  </div>

                  <div className="md:col-span-5 md:border-l md:border-slate-200 md:dark:border-slate-800 md:pl-6 space-y-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Budget Range</span>
                      <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                        Not specified
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Target Deadline</span>
                      <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                        Flagged ASAP
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Goals Defined</span>
                      <span className="font-mono font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                        2 / 6
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Open Gap Alerts</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        5 questions
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const sample = SAMPLE_INPUTS[0];
                        const { brief } = runDeterministicExtraction(sample.rawInput, {
                          ownerId: 'demo-preview',
                          clientName: sample.clientName,
                          projectTitle: sample.projectTitle,
                          strictness: 'strict',
                        });
                        setGuestPreviewBrief(brief);
                        navigate('/brief/preview');
                      }}
                      className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors cursor-pointer"
                    >
                      Fix These Gaps Live
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 3-Step Workflow */}
      <section id="workflow" className="max-w-6xl mx-auto px-5 py-16 lg:py-24">
        <div className="max-w-xl mb-12 space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            How agencies lock scope faster
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            One disciplined workflow from raw intake to signed tabular PDF Statement of Work.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 lg:gap-10">
          {[
            {
              num: '01.',
              title: 'Paste notes or use the 5-Step Wizard',
              text: 'Drop raw WhatsApp/email dumps or walk through our guided wizard capturing 6 goals, 5 scopes, commercial terms, and 8 universal essentials.',
            },
            {
              num: '02.',
              title: 'Apply recommendations & raise score',
              text: 'BriefReady calculates your 7-dimension 100-pt readiness score and surfaces prioritized auto-fixes so zero requirements slip past kickoff.',
            },
            {
              num: '03.',
              title: 'Export tabular PDF or share live portal',
              text: 'Print a crisp 12-table Statement of Work PDF, download CSV/Markdown/JSON, or send a clean client approval link synced back to your dashboard.',
            },
          ].map((step) => (
            <div
              key={step.num}
              className="pt-5 border-t border-slate-300 dark:border-slate-700 space-y-2.5 transition-transform duration-200 hover:-translate-y-1"
            >
              <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                {step.num}
              </span>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {step.text}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Feature Matrix */}
      <section
        id="features"
        className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50"
      >
        <div className="max-w-6xl mx-auto px-5 py-16 lg:py-24">
          <div className="max-w-xl mb-12 space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Built for disciplined delivery teams
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Briefs and snapshots are saved in your browser. No account needed.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {features.map((feat, idx) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className={`p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 transition-all duration-200 hover:border-indigo-300 dark:hover:border-indigo-700 hover:-translate-y-1 ${
                    idx === 0 ? 'lg:col-span-2' : ''
                  }`}
                >
                  <Icon className="w-5 h-5 text-indigo-600 dark:text-indigo-400 mb-4" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                    {feat.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    {feat.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="max-w-6xl mx-auto px-5 py-16 lg:py-20">
        <div className="rounded-2xl bg-slate-900 dark:bg-indigo-950/60 border border-slate-800 dark:border-indigo-900/70 px-6 py-12 sm:px-12 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="space-y-2 max-w-xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white [text-wrap:balance]">
              Stop decoding discovery calls from memory.
            </h2>
            <p className="text-sm text-slate-300">
              Jump straight into the workspace with 3 sample projects. No account needed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleStartGuestWorkspace}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Open Workspace
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/new')}
              className="px-4 py-3 text-sm font-medium text-slate-200 border border-slate-600 hover:border-slate-400 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Create New Brief
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
