import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  CloudUpload,
  FileDown,
  FileText,
  History,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { ExportModal } from '../components/ExportModal';
import { GapDetectorPanel } from '../components/GapDetectorPanel';
import { PrintableBriefReport } from '../components/PrintableBriefReport';
import { ReadinessGauge } from '../components/ReadinessGauge';
import { RecommendationsPanel } from '../components/RecommendationsPanel';
import { VersionHistoryDrawer } from '../components/VersionHistoryDrawer';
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
  generateRecommendations,
  normalizeEssentials,
} from '../lib/essentials';
import { copyToClipboard, generateFollowUpEmail } from '../lib/exportUtils';
import { makeId } from '../lib/extractor';
import {
  createBrief,
  getBriefById,
  reconcileClientResponses,
  updateBriefContent,
} from '../lib/firestoreService';
import { getGuestBriefById, saveGuestBrief } from '../lib/guestStore';
import { pullShareResponses } from '../lib/shareApi';
import { useRouter } from '../lib/router';
import {
  calculateReadinessScore,
  deriveStatusFromScore,
  getScoreTone,
} from '../lib/scoring';
import type {
  BriefDocument,
  DeliverableOwner,
  GapCategory,
  RecommendationFixType,
  RiskLevel,
} from '../lib/types';

export function BriefEditorPage({ briefId }: { briefId: string }) {
  const { navigate } = useRouter();
  const {
    user,
    authReady,
    authMode,
    setAuthModalOpen,
    guestPreviewBrief,
    setGuestPreviewBrief,
    showToast,
  } = useApp();

  const isPreview = briefId === 'preview';
  const isGuestBrief = briefId.startsWith('gst-') || (authMode === 'guest' && !isPreview);

  // Bring in client approvals and revision notes on load and when the tab regains focus
  useEffect(() => {
    if (!isGuestBrief) return;
    const sync = async () => {
      const shareId = getGuestBriefById(briefId)?.shareId;
      if (shareId && (await pullShareResponses(shareId))) {
        const fresh = getGuestBriefById(briefId);
        if (fresh) setBrief(fresh);
      }
    };
    void sync();
    window.addEventListener('focus', sync);
    return () => window.removeEventListener('focus', sync);
  }, [briefId, isGuestBrief]);

  const [brief, setBrief] = useState<BriefDocument | null>(
    isPreview ? guestPreviewBrief : null
  );
  const [loading, setLoading] = useState(!isPreview);
  const [notFound, setNotFound] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');

  // Panels / modals
  const [sourceDrawerOpen, setSourceDrawerOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [pdfIncludeInternal, setPdfIncludeInternal] = useState(false);
  const [essentialsExpanded, setEssentialsExpanded] = useState(false);

  // Add item inputs
  const [newGoal, setNewGoal] = useState('');
  const [newGoalMetric, setNewGoalMetric] = useState('');
  const [newDeliverableTitle, setNewDeliverableTitle] = useState('');
  const [newDeliverableOwner, setNewDeliverableOwner] = useState<DeliverableOwner>('agency');
  const [newOutItem, setNewOutItem] = useState('');
  const [newMilestone, setNewMilestone] = useState({ phase: '', targetWindow: '', output: '' });
  const [newRisk, setNewRisk] = useState<{ title: string; level: RiskLevel; mitigation: string }>({
    title: '',
    level: 'medium',
    mitigation: '',
  });

  const saveTimerRef = useRef<number | null>(null);
  const budgetInputRef = useRef<HTMLInputElement | null>(null);
  const deadlineInputRef = useRef<HTMLInputElement | null>(null);
  const stakeholderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isPreview) {
      if (guestPreviewBrief) {
        setBrief({
          ...guestPreviewBrief,
          essentials: normalizeEssentials(guestPreviewBrief.essentials),
        });
        setNotFound(false);
      } else {
        setNotFound(true);
      }
      setLoading(false);
      return;
    }

    if (isGuestBrief) {
      const found = getGuestBriefById(briefId);
      if (found) {
        setBrief(found);
        setNotFound(false);
      } else {
        setNotFound(true);
      }
      setLoading(false);
      return;
    }

    if (!authReady) return;
    if (!user) {
      setLoading(false);
      setNotFound(true);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setNotFound(false);

    (async () => {
      try {
        const fetched = await getBriefById(briefId);
        if (cancelled) return;
        if (!fetched) {
          setNotFound(true);
          setBrief(null);
          return;
        }
        const normalized: BriefDocument = {
          ...fetched,
          essentials: normalizeEssentials(fetched.essentials),
        };
        setBrief(normalized);
        if (normalized.shareId) {
          const { updatedBrief, appliedCount } = await reconcileClientResponses(normalized);
          if (!cancelled && appliedCount > 0) {
            setBrief(updatedBrief);
            showToast(
              `Synced ${appliedCount} client response${appliedCount === 1 ? '' : 's'} from share link!`,
              'info'
            );
          }
        }
      } catch (err) {
        console.error(err);
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [briefId, isPreview, isGuestBrief, guestPreviewBrief, authReady, user, showToast]);

  const scheduleSave = useCallback(
    (nextBrief: BriefDocument) => {
      if (isPreview) {
        setGuestPreviewBrief(nextBrief);
        setSaveState('saved');
        return;
      }
      if (isGuestBrief) {
        saveGuestBrief(nextBrief);
        setSaveState('saved');
        return;
      }
      if (!user) return;
      setSaveState('dirty');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(async () => {
        setSaveState('saving');
        try {
          await updateBriefContent(nextBrief);
          setSaveState('saved');
        } catch (err) {
          console.error(err);
          setSaveState('dirty');
          showToast('Failed to sync changes to cloud.', 'error');
        }
      }, 1200);
    },
    [isPreview, isGuestBrief, setGuestPreviewBrief, user, showToast]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const updateBrief = useCallback(
    (updater: (prev: BriefDocument) => BriefDocument) => {
      setBrief((prev) => {
        if (!prev) return prev;
        const draft = updater(prev);
        const { score } = calculateReadinessScore(draft);
        const openGaps = draft.gapQuestions.filter((q) => !q.answered).length;
        const updated: BriefDocument = {
          ...draft,
          readinessScore: score,
          status: deriveStatusFromScore(draft.status, score, openGaps),
          updatedAt: new Date().toISOString(),
        };
        scheduleSave(updated);
        return updated;
      });
    },
    [scheduleSave]
  );

  const handleManualSave = async () => {
    if (!brief) return;
    if (isPreview) {
      if (!user) {
        setAuthModalOpen(true);
        return;
      }
      try {
        const saved = await createBrief({
          ...brief,
          id: makeId('brf'),
          ownerId: user.uid,
        });
        setGuestPreviewBrief(null);
        showToast('Saved preview brief to your cloud workspace!');
        navigate(`/brief/${saved.id}`, { replace: true });
      } catch (err) {
        console.error(err);
        showToast('Could not save brief to cloud.', 'error');
      }
      return;
    }

    if (isGuestBrief) {
      saveGuestBrief(brief);
      setSaveState('saved');
      showToast('Saved in this browser');
      return;
    }

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSaveState('saving');
    try {
      await updateBriefContent(brief);
      setSaveState('saved');
      showToast('Changes saved to cloud');
    } catch (err) {
      console.error(err);
      setSaveState('dirty');
      showToast('Could not save changes.', 'error');
    }
  };

  const scrollToElement = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleApplyRecommendationFix = (fixType: RecommendationFixType) => {
    if (!brief) return;
    switch (fixType) {
      case 'add_goals': {
        updateBrief((prev) => {
          const existingLower = new Set(prev.goals.map((g) => g.trim().toLowerCase()));
          const additions = GOAL_STARTERS.filter((g) => !existingLower.has(g.toLowerCase()));
          const nextGoals = [...prev.goals];
          const nextMetrics = [...(prev.goalMetrics ?? [])];
          for (const g of additions) {
            if (nextGoals.length >= REQUIRED_GOALS_COUNT) break;
            nextGoals.push(g);
            nextMetrics.push('Confirm KPI target at kickoff');
          }
          return { ...prev, goals: nextGoals, goalMetrics: nextMetrics };
        });
        showToast('Added starter goals to hit the 6-goal target!');
        break;
      }
      case 'add_scopes': {
        updateBrief((prev) => {
          const included = prev.deliverables.filter((d) => d.included);
          const existingTitles = new Set(prev.deliverables.map((d) => d.title.toLowerCase()));
          const toAdd = RECOMMENDED_EXTRA_SCOPES.filter(
            (s) => !existingTitles.has(s.title.toLowerCase())
          );
          let needed = Math.max(0, REQUIRED_SCOPES_COUNT - included.length);
          if (needed === 0) needed = 1;
          const nextDeliverables = [...prev.deliverables];
          for (const s of toAdd.slice(0, needed)) {
            nextDeliverables.push({
              id: makeId('del'),
              title: s.title,
              description: s.description,
              owner: s.owner,
              included: true,
            });
          }
          return { ...prev, deliverables: nextDeliverables };
        });
        showToast('Added recommended agency deliverables!');
        break;
      }
      case 'add_out_of_scope': {
        updateBrief((prev) => {
          const existing = new Set(prev.outOfScope.map((x) => x.toLowerCase()));
          const next = [...prev.outOfScope];
          for (const p of OUT_OF_SCOPE_PRESETS) {
            if (next.length >= 2) break;
            if (!existing.has(p.toLowerCase())) next.push(p);
          }
          return { ...prev, outOfScope: next };
        });
        showToast('Added out-of-scope guardrails.');
        break;
      }
      case 'apply_payment_terms':
        updateBrief((prev) => ({ ...prev, paymentTerms: PAYMENT_TERMS_PRESETS[0] }));
        showToast('Applied 50/25/25 milestone payment schedule.');
        break;
      case 'apply_revision_policy':
        updateBrief((prev) => ({ ...prev, revisionPolicy: REVISION_POLICY_PRESETS[0] }));
        showToast('Applied 2-round revision policy.');
        break;
      case 'apply_support_window':
        updateBrief((prev) => ({ ...prev, supportWindow: SUPPORT_WINDOW_PRESETS[0] }));
        showToast('Applied 30-day post-launch warranty.');
        break;
      case 'apply_kickoff':
        updateBrief((prev) => ({ ...prev, kickoffDate: 'Next Monday (upon sign-off)' }));
        showToast('Set expected kickoff window.');
        break;
      case 'apply_milestones': {
        updateBrief((prev) => {
          const std = [
            { phase: 'Discovery & Scope Lock', targetWindow: 'Week 1', output: 'Signed brief & asset checklist' },
            { phase: 'UX Wireframes & Visual Design', targetWindow: 'Week 2', output: 'Clickable prototype approved' },
            { phase: 'Core Build & Integration', targetWindow: 'Weeks 3–4', output: 'Feature-complete staging link' },
            { phase: 'QA, Handover & Launch', targetWindow: 'Week 5', output: 'Production release & walkthrough' },
          ];
          const next = [...prev.milestones];
          for (const item of std) {
            if (next.length >= 4) break;
            if (!next.some((m) => m.phase.toLowerCase().includes(item.phase.split(' ')[0].toLowerCase()))) {
              next.push({ id: makeId('ms'), ...item, completed: false });
            }
          }
          return { ...prev, milestones: next };
        });
        showToast('Completed standard 4-phase milestone plan.');
        break;
      }
      case 'jump_budget':
        budgetInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        budgetInputRef.current?.focus();
        break;
      case 'jump_deadline':
        deadlineInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        deadlineInputRef.current?.focus();
        break;
      case 'jump_stakeholder':
        stakeholderInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        stakeholderInputRef.current?.focus();
        break;
      case 'jump_essentials':
        setEssentialsExpanded(true);
        scrollToElement('section-essentials');
        break;
      case 'jump_gaps':
        scrollToElement('section-gaps');
        break;
      case 'open_export':
        setExportModalOpen(true);
        break;
    }
  };

  const scoreResult = useMemo(
    () => (brief ? calculateReadinessScore(brief) : { score: 0, grade: 'Draft', breakdown: [] }),
    [brief]
  );

  const recommendations = useMemo(
    () => (brief ? generateRecommendations(brief) : []),
    [brief]
  );

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="h-10 w-72 bg-slate-200 dark:bg-slate-800 rounded-lg animate-pulse" />
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <div className="h-44 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
            <div className="h-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
          </div>
          <div className="lg:col-span-4 h-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (notFound || !brief) {
    return (
      <div className="max-w-xl mx-auto px-5 py-24 text-center">
        <p className="font-mono text-sm font-semibold text-indigo-600 dark:text-indigo-400">404</p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2">
          Brief not found
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
          {!user && !isPreview && !isGuestBrief
            ? 'Please sign in or enter Guest Workspace mode to open this brief.'
            : 'This brief may have been deleted or created in a different session.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Workspace
          </button>
          <button
            type="button"
            onClick={() => navigate('/new')}
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
          >
            Create New Brief
          </button>
        </div>
      </div>
    );
  }

  const tone = getScoreTone(scoreResult.score);
  const essentials = normalizeEssentials(brief.essentials);
  const inScopeCount = brief.deliverables.filter((d) => d.included).length;

  const handleCopyFollowUp = async () => {
    const emailText = generateFollowUpEmail(brief);
    const ok = await copyToClipboard(emailText);
    if (ok) {
      showToast('Copied polite follow-up email to clipboard');
    } else {
      showToast('Could not copy email to clipboard.', 'error');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      {/* Executive 12-Section Tabular Report (hidden on screen, crisp on print/PDF) */}
      <PrintableBriefReport brief={brief} includeInternal={pdfIncludeInternal} />

      {/* Studio Action Bar */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800 mb-6">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => navigate(isPreview ? '/' : '/dashboard')}
              className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {isPreview ? 'Home' : 'Workspace'}
            </button>
            <span aria-hidden="true">/</span>
            <span>{brief.projectType}</span>
            <span aria-hidden="true">·</span>
            <span className={`font-semibold ${tone.textClass}`}>
              {brief.status === 'approved'
                ? 'Approved'
                : brief.status === 'shared'
                ? 'Shared'
                : tone.label}
            </span>
            {isGuestBrief && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                  Saved locally
                </span>
              </>
            )}
            {isPreview && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                  Interactive Preview
                </span>
              </>
            )}
          </div>

          <input
            type="text"
            value={brief.title}
            onChange={(e) => updateBrief((prev) => ({ ...prev, title: e.target.value }))}
            aria-label="Project brief title"
            className="w-full font-display text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-800 focus:border-indigo-500 rounded-md px-1 -ml-1 py-0.5"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSourceDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Source
          </button>
          <button
            type="button"
            onClick={() => setHistoryDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            History
          </button>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            PDF / Export
          </button>
          <button
            type="button"
            onClick={() => void handleManualSave()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPreview ? (
              <>
                <CloudUpload className="w-3.5 h-3.5" />
                Save to Cloud
              </>
            ) : saveState === 'saving' ? (
              'Saving...'
            ) : saveState === 'dirty' ? (
              'Save Now'
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                Saved
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main 70 / 30 Editor Grid (hidden when printing so PrintableBriefReport owns print output) */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-5">
          {brief.hasApproval && (
            <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 flex items-start gap-3">
              <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0" />
              <div className="text-xs text-emerald-900 dark:text-emerald-200">
                <p className="font-semibold">
                  Approved by {brief.approvalName} · {new Date(brief.approvalAt).toLocaleString()}
                </p>
                {brief.approvalNote && (
                  <p className="mt-0.5 opacity-90">&ldquo;{brief.approvalNote}&rdquo;</p>
                )}
              </div>
            </div>
          )}

          {/* Executive Summary & Core Constraints */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Executive Summary &amp; Constraints
            </h2>
            <textarea
              value={brief.executiveSummary}
              onChange={(e) =>
                updateBrief((prev) => ({ ...prev, executiveSummary: e.target.value }))
              }
              rows={3}
              aria-label="Executive summary"
              placeholder="Summarize the business goal and core outcome..."
              className="w-full p-3 text-sm leading-relaxed bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 resize-y"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Client Name
                </label>
                <input
                  type="text"
                  value={brief.clientName}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, clientName: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Project Type
                </label>
                <input
                  type="text"
                  value={brief.projectType}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, projectType: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Budget Range (+8 pts)
                </label>
                <input
                  ref={budgetInputRef}
                  type="text"
                  value={brief.budgetRange}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, budgetRange: e.target.value }))
                  }
                  placeholder="e.g. $8,500"
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Deadline (+8 pts)
                </label>
                <input
                  ref={deadlineInputRef}
                  type="text"
                  value={brief.deadline}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, deadline: e.target.value }))
                  }
                  placeholder="e.g. 6 weeks (Q2)"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Target Audience
              </label>
              <input
                type="text"
                value={brief.targetAudience}
                onChange={(e) =>
                  updateBrief((prev) => ({ ...prev, targetAudience: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
              />
            </div>
          </section>

          {/* Commercial & Governance Terms */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Commercial &amp; Governance Terms
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Primary Stakeholder / Sign-Off Owner
                </label>
                <input
                  ref={stakeholderInputRef}
                  type="text"
                  value={brief.primaryStakeholder}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, primaryStakeholder: e.target.value }))
                  }
                  placeholder="e.g. Ananya Rao (Founder)"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Kickoff Window (+4 pts)
                </label>
                <input
                  type="text"
                  value={brief.kickoffDate}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, kickoffDate: e.target.value }))
                  }
                  placeholder="e.g. Next Monday / Jan 12"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Payment Terms (+4 pts)
                </label>
                <input
                  type="text"
                  value={brief.paymentTerms}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, paymentTerms: e.target.value }))
                  }
                  placeholder="e.g. 50% upfront · 25% mid · 25% pre-launch"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {PAYMENT_TERMS_PRESETS.slice(0, 2).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => updateBrief((prev) => ({ ...prev, paymentTerms: p }))}
                      className="text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 cursor-pointer"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Revision &amp; Change-Order Policy
                </label>
                <input
                  type="text"
                  value={brief.revisionPolicy}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, revisionPolicy: e.target.value }))
                  }
                  placeholder="e.g. 2 revision rounds per milestone"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Post-Launch Support &amp; Warranty
                </label>
                <input
                  type="text"
                  value={brief.supportWindow}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, supportWindow: e.target.value }))
                  }
                  placeholder="e.g. 30-day bug-fix warranty"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Communication Channel
                </label>
                <input
                  type="text"
                  value={brief.communicationChannel}
                  onChange={(e) =>
                    updateBrief((prev) => ({ ...prev, communicationChannel: e.target.value }))
                  }
                  placeholder="e.g. Slack + weekly video check-in"
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </section>

          {/* 6 Project Goals + Metrics */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Project Goals &amp; Success Metrics
              </h2>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  brief.goals.length >= REQUIRED_GOALS_COUNT
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {brief.goals.length} / {REQUIRED_GOALS_COUNT} goals
              </span>
            </div>

            <div className="space-y-2">
              {brief.goals.map((goal, idx) => (
                <div key={`${idx}-${goal.slice(0, 10)}`} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <span className="sm:col-span-1 font-mono text-xs text-slate-400 tabular-nums">
                    G-{idx + 1}
                  </span>
                  <input
                    type="text"
                    value={goal}
                    onChange={(e) =>
                      updateBrief((prev) => {
                        const goals = [...prev.goals];
                        goals[idx] = e.target.value;
                        return { ...prev, goals };
                      })
                    }
                    className="sm:col-span-6 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={brief.goalMetrics?.[idx] ?? ''}
                    onChange={(e) =>
                      updateBrief((prev) => {
                        const next = [...(prev.goalMetrics ?? [])];
                        while (next.length < prev.goals.length) next.push('');
                        next[idx] = e.target.value;
                        return { ...prev, goalMetrics: next };
                      })
                    }
                    placeholder="Target KPI..."
                    className="sm:col-span-4 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md text-slate-700 dark:text-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateBrief((prev) => ({
                        ...prev,
                        goals: prev.goals.filter((_, i) => i !== idx),
                        goalMetrics: (prev.goalMetrics ?? []).filter((_, i) => i !== idx),
                      }))
                    }
                    aria-label="Remove goal"
                    className="sm:col-span-1 w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-red-600 cursor-pointer justify-self-end"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newGoal}
                onChange={(e) => setNewGoal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newGoal.trim()) {
                    updateBrief((prev) => ({
                      ...prev,
                      goals: [...prev.goals, newGoal.trim()],
                      goalMetrics: [...(prev.goalMetrics ?? []), newGoalMetric.trim()],
                    }));
                    setNewGoal('');
                    setNewGoalMetric('');
                  }
                }}
                placeholder="Add a clear project goal..."
                className="sm:col-span-6 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={newGoalMetric}
                onChange={(e) => setNewGoalMetric(e.target.value)}
                placeholder="KPI / metric (optional)"
                className="sm:col-span-4 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newGoal.trim()) return;
                  updateBrief((prev) => ({
                    ...prev,
                    goals: [...prev.goals, newGoal.trim()],
                    goalMetrics: [...(prev.goalMetrics ?? []), newGoalMetric.trim()],
                  }));
                  setNewGoal('');
                  setNewGoalMetric('');
                }}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </section>

          {/* 5 Scopes & Out-of-Scope Guardrails */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Deliverables &amp; Scope Boundaries
              </h2>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  inScopeCount >= REQUIRED_SCOPES_COUNT
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {inScopeCount} / {REQUIRED_SCOPES_COUNT} scopes ·{' '}
                {brief.outOfScope.length + brief.deliverables.filter((d) => !d.included).length} excluded
              </span>
            </div>

            <div className="space-y-2.5">
              {brief.deliverables.map((del) => (
                <div
                  key={del.id}
                  className={`p-3 rounded-lg border transition-colors ${
                    del.included
                      ? 'bg-slate-50/70 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800'
                      : 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/50'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <input
                        type="text"
                        value={del.title}
                        onChange={(e) =>
                          updateBrief((prev) => ({
                            ...prev,
                            deliverables: prev.deliverables.map((item) =>
                              item.id === del.id ? { ...item, title: e.target.value } : item
                            ),
                          }))
                        }
                        className={`w-full text-sm font-semibold bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-700 rounded px-1 -ml-1 ${
                          del.included
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400 line-through'
                        }`}
                      />
                      <input
                        type="text"
                        value={del.description}
                        onChange={(e) =>
                          updateBrief((prev) => ({
                            ...prev,
                            deliverables: prev.deliverables.map((item) =>
                              item.id === del.id ? { ...item, description: e.target.value } : item
                            ),
                          }))
                        }
                        placeholder="Add short deliverable description..."
                        className="w-full text-xs text-slate-500 dark:text-slate-400 bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-700 rounded px-1 -ml-1"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={del.owner}
                        onChange={(e) =>
                          updateBrief((prev) => ({
                            ...prev,
                            deliverables: prev.deliverables.map((item) =>
                              item.id === del.id
                                ? { ...item, owner: e.target.value as DeliverableOwner }
                                : item
                            ),
                          }))
                        }
                        aria-label="Deliverable owner"
                        className="px-2 py-1 text-[11px] font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300"
                      >
                        <option value="agency">Agency</option>
                        <option value="client">Client</option>
                        <option value="shared">Shared</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          updateBrief((prev) => ({
                            ...prev,
                            deliverables: prev.deliverables.map((item) =>
                              item.id === del.id ? { ...item, included: !item.included } : item
                            ),
                          }))
                        }
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                          del.included
                            ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-950/60'
                            : 'text-amber-700 dark:text-amber-300 bg-amber-100/70 dark:bg-amber-950/60'
                        }`}
                      >
                        {del.included ? 'In Scope' : 'Out of Scope'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateBrief((prev) => ({
                            ...prev,
                            deliverables: prev.deliverables.filter((item) => item.id !== del.id),
                          }))
                        }
                        aria-label="Remove deliverable"
                        className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newDeliverableTitle}
                onChange={(e) => setNewDeliverableTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newDeliverableTitle.trim()) {
                    updateBrief((prev) => ({
                      ...prev,
                      deliverables: [
                        ...prev.deliverables,
                        {
                          id: makeId('del'),
                          title: newDeliverableTitle.trim(),
                          description: 'Added in brief editor',
                          owner: newDeliverableOwner,
                          included: true,
                        },
                      ],
                    }));
                    setNewDeliverableTitle('');
                  }
                }}
                placeholder="Add deliverable item..."
                className="flex-1 min-w-0 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <div className="flex gap-2">
                <select
                  value={newDeliverableOwner}
                  onChange={(e) => setNewDeliverableOwner(e.target.value as DeliverableOwner)}
                  className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200"
                >
                  <option value="agency">Agency</option>
                  <option value="client">Client</option>
                  <option value="shared">Shared</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (!newDeliverableTitle.trim()) return;
                    updateBrief((prev) => ({
                      ...prev,
                      deliverables: [
                        ...prev.deliverables,
                        {
                          id: makeId('del'),
                          title: newDeliverableTitle.trim(),
                          description: 'Added in brief editor',
                          owner: newDeliverableOwner,
                          included: true,
                        },
                      ],
                    }));
                    setNewDeliverableTitle('');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Explicitly Out of Scope (2+ Guardrails Recommended)
              </h3>
              <ul className="space-y-1.5">
                {brief.outOfScope.map((item, idx) => (
                  <li
                    key={`${idx}-${item.slice(0, 10)}`}
                    className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950/40"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateBrief((prev) => ({
                          ...prev,
                          outOfScope: prev.outOfScope.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="Remove out-of-scope item"
                      className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newOutItem}
                  onChange={(e) => setNewOutItem(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newOutItem.trim()) {
                      updateBrief((prev) => ({
                        ...prev,
                        outOfScope: [...prev.outOfScope, newOutItem.trim()],
                      }));
                      setNewOutItem('');
                    }
                  }}
                  placeholder="e.g. Native iOS/Android apps, ongoing SEO..."
                  className="flex-1 min-w-0 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newOutItem.trim()) return;
                    updateBrief((prev) => ({
                      ...prev,
                      outOfScope: [...prev.outOfScope, newOutItem.trim()],
                    }));
                    setNewOutItem('');
                  }}
                  className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Exclude
                </button>
              </div>
            </div>
          </section>

          {/* Milestone Timeline */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Milestone Timeline
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Phase</th>
                    <th className="py-2 pr-3 font-semibold whitespace-nowrap">Window</th>
                    <th className="py-2 pr-3 font-semibold">Output</th>
                    <th className="py-2 font-semibold text-right whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {brief.milestones.map((m) => (
                    <tr key={m.id} className="align-top">
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        {m.phase}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {m.targetWindow}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{m.output}</td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateBrief((prev) => ({
                                ...prev,
                                milestones: prev.milestones.map((item) =>
                                  item.id === m.id ? { ...item, completed: !item.completed } : item
                                ),
                              }))
                            }
                            className={`text-[11px] font-semibold cursor-pointer ${
                              m.completed
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 hover:text-indigo-600'
                            }`}
                          >
                            {m.completed ? 'Done' : 'Planned'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateBrief((prev) => ({
                                ...prev,
                                milestones: prev.milestones.filter((item) => item.id !== m.id),
                              }))
                            }
                            aria-label={`Delete milestone ${m.phase}`}
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <input
                type="text"
                value={newMilestone.phase}
                onChange={(e) => setNewMilestone((p) => ({ ...p, phase: e.target.value }))}
                placeholder="Phase name"
                className="sm:col-span-4 px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={newMilestone.targetWindow}
                onChange={(e) => setNewMilestone((p) => ({ ...p, targetWindow: e.target.value }))}
                placeholder="e.g. Week 3"
                className="sm:col-span-2 px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={newMilestone.output}
                onChange={(e) => setNewMilestone((p) => ({ ...p, output: e.target.value }))}
                placeholder="Deliverable output"
                className="sm:col-span-4 px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newMilestone.phase.trim() || !newMilestone.targetWindow.trim()) return;
                  updateBrief((prev) => ({
                    ...prev,
                    milestones: [
                      ...prev.milestones,
                      {
                        id: makeId('ms'),
                        phase: newMilestone.phase.trim(),
                        targetWindow: newMilestone.targetWindow.trim(),
                        output: newMilestone.output.trim() || 'Phase sign-off',
                        completed: false,
                      },
                    ],
                  }));
                  setNewMilestone({ phase: '', targetWindow: '', output: '' });
                }}
                className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 rounded-lg cursor-pointer"
              >
                Add Phase
              </button>
            </div>
          </section>

          {/* 8 Universal Agency Essentials Checklist */}
          <section
            id="section-essentials"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4"
          >
            <button
              type="button"
              onClick={() => setEssentialsExpanded((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <ClipboardCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Universal Agency Essentials Checklist
                </h2>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {essentials.filter((e) => e.completed).length} / {REQUIRED_ESSENTIALS_COUNT} confirmed
                </span>
                {essentialsExpanded ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </div>
            </button>

            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{
                  width: `${Math.round(
                    (essentials.filter((e) => e.completed).length / REQUIRED_ESSENTIALS_COUNT) * 100
                  )}%`,
                }}
              />
            </div>

            {essentialsExpanded && (
            <div className="grid grid-cols-1 gap-2.5 pt-1">
              {essentials.map((item) => (
                <div
                  key={item.id}
                  className={`p-3 rounded-lg border space-y-2 transition-colors ${
                    item.completed
                      ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
                      : 'bg-slate-50/60 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      updateBrief((prev) => ({
                        ...prev,
                        essentials: normalizeEssentials(prev.essentials).map((e) =>
                          e.id === item.id ? { ...e, completed: !e.completed } : e
                        ),
                      }))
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
                    <div>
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
                      updateBrief((prev) => ({
                        ...prev,
                        essentials: normalizeEssentials(prev.essentials).map((ex) =>
                          ex.id === item.id ? { ...ex, note: e.target.value } : ex
                        ),
                      }))
                    }
                    placeholder="Add owner, link, or confirmation note..."
                    className="w-full px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
                  />
                </div>
              ))}
            </div>
            )}
          </section>

          {/* Risk Radar (Internal) */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Internal Risk Radar
              </h2>
              <span className="text-[11px] text-slate-400 ml-auto">Hidden on client share view</span>
            </div>

            {brief.risks.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No scope-creep risks flagged yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {brief.risks.map((r) => (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold uppercase tracking-wider ${
                            r.level === 'high'
                              ? 'text-red-700 dark:text-red-400'
                              : r.level === 'medium'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {r.level} risk
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {r.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateBrief((prev) => ({
                            ...prev,
                            risks: prev.risks.filter((item) => item.id !== r.id),
                          }))
                        }
                        aria-label="Remove risk"
                        className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={r.mitigation}
                      onChange={(e) =>
                        updateBrief((prev) => ({
                          ...prev,
                          risks: prev.risks.map((item) =>
                            item.id === r.id ? { ...item, mitigation: e.target.value } : item
                          ),
                        }))
                      }
                      aria-label="Risk mitigation plan"
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <input
                type="text"
                value={newRisk.title}
                onChange={(e) => setNewRisk((p) => ({ ...p, title: e.target.value }))}
                placeholder="Risk title"
                className="sm:col-span-4 px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <select
                value={newRisk.level}
                onChange={(e) => setNewRisk((p) => ({ ...p, level: e.target.value as RiskLevel }))}
                aria-label="Risk severity level"
                className="sm:col-span-2 px-2 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <input
                type="text"
                value={newRisk.mitigation}
                onChange={(e) => setNewRisk((p) => ({ ...p, mitigation: e.target.value }))}
                placeholder="Mitigation plan"
                className="sm:col-span-4 px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newRisk.title.trim()) return;
                  updateBrief((prev) => ({
                    ...prev,
                    risks: [
                      ...prev.risks,
                      {
                        id: makeId('rsk'),
                        title: newRisk.title.trim(),
                        level: newRisk.level,
                        mitigation:
                          newRisk.mitigation.trim() || 'Confirm mitigation during kickoff.',
                      },
                    ],
                  }));
                  setNewRisk({ title: '', level: 'medium', mitigation: '' });
                }}
                className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
              >
                Add Risk
              </button>
            </div>
          </section>

          {/* Smart Recommendations Panel */}
          <RecommendationsPanel
            recommendations={recommendations}
            onApplyFix={handleApplyRecommendationFix}
          />
        </div>

        {/* Right 30% Sticky Intelligence Sidebar */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-20">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            <div className="flex items-center gap-4">
              <ReadinessGauge score={scoreResult.score} size="lg" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  7-Dimension Score
                </p>
                <p className={`text-base font-bold mt-0.5 ${tone.textClass}`}>{tone.label}</p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {brief.goals.length}/6 goals · {inScopeCount}/5 scopes ·{' '}
                  {essentials.filter((e) => e.completed).length}/8 ess.
                </p>
              </div>
            </div>

            <div className="space-y-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
              {scoreResult.breakdown.map((dim) => (
                <div key={dim.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {dim.label}
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                      {dim.earned}/{dim.max}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.round((dim.earned / dim.max) * 100)}%`,
                        backgroundColor: dim.met ? '#059669' : '#4F46E5',
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {dim.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div id="section-gaps">
            <GapDetectorPanel
              questions={brief.gapQuestions}
              onAnswer={(id, answer) =>
                updateBrief((prev) => ({
                  ...prev,
                  gapQuestions: prev.gapQuestions.map((q) =>
                    q.id === id ? { ...q, answered: true, answer } : q
                  ),
                }))
              }
              onReopen={(id) =>
                updateBrief((prev) => ({
                  ...prev,
                  gapQuestions: prev.gapQuestions.map((q) =>
                    q.id === id ? { ...q, answered: false } : q
                  ),
                }))
              }
              onAddQuestion={(category: GapCategory, question: string) =>
                updateBrief((prev) => ({
                  ...prev,
                  gapQuestions: [
                    { id: makeId('gap'), category, question, answered: false, answer: '' },
                    ...prev.gapQuestions,
                  ],
                }))
              }
              onCopyEmail={() => void handleCopyFollowUp()}
            />
          </div>
        </aside>
      </div>

      {/* Source Comparison Drawer */}
      {sourceDrawerOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSourceDrawerOpen(false);
          }}
        >
          <aside className="animate-fade-slide w-full max-w-lg h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Original Raw Client Note
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSourceDrawerOpen(false)}
                aria-label="Close source drawer"
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 flex-1 overflow-y-auto space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Compare extracted scope against the sanitized source text to verify nothing was lost or assumed.
              </p>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs leading-6 text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                {brief.rawInput || 'No original raw input stored for this brief.'}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Version History Drawer */}
      <VersionHistoryDrawer
        isOpen={historyDrawerOpen}
        onClose={() => setHistoryDrawerOpen(false)}
        brief={brief}
        isPreview={isPreview}
        isGuest={isGuestBrief}
        onRestored={(restored) => setBrief(restored)}
      />

      {/* Export & Share Modal */}
      <ExportModal
        brief={brief}
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        isPreview={isPreview}
        isGuest={isGuestBrief}
        includeInternal={pdfIncludeInternal}
        onChangeIncludeInternal={setPdfIncludeInternal}
        onPublished={(shareId) => {
          setBrief((prev) =>
            prev ? { ...prev, shareId, status: prev.hasApproval ? 'approved' : 'shared' } : prev
          );
        }}
      />
    </div>
  );
}
