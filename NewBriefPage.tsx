import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { IntakeDropzone } from '../components/IntakeDropzone';
import { ReadinessGauge } from '../components/ReadinessGauge';
import { useApp } from '../contexts/AppContext';
import {
  GOAL_STARTERS,
  OUT_OF_SCOPE_PRESETS,
  PAYMENT_TERMS_PRESETS,
  RECOMMENDED_EXTRA_SCOPES,
  REQUIRED_ESSENTIALS_COUNT,
  REQUIRED_GOALS_COUNT,
  REQUIRED_SCOPES_COUNT,
  REVISION_POLICY_PRESETS,
  SUPPORT_WINDOW_PRESETS,
  createDefaultEssentials,
} from '../lib/essentials';
import { extractBriefViaApi } from '../lib/extractClient';
import {
  MAX_RAW_INPUT_LENGTH,
  MIN_RAW_INPUT_LENGTH,
  makeId,
} from '../lib/extractor';
import { createBrief } from '../lib/firestoreService';
import { GUEST_OWNER_ID, saveGuestBrief } from '../lib/guestStore';
import { useRouter } from '../lib/router';
import { SAMPLE_INPUTS } from '../lib/sampleData';
import { calculateReadinessScore } from '../lib/scoring';
import type {
  BriefDocument,
  Deliverable,
  DeliverableOwner,
  EssentialItem,
  ExtractionStrictness,
  Milestone,
} from '../lib/types';

type IntakeMode = 'wizard' | 'paste';

const WIZARD_STEPS = [
  { id: 1, title: 'Project & Stakeholders' },
  { id: 2, title: '6 Project Goals' },
  { id: 3, title: '5 Scopes & Guardrails' },
  { id: 4, title: 'Budget & Governance' },
  { id: 5, title: '8 Agency Essentials' },
];

const EXTRACTION_STEPS = [
  'Parsing intent & entities',
  'Mapping deliverables & ownership',
  'Checking out-of-scope traps & risks',
  'Calculating 7-dimension readiness score',
];

function defaultMilestones(): Milestone[] {
  return [
    {
      id: makeId('ms'),
      phase: 'Discovery & Scope Lock',
      targetWindow: 'Week 1',
      output: 'Approved requirements & asset inventory',
      completed: false,
    },
    {
      id: makeId('ms'),
      phase: 'UX Wireframes & Visual Design',
      targetWindow: 'Week 2',
      output: 'Interactive prototype & design approval',
      completed: false,
    },
    {
      id: makeId('ms'),
      phase: 'Core Engineering & Integration',
      targetWindow: 'Weeks 3–4',
      output: 'Staging build ready for internal review',
      completed: false,
    },
    {
      id: makeId('ms'),
      phase: 'QA, Handover & Launch',
      targetWindow: 'Week 5',
      output: 'Live deployment & handover walkthrough',
      completed: false,
    },
  ];
}

export function NewBriefPage() {
  const { navigate } = useRouter();
  const { user, authMode, setGuestPreviewBrief, showToast } = useApp();

  const isGuest = authMode === 'guest';
  const [mode, setMode] = useState<IntakeMode>('wizard');

  // Paste mode state
  const [rawInput, setRawInput] = useState('');
  const [strictness, setStrictness] = useState<ExtractionStrictness>('balanced');
  const [extractingStep, setExtractingStep] = useState<number | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);

  // Wizard state
  const [step, setStep] = useState(1);
  const [savingWizard, setSavingWizard] = useState(false);
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [projectType, setProjectType] = useState('Web App');
  const [executiveSummary, setExecutiveSummary] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [primaryStakeholder, setPrimaryStakeholder] = useState('');
  const [communicationChannel, setCommunicationChannel] = useState('Weekly call + Slack / Email');

  const [goals, setGoals] = useState<string[]>(['', '', '', '', '', '']);
  const [goalMetrics, setGoalMetrics] = useState<string[]>(['', '', '', '', '', '']);

  const [deliverables, setDeliverables] = useState<Deliverable[]>([
    { id: makeId('del'), title: '', description: '', owner: 'agency', included: true },
    { id: makeId('del'), title: '', description: '', owner: 'agency', included: true },
    { id: makeId('del'), title: '', description: '', owner: 'agency', included: true },
    { id: makeId('del'), title: '', description: '', owner: 'shared', included: true },
    { id: makeId('del'), title: '', description: '', owner: 'agency', included: true },
  ]);
  const [outOfScope, setOutOfScope] = useState<string[]>([]);
  const [customOutItem, setCustomOutItem] = useState('');

  const [budgetRange, setBudgetRange] = useState('');
  const [paymentTerms, setPaymentTerms] = useState(PAYMENT_TERMS_PRESETS[0]);
  const [kickoffDate, setKickoffDate] = useState('');
  const [deadline, setDeadline] = useState('');
  const [revisionPolicy, setRevisionPolicy] = useState(REVISION_POLICY_PRESETS[0]);
  const [supportWindow, setSupportWindow] = useState(SUPPORT_WINDOW_PRESETS[0]);

  const [essentials, setEssentials] = useState<EssentialItem[]>(createDefaultEssentials());
  const [wizardRawSource, setWizardRawSource] = useState('');
  const [wizardError, setWizardError] = useState<string | null>(null);

  const filledGoalsCount = useMemo(
    () => goals.filter((g) => g.trim().length > 0).length,
    [goals]
  );
  const filledScopesCount = useMemo(
    () => deliverables.filter((d) => d.included && d.title.trim().length > 0).length,
    [deliverables]
  );
  const checkedEssentialsCount = useMemo(
    () => essentials.filter((e) => e.completed).length,
    [essentials]
  );

  const buildDraftBrief = (): BriefDocument => {
    const cleanGoals: string[] = [];
    const cleanMetrics: string[] = [];
    goals.forEach((g, idx) => {
      if (g.trim()) {
        cleanGoals.push(g.trim());
        cleanMetrics.push((goalMetrics[idx] ?? '').trim());
      }
    });
    const cleanDeliverables = deliverables.filter((d) => d.title.trim().length > 0);
    const now = new Date().toISOString();

    const base: BriefDocument = {
      id: makeId(isGuest ? 'gst' : 'brf'),
      ownerId: isGuest ? GUEST_OWNER_ID : user?.uid ?? 'demo-preview',
      shareId: '',
      title: title.trim() || `${clientName.trim() || 'New'} ${projectType} Brief`,
      clientName: clientName.trim() || 'Client TBD',
      projectType: projectType.trim() || 'Web App',
      status: 'draft',
      strictness,
      readinessScore: 0,
      rawInput:
        wizardRawSource ||
        rawInput.trim() ||
        `Structured intake created for ${clientName.trim() || 'Client'} (${projectType}). Goals: ${cleanGoals.join('; ')}`,
      createdAt: now,
      updatedAt: now,
      executiveSummary:
        executiveSummary.trim() ||
        `${projectType} engagement for ${clientName.trim() || 'the client'} defining ${cleanGoals.length} goals and ${cleanDeliverables.length} core deliverables.`,
      goals: cleanGoals,
      goalMetrics: cleanMetrics,
      targetAudience: targetAudience.trim() || 'Primary customers and internal stakeholders',
      budgetRange: budgetRange.trim() || 'Not specified',
      deadline: deadline.trim() || 'Not specified',
      paymentTerms: paymentTerms.trim(),
      kickoffDate: kickoffDate.trim(),
      revisionPolicy: revisionPolicy.trim(),
      supportWindow: supportWindow.trim(),
      primaryStakeholder: primaryStakeholder.trim(),
      communicationChannel: communicationChannel.trim(),
      deliverables: cleanDeliverables,
      outOfScope: outOfScope.map((o) => o.trim()).filter(Boolean),
      milestones: defaultMilestones(),
      risks: [],
      gapQuestions: [],
      essentials,
      hasApproval: false,
      approvalName: '',
      approvalNote: '',
      approvalAt: '',
    };

    const scoreRes = calculateReadinessScore(base);
    base.readinessScore = scoreRes.score;
    base.status = scoreRes.score >= 80 ? 'ready' : scoreRes.score >= 50 ? 'needs_review' : 'draft';
    return base;
  };

  const liveScore = useMemo(() => {
    const cleanGoals = goals.map((g) => g.trim()).filter(Boolean);
    const cleanDeliverables = deliverables.filter((d) => d.title.trim().length > 0);
    return calculateReadinessScore({
      executiveSummary: executiveSummary.trim(),
      goals: cleanGoals,
      budgetRange: budgetRange.trim() || 'Not specified',
      deadline: deadline.trim() || 'Not specified',
      paymentTerms: paymentTerms.trim(),
      kickoffDate: kickoffDate.trim(),
      deliverables: cleanDeliverables,
      outOfScope,
      milestones: defaultMilestones(),
      gapQuestions: [],
      essentials,
    });
  }, [executiveSummary, goals, budgetRange, deadline, paymentTerms, kickoffDate, deliverables, outOfScope, essentials]);

  const persistBriefAndNavigate = async (brief: BriefDocument, note: string) => {
    if (isGuest) {
      const saved = saveGuestBrief({ ...brief, id: makeId('gst') }, 'Initial intake');
      showToast(`${note} (saved in this browser)`);
      navigate(`/brief/${saved.id}`);
      return;
    }
    if (user && (user.emailVerified || !user.providerData.some((p) => p.providerId === 'password'))) {
      const saved = await createBrief(brief);
      showToast(`${note} and synced to cloud.`);
      navigate(`/brief/${saved.id}`);
      return;
    }
    const previewBrief = { ...brief, id: 'preview' };
    setGuestPreviewBrief(previewBrief);
    showToast(`${note}. Save it to keep it.`);
    navigate('/brief/preview');
  };

  const loadSample = (key: string) => {
    const sample = SAMPLE_INPUTS.find((s) => s.key === key);
    if (!sample) return;
    setRawInput(sample.rawInput);
    setClientName(sample.clientName);
    setTitle(sample.projectTitle);
    setPasteError(null);
    showToast(`Loaded "${sample.label}" sample note`, 'info');
  };

  const handleExtractIntoWizard = async () => {
    setPasteError(null);
    const trimmed = rawInput.trim();
    if (trimmed.length < MIN_RAW_INPUT_LENGTH) {
      setPasteError(`Enter at least ${MIN_RAW_INPUT_LENGTH} characters before extracting.`);
      return;
    }
    setExtractingStep(0);
    try {
      const { brief, engine, processingTimeMs } = await extractBriefViaApi(trimmed, {
        ownerId: isGuest ? GUEST_OWNER_ID : user?.uid ?? 'demo-preview',
        clientName: clientName.trim() || undefined,
        projectTitle: title.trim() || undefined,
        strictness,
      });

      setTitle(brief.title);
      setClientName(brief.clientName);
      setProjectType(brief.projectType);
      setExecutiveSummary(brief.executiveSummary);
      setTargetAudience(brief.targetAudience);
      setPrimaryStakeholder(brief.primaryStakeholder || '');
      setCommunicationChannel(brief.communicationChannel || 'Weekly call + Slack / Email');
      setBudgetRange(brief.budgetRange.startsWith('Not specified') ? '' : brief.budgetRange);
      setDeadline(brief.deadline.startsWith('Not specified') ? '' : brief.deadline);
      setPaymentTerms(brief.paymentTerms || PAYMENT_TERMS_PRESETS[0]);
      setKickoffDate(brief.kickoffDate || '');
      setRevisionPolicy(brief.revisionPolicy || REVISION_POLICY_PRESETS[0]);
      setSupportWindow(brief.supportWindow || SUPPORT_WINDOW_PRESETS[0]);

      const nextGoals = [...brief.goals];
      while (nextGoals.length < REQUIRED_GOALS_COUNT) nextGoals.push('');
      setGoals(nextGoals.slice(0, 8));
      setGoalMetrics(nextGoals.slice(0, 8).map((_, idx) => brief.goalMetrics?.[idx] || ''));

      const nextScopes = [...brief.deliverables.filter((d) => d.included)];
      while (nextScopes.length < REQUIRED_SCOPES_COUNT) {
        nextScopes.push({
          id: makeId('del'),
          title: '',
          description: '',
          owner: 'agency',
          included: true,
        });
      }
      setDeliverables(nextScopes);
      setOutOfScope(brief.outOfScope);
      setEssentials(brief.essentials);
      setWizardRawSource(brief.rawInput);
      setStep(1);
      setMode('wizard');
      showToast(
        engine === 'ai'
          ? `AI extracted & pre-filled wizard in ${processingTimeMs}ms!`
          : `Pre-filled wizard using local parser in ${processingTimeMs}ms!`
      );
    } finally {
      setExtractingStep(null);
    }
  };

  const handleDirectGenerate = async () => {
    setPasteError(null);
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setPasteError('Paste client notes, an email, or upload a .txt / .md / .eml file first.');
      return;
    }
    if (trimmed.length < MIN_RAW_INPUT_LENGTH) {
      setPasteError(`Please enter at least ${MIN_RAW_INPUT_LENGTH} characters so the parser has enough context.`);
      return;
    }
    if (trimmed.length > MAX_RAW_INPUT_LENGTH) {
      setPasteError(`Input exceeds the ${MAX_RAW_INPUT_LENGTH.toLocaleString()} character limit.`);
      return;
    }

    setExtractingStep(0);
    const extractPromise = extractBriefViaApi(trimmed, {
      ownerId: isGuest ? GUEST_OWNER_ID : user?.uid ?? 'demo-preview',
      clientName: clientName.trim() || undefined,
      projectTitle: title.trim() || undefined,
      strictness,
    });

    for (let i = 0; i < EXTRACTION_STEPS.length; i++) {
      setExtractingStep(i);
      await new Promise((r) => setTimeout(r, 110));
    }

    const { brief, engine, processingTimeMs } = await extractPromise;

    try {
      const label =
        engine === 'ai'
          ? `Brief extracted with AI in ${processingTimeMs}ms`
          : `Brief generated via local fallback in ${processingTimeMs}ms`;
      await persistBriefAndNavigate(brief, label);
    } catch (err) {
      console.error(err);
      setPasteError('Could not save the brief. Check your browser storage and try again.');
    } finally {
      setExtractingStep(null);
    }
  };

  const handleCreateFromWizard = async () => {
    setWizardError(null);
    if (!title.trim() && !clientName.trim()) {
      setWizardError('Add a Project Title or Client Name in Step 1 first.');
      setStep(1);
      return;
    }
    setSavingWizard(true);
    try {
      const brief = buildDraftBrief();
      await persistBriefAndNavigate(brief, 'Structured brief created');
    } catch (err) {
      console.error(err);
      setWizardError('Could not save your brief. Check your browser storage and try again.');
    } finally {
      setSavingWizard(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            Smart Intake Studio
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Build a complete 6-goal, 5-scope, 8-essential brief using the guided wizard or paste raw notes directly.
          </p>
        </div>

        {/* Dual-mode switcher */}
        <div
          className="inline-flex p-1 bg-slate-200/80 dark:bg-slate-800 rounded-lg self-start shrink-0"
          role="tablist"
          aria-label="Intake mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'wizard'}
            onClick={() => setMode('wizard')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'wizard'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Guided Wizard
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'paste'}
            onClick={() => setMode('paste')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'paste'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Paste Raw Note
          </button>
        </div>
      </div>

      {mode === 'paste' ? (
        <div className="space-y-5">
          {/* Sample Loaders */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              One-click messy client notes
            </p>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_INPUTS.map((sample) => (
                <button
                  key={sample.key}
                  type="button"
                  onClick={() => loadSample(sample.key)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 rounded-lg text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>{sample.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="raw-client-notes"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Raw Client Input (AI Extraction with Instant Local Fallback)
                </label>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {rawInput.length.toLocaleString()} / {MAX_RAW_INPUT_LENGTH.toLocaleString()} chars
                </span>
              </div>
              <textarea
                id="raw-client-notes"
                value={rawInput}
                onChange={(e) => {
                  setRawInput(e.target.value);
                  if (pasteError) setPasteError(null);
                }}
                rows={9}
                placeholder="Paste messy discovery call notes, WhatsApp messages, emails, or transcripts..."
                className="w-full p-4 font-mono text-sm leading-relaxed bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-y"
              />
            </div>

            <IntakeDropzone
              onFileTextLoaded={(text, name) => {
                setRawInput(text.slice(0, MAX_RAW_INPUT_LENGTH));
                setPasteError(null);
                showToast(`Loaded text from ${name}`);
              }}
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-1.5">
                <label htmlFor="meta-client" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Client Name (optional)
                </label>
                <input
                  id="meta-client"
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="e.g. CarePlus Health"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="meta-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Project Title (optional)
                </label>
                <input
                  id="meta-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Clinic Booking App"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Guardrail Strictness
                </span>
                <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setStrictness('balanced')}
                    className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      strictness === 'balanced'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Balanced
                  </button>
                  <button
                    type="button"
                    onClick={() => setStrictness('strict')}
                    className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      strictness === 'strict'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Strict
                  </button>
                </div>
              </div>
            </div>

            {pasteError && (
              <div
                role="alert"
                className="flex items-center gap-2 text-xs text-red-700 dark:text-red-400 px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{pasteError}</span>
              </div>
            )}

            {extractingStep !== null && (
              <div className="p-4 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 space-y-2">
                {EXTRACTION_STEPS.map((label, idx) => (
                  <div
                    key={label}
                    className={`flex items-center gap-2.5 text-xs font-medium ${
                      idx < extractingStep
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : idx === extractingStep
                        ? 'text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-400'
                    }`}
                  >
                    {idx < extractingStep ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : idx === extractingStep ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-current shrink-0" />
                    )}
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void handleExtractIntoWizard()}
                disabled={extractingStep !== null}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-950 rounded-lg transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Extract &amp; Review in Wizard
              </button>
              <button
                type="button"
                onClick={() => void handleDirectGenerate()}
                disabled={extractingStep !== null}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {extractingStep !== null ? 'Extracting...' : 'Generate Brief Now'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Guided 5-Step Intake Wizard */
        <div className="space-y-5">
          {/* Step Progress Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {WIZARD_STEPS.map((s) => {
              const active = step === s.id;
              const completed = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-500 text-indigo-900 dark:text-indigo-100'
                      : completed
                      ? 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-800 text-slate-800 dark:text-slate-200'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span>0{s.id}</span>
                    {completed && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                  </div>
                  <p className="text-xs font-semibold mt-1 leading-tight">{s.title}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                      1. Project Overview &amp; Stakeholders
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Establish clear ownership and business context before locking scope.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Project Title *
                      </label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="e.g. Northwind Portal Redesign"
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Client / Organization *
                      </label>
                      <input
                        type="text"
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        placeholder="e.g. Northwind Logistics"
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Project Type
                      </label>
                      <select
                        value={projectType}
                        onChange={(e) => setProjectType(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      >
                        <option>Web App</option>
                        <option>E-Commerce Redesign</option>
                        <option>SaaS MVP</option>
                        <option>Mobile App</option>
                        <option>Brand &amp; Website</option>
                        <option>Internal Tool / Automation</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Primary Decision-Maker
                      </label>
                      <input
                        type="text"
                        value={primaryStakeholder}
                        onChange={(e) => setPrimaryStakeholder(e.target.value)}
                        placeholder="e.g. Maya Patel (VP Product)"
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Executive Summary (40+ chars for full score)
                    </label>
                    <textarea
                      value={executiveSummary}
                      onChange={(e) => setExecutiveSummary(e.target.value)}
                      rows={3}
                      placeholder="What business problem are we solving, for whom, and what does launch success look like?"
                      className="w-full px-3 py-2 text-xs leading-relaxed bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Target Audience
                      </label>
                      <input
                        type="text"
                        value={targetAudience}
                        onChange={(e) => setTargetAudience(e.target.value)}
                        placeholder="e.g. Operations managers on desktop & tablet"
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Communication Channel
                      </label>
                      <input
                        type="text"
                        value={communicationChannel}
                        onChange={(e) => setCommunicationChannel(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                        2. Define 6 Project Goals &amp; Metrics
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Each goal earns +2 readiness points (up to 6 goals = 12 pts).
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {filledGoalsCount} / {REQUIRED_GOALS_COUNT} goals
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {goals.map((g, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <span className="sm:col-span-1 font-mono text-xs text-slate-400 tabular-nums">
                          G-{idx + 1}
                        </span>
                        <input
                          type="text"
                          value={g}
                          onChange={(e) => {
                            const next = [...goals];
                            next[idx] = e.target.value;
                            setGoals(next);
                          }}
                          placeholder={`Goal #${idx + 1} objective...`}
                          className="sm:col-span-7 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="text"
                          value={goalMetrics[idx] ?? ''}
                          onChange={(e) => {
                            const next = [...goalMetrics];
                            next[idx] = e.target.value;
                            setGoalMetrics(next);
                          }}
                          placeholder="KPI / metric (optional)"
                          className="sm:col-span-4 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setGoals(GOAL_STARTERS.slice(0, 6));
                        setGoalMetrics([
                          'Live by target launch',
                          '+15% conversion rate',
                          '-30% manual hours',
                          'Client sign-off',
                          'GA4 events verified',
                          '0 unpaid scope creep',
                        ]);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 rounded-lg cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Fill 6 Starter Goals
                    </button>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                        3. Lock 5 Scope Deliverables &amp; Exclusions
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Define at least 5 core scopes and 2 out-of-scope guardrails.
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {filledScopesCount} / {REQUIRED_SCOPES_COUNT} scopes
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {deliverables.map((d, idx) => (
                      <div
                        key={d.id}
                        className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 space-y-2"
                      >
                        <div className="flex flex-col sm:flex-row gap-2">
                          <span className="font-mono text-xs text-slate-400 self-center shrink-0">
                            S-{idx + 1}
                          </span>
                          <input
                            type="text"
                            value={d.title}
                            onChange={(e) =>
                              setDeliverables((prev) =>
                                prev.map((x) => (x.id === d.id ? { ...x, title: e.target.value } : x))
                              )
                            }
                            placeholder={`Deliverable #${idx + 1} title...`}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                          />
                          <select
                            value={d.owner}
                            onChange={(e) =>
                              setDeliverables((prev) =>
                                prev.map((x) =>
                                  x.id === d.id
                                    ? { ...x, owner: e.target.value as DeliverableOwner }
                                    : x
                                )
                              )
                            }
                            aria-label="Deliverable owner"
                            className="px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300"
                          >
                            <option value="agency">Agency</option>
                            <option value="client">Client</option>
                            <option value="shared">Shared</option>
                          </select>
                          {deliverables.length > 5 && (
                            <button
                              type="button"
                              onClick={() => setDeliverables((prev) => prev.filter((x) => x.id !== d.id))}
                              aria-label="Remove scope"
                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={d.description}
                          onChange={(e) =>
                            setDeliverables((prev) =>
                              prev.map((x) =>
                                x.id === d.id ? { ...x, description: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Acceptance criteria or short description..."
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-700 dark:text-slate-300"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDeliverables((prev) => [
                          ...prev,
                          { id: makeId('del'), title: '', description: '', owner: 'agency', included: true },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Deliverable
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeliverables(
                          RECOMMENDED_EXTRA_SCOPES.map((s) => ({
                            id: makeId('del'),
                            title: s.title,
                            description: s.description,
                            owner: s.owner,
                            included: true,
                          }))
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 rounded-lg cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Fill 5 Recommended Scopes
                    </button>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Out-of-Scope Guardrails ({outOfScope.length}/2 recommended)
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {OUT_OF_SCOPE_PRESETS.map((preset) => {
                        const selected = outOfScope.includes(preset);
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              setOutOfScope((prev) =>
                                selected ? prev.filter((x) => x !== preset) : [...prev, preset]
                              )
                            }
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 text-amber-900 dark:text-amber-200'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-amber-300'
                            }`}
                          >
                            {selected ? '✓ ' : '+ '}
                            {preset}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customOutItem}
                        onChange={(e) => setCustomOutItem(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && customOutItem.trim()) {
                            setOutOfScope((prev) => [...prev, customOutItem.trim()]);
                            setCustomOutItem('');
                          }
                        }}
                        placeholder="Add custom out-of-scope item..."
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!customOutItem.trim()) return;
                          setOutOfScope((prev) => [...prev, customOutItem.trim()]);
                          setCustomOutItem('');
                        }}
                        className="px-3 py-1.5 text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer"
                      >
                        Exclude
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                      4. Budget, Schedule &amp; Governance Terms
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Lock payment triggers, kickoff window, revision limits, and warranty terms.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Approved Budget Range
                      </label>
                      <input
                        type="text"
                        value={budgetRange}
                        onChange={(e) => setBudgetRange(e.target.value)}
                        placeholder="e.g. $8,500 – $12,000 or ₹2.5L"
                        className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Target Deadline
                      </label>
                      <input
                        type="text"
                        value={deadline}
                        onChange={(e) => setDeadline(e.target.value)}
                        placeholder="e.g. 6 weeks (Q2 Launch)"
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Expected Kickoff Date / Window
                      </label>
                      <input
                        type="text"
                        value={kickoffDate}
                        onChange={(e) => setKickoffDate(e.target.value)}
                        placeholder="e.g. Next Monday / Jan 12, 2027"
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Payment Schedule
                    </label>
                    <input
                      type="text"
                      value={paymentTerms}
                      onChange={(e) => setPaymentTerms(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {PAYMENT_TERMS_PRESETS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPaymentTerms(p)}
                          className="text-[11px] px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Revision &amp; Change-Order Policy
                    </label>
                    <input
                      type="text"
                      value={revisionPolicy}
                      onChange={(e) => setRevisionPolicy(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Post-Launch Support &amp; Handover
                    </label>
                    <input
                      type="text"
                      value={supportWindow}
                      onChange={(e) => setSupportWindow(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                        5. Universal Agency Essentials (8 Checks)
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Standard pre-launch controls for every project (+12 pts total).
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {checkedEssentialsCount} / {REQUIRED_ESSENTIALS_COUNT} confirmed
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {essentials.map((item) => (
                      <div
                        key={item.id}
                        className={`p-3 rounded-lg border transition-colors space-y-2 ${
                          item.completed
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
                            : 'bg-slate-50/70 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setEssentials((prev) =>
                              prev.map((x) =>
                                x.id === item.id ? { ...x, completed: !x.completed } : x
                              )
                            )
                          }
                          className="w-full flex items-start gap-2.5 text-left cursor-pointer"
                        >
                          <span
                            className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              item.completed
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                            }`}
                          >
                            {item.completed && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {item.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {item.description}
                            </p>
                          </div>
                        </button>
                        <input
                          type="text"
                          value={item.note}
                          onChange={(e) =>
                            setEssentials((prev) =>
                              prev.map((x) =>
                                x.id === item.id ? { ...x, note: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Optional confirmation note or owner..."
                          className="w-full px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {wizardError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 text-xs text-red-700 dark:text-red-400 px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{wizardError}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                  disabled={step === 1}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 rounded-lg cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                {step < 5 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.min(5, s + 1))}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                  >
                    Next Step
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleCreateFromWizard()}
                    disabled={savingWizard}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {savingWizard ? 'Saving Brief...' : 'Create Project Brief'}
                  </button>
                )}
              </div>
            </div>

            {/* Live Readiness Preview Sidebar */}
            <aside className="lg:col-span-4 lg:sticky lg:top-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-4">
                <ReadinessGauge score={liveScore.score} size="md" />
                <div>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Predicted Score
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {liveScore.grade}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {filledGoalsCount}/6 goals · {filledScopesCount}/5 scopes · {checkedEssentialsCount}/8 ess.
                  </p>
                </div>
              </div>
              <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                {liveScore.breakdown.map((dim) => (
                  <div key={dim.key} className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-600 dark:text-slate-400">{dim.label}</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {dim.earned}/{dim.max}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.round((dim.earned / dim.max) * 100)}%`,
                          backgroundColor: dim.met ? '#059669' : '#4F46E5',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
