"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  HelpCircle,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import AuditDrawer from "./AuditDrawer";
import BenchmarksModal from "./BenchmarksModal";
import BriefTab from "./BriefTab";
import FindingsTab from "./FindingsTab";
import PrintBrief from "./PrintBrief";
import QuestionsTab from "./QuestionsTab";
import SourceView from "./SourceView";
import TopBar from "./TopBar";
import {
  analyze,
  ApiError,
  ERROR_COPY,
  pingHealth,
  reReview,
  toClientError,
} from "@/lib/api";
import { cn } from "@/lib/cn";
import {
  briefMarkdown,
  copyText,
  countStatuses,
  projectTypeLabel,
  questionsText,
  type ChangeRecord,
  type QuestionFormat,
  type ResultState,
} from "@/lib/format";
import { PRESETS } from "@/lib/presets";
import { toPriorClaims } from "@/lib/prior";
import { clearState, loadState, saveState } from "@/lib/storage";
import {
  applyThemeToDom,
  DEFAULT_MODE,
  DEFAULT_THEME,
  loadThemePreference,
  saveThemePreference,
  type ThemeId,
  type ThemeMode,
} from "@/lib/theme";
import {
  MAX_DOC_CHARS,
  MAX_REPLIES,
  type Audit,
  type ProjectType,
} from "@/lib/types";

type RightTab = "findings" | "brief" | "questions";
type ServerState = "checking" | "waking" | "ready" | "offline";

export default function BriefReadyApp() {
  const [projectType, setProjectType] = useState<ProjectType>("website");
  const [draft, setDraft] = useState("");
  const [replyDraft, setReplyDraft] = useState("");
  const [showReplyBox, setShowReplyBox] = useState(false);
  const [editingSource, setEditingSource] = useState(true);
  const [result, setResult] = useState<ResultState | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [clearedEdits, setClearedEdits] = useState<Record<string, string>>({});
  const [questionFormat, setQuestionFormat] = useState<QuestionFormat>("whatsapp");

  const [tab, setTab] = useState<RightTab>("findings");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [copied, setCopied] = useState<"markdown" | "questions" | null>(null);

  const [auditOpen, setAuditOpen] = useState(false);
  const [benchmarksOpen, setBenchmarksOpen] = useState(false);
  const [gateResult, setGateResult] = useState<{ audit: Audit; cached: boolean } | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState<ApiError | null>(null);

  const [serverState, setServerState] = useState<ServerState>("checking");
  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(DEFAULT_THEME);
  const [mode, setMode] = useState<ThemeMode>(DEFAULT_MODE);

  const sourcePanelRef = useRef<HTMLDivElement>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load persisted state after mount via microtask to avoid hydration mismatch
  // and synchronous setState inside the effect body.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const saved = loadState();
      if (saved) {
        setProjectType(saved.projectType);
        setDraft(saved.draft);
        setReplyDraft(saved.replyDraft);
        setResult(saved.result);
        setEdits(saved.edits);
        setClearedEdits(saved.clearedEdits ?? {});
        setQuestionFormat(saved.questionFormat);
        setEditingSource(!saved.result);
      }
      const savedTheme = loadThemePreference();
      setTheme(savedTheme.theme);
      setMode(savedTheme.mode);
      applyThemeToDom(savedTheme);
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist workspace state after hydration.
  useEffect(() => {
    if (!hydrated) return;
    saveState({
      v: 1,
      projectType,
      draft,
      replyDraft,
      result,
      edits,
      clearedEdits,
      questionFormat,
    });
  }, [hydrated, projectType, draft, replyDraft, result, edits, clearedEdits, questionFormat]);

  // Health ping on mount: shows "Waking server…" if backend is cold-starting.
  useEffect(() => {
    let cancelled = false;
    const wakeTimer = setTimeout(() => {
      if (!cancelled) {
        setServerState((prev) => (prev === "checking" ? "waking" : prev));
      }
    }, 600);

    async function check() {
      const ok = await pingHealth(4000);
      if (cancelled) return;
      clearTimeout(wakeTimer);
      if (ok) {
        setServerState("ready");
        return;
      }
      setServerState("waking");
      const retryOk = await pingHealth(8000);
      if (cancelled) return;
      setServerState(retryOk ? "ready" : "offline");
    }

    void check();
    return () => {
      cancelled = true;
      clearTimeout(wakeTimer);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  const flashCopied = (which: "markdown" | "questions") => {
    setCopied(which);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(null), 1800);
  };

  const runAnalyze = async (sourceText: string, targetType: ProjectType) => {
    if (!sourceText.trim() || busy) return;
    setBusy(true);
    setError(null);
    setGateResult(null);
    setGateError(null);
    try {
      const res = await analyze({ text: sourceText, project_type: targetType });
      setServerState("ready");
      setDraft(sourceText);
      setResult({
        projectType: targetType,
        documents: [sourceText],
        findings: res.findings,
        questions: res.questions,
        audit: res.audit,
        cached: res.cached,
        changes: [],
        lastRun: "analyze",
      });
      setEdits({});
      setClearedEdits({});
      setReplyDraft("");
      setShowReplyBox(false);
      setEditingSource(false);
      setActiveKey(null);
    } catch (err) {
      setError(toClientError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyze = () => runAnalyze(draft, projectType);

  const handleReReview = async () => {
    if (!result || !replyDraft.trim() || busy) return;
    const replyCount = result.documents.length - 1;
    if (replyCount >= MAX_REPLIES) return;
    setBusy(true);
    setError(null);
    setGateResult(null);
    setGateError(null);
    const nextDocs = [...result.documents, replyDraft];
    const newDocIndex = nextDocs.length - 1;
    const prior = toPriorClaims(result.findings);
    if (prior.unsendable.length > 0) {
      // Never send a truncated history: stop and tell the user instead of losing verified evidence.
      setError(
        new ApiError(
          "invalid_request",
          `Earlier evidence is too large to send for: ${prior.unsendable.join(", ")}.`,
          null,
        ),
      );
      setBusy(false);
      return;
    }
    try {
      const res = await reReview({
        documents: nextDocs,
        project_type: result.projectType,
        previous: prior.claims,
      });
      setServerState("ready");
      const taggedChanges: ChangeRecord[] = res.changes.map((c) => ({
        ...c,
        doc: newDocIndex,
      }));
      setResult({
        projectType: result.projectType,
        documents: nextDocs,
        findings: res.findings,
        questions: res.questions,
        audit: res.audit,
        cached: res.cached,
        changes: [...result.changes, ...taggedChanges],
        lastRun: "re-review",
      });
      if (res.changes.length > 0) {
        const changedKeys = new Set(res.changes.map((c) => c.key));
        const movedToCleared: Record<string, string> = {};
        for (const k of changedKeys) {
          if (edits[k] !== undefined) {
            movedToCleared[k] = edits[k];
          }
        }
        if (Object.keys(movedToCleared).length > 0) {
          setClearedEdits((prev) => ({ ...prev, ...movedToCleared }));
          setEdits((prev) => {
            const next = { ...prev };
            for (const k of Object.keys(movedToCleared)) delete next[k];
            return next;
          });
        }
      }
      setReplyDraft("");
      setShowReplyBox(false);
      setEditingSource(false);
      setActiveKey(null);
    } catch (err) {
      // Keep replyDraft intact on error.
      setError(toClientError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRunGate = useCallback(async () => {
    if (!result || gateBusy) return;
    setGateBusy(true);
    setGateError(null);
    try {
      const res = await analyze({
        text: result.documents[0],
        project_type: result.projectType,
        gate_test: true,
      });
      setGateResult({ audit: res.audit, cached: res.cached });
    } catch (err) {
      setGateError(toClientError(err));
    } finally {
      setGateBusy(false);
    }
  }, [result, gateBusy]);

  const handlePreset = (presetIndex: number) => {
    const preset = PRESETS[presetIndex];
    if (!preset) return;
    setProjectType(preset.project_type);
    setDraft(preset.text);
    setEditingSource(true);
    setShowReplyBox(false);
    setError(null);
  };

  const handleReset = () => {
    clearState();
    setProjectType("website");
    setDraft("");
    setReplyDraft("");
    setShowReplyBox(false);
    setEditingSource(true);
    setResult(null);
    setEdits({});
    setClearedEdits({});
    setQuestionFormat("whatsapp");
    setTab("findings");
    setActiveKey(null);
    setError(null);
    setGateResult(null);
    setGateError(null);
  };

  const handleSelectCard = (key: string) => {
    setActiveKey(key);
    if (!editingSource && sourcePanelRef.current) {
      const marks = sourcePanelRef.current.querySelectorAll<HTMLElement>("[data-mark-keys]");
      for (const mark of marks) {
        const keys = (mark.dataset.markKeys ?? "").split(" ");
        if (keys.includes(key)) {
          mark.scrollIntoView({ behavior: "smooth", block: "center" });
          break;
        }
      }
    }
  };

  const handleSelectMark = (keys: string[]) => {
    if (keys.length === 0) return;
    const currentIdx = activeKey ? keys.indexOf(activeKey) : -1;
    const nextKey = currentIdx >= 0 ? keys[(currentIdx + 1) % keys.length] : keys[0];
    setActiveKey(nextKey);
    if (tab !== "findings") {
      setTab("findings");
    }
    requestAnimationFrame(() => {
      const el = document.getElementById(`card-${nextKey}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  };

  const handleEdit = (key: string, value: string | null) => {
    setEdits((prev) => {
      const next = { ...prev };
      if (value === null) {
        delete next[key];
      } else {
        next[key] = value;
      }
      return next;
    });
  };

  const handleDismissClearedEdit = (key: string) => {
    setClearedEdits((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleThemeChange = (nextTheme: ThemeId) => {
    setTheme(nextTheme);
    const pref = { theme: nextTheme, mode };
    applyThemeToDom(pref);
    saveThemePreference(pref);
  };

  const handleToggleMode = () => {
    const nextMode: ThemeMode = mode === "dark" ? "light" : "dark";
    setMode(nextMode);
    const pref = { theme, mode: nextMode };
    applyThemeToDom(pref);
    saveThemePreference(pref);
  };

  const handleCopyMarkdown = async () => {
    if (!result) return;
    if (await copyText(briefMarkdown(result, edits))) {
      flashCopied("markdown");
    }
  };

  const handleCopyQuestions = async () => {
    if (!result || result.questions.length === 0) return;
    if (await copyText(questionsText(result.questions, questionFormat))) {
      flashCopied("questions");
    }
  };

  const replyCount = result ? result.documents.length - 1 : 0;
  const projectTypeChanged = Boolean(result) && !editingSource && projectType !== result!.projectType;
  const canAddReply =
    Boolean(result) && !editingSource && !projectTypeChanged && replyCount < MAX_REPLIES;
  const counts = result ? countStatuses(result.findings) : null;
  const draftOverLimit = draft.length > MAX_DOC_CHARS;
  const replyOverLimit = replyDraft.length > MAX_DOC_CHARS;

  const TAB_ORDER: readonly RightTab[] = ["findings", "brief", "questions"];
  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % TAB_ORDER.length;
    else if (e.key === "ArrowLeft") nextIndex = (index - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = TAB_ORDER.length - 1;
    if (nextIndex === null) return;
    e.preventDefault();
    const nextTab = TAB_ORDER[nextIndex];
    setTab(nextTab);
    document.getElementById(`tab-${nextTab}`)?.focus();
  };

  return (
    <>
      <div className="flex min-h-screen flex-col bg-canvas text-ink print:hidden">
        <TopBar
          projectType={projectType}
          onProjectType={setProjectType}
          audit={result?.audit ?? null}
          onOpenAudit={() => setAuditOpen(true)}
          onOpenBenchmarks={() => setBenchmarksOpen(true)}
          disabled={busy}
          theme={theme}
          mode={mode}
          onThemeChange={handleThemeChange}
          onToggleMode={handleToggleMode}
        />

        {serverState === "waking" && (
          <div
            role="status"
            className="border-b border-status-info-border bg-status-info-bg px-4 py-1.5 text-center text-xs text-status-info"
          >
            <span className="inline-flex items-center gap-1.5">
              <Loader2 aria-hidden className="size-3.5 animate-spin" />
              Waking server…
            </span>
          </div>
        )}

        {serverState === "offline" && (
          <div
            role="status"
            className="border-b border-status-warning-border bg-status-warning-bg px-4 py-1.5 text-center text-xs text-status-warning"
          >
            Server unreachable — check your connection or try again shortly.
          </div>
        )}

        <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-4 p-4 lg:flex-row lg:items-start">
          {/* Left 40% sticky source & input column */}
          <section
            ref={sourcePanelRef}
            aria-label="Client request input"
            className="w-full space-y-3 rounded-xl border border-line bg-surface p-4 shadow-xs lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-88px)] lg:w-[40%] lg:overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-sm font-semibold text-ink">Client request</h1>
              <div className="flex items-center gap-2">
                {result && !editingSource && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(result.documents[0]);
                      setEditingSource(true);
                      setShowReplyBox(false);
                    }}
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs font-medium text-ink-2 hover:bg-inset hover:text-ink focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-60"
                  >
                    <Pencil aria-hidden className="size-3.5" />
                    Edit
                  </button>
                )}
                {(draft || result) && (
                  <button
                    type="button"
                    onClick={handleReset}
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs font-medium text-ink-2 hover:bg-inset hover:text-ink focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-60"
                  >
                    <RotateCcw aria-hidden className="size-3.5" />
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* 4 Preset chips */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sample presets">
              {PRESETS.map((preset, idx) => {
                const selected = draft === preset.text && projectType === preset.project_type;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={busy}
                    onClick={() => handlePreset(idx)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60",
                      selected
                        ? "border-accent bg-tint text-ink"
                        : "border-line bg-surface text-ink-2 hover:bg-inset hover:text-ink",
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {editingSource || !result ? (
              <div className="space-y-2.5">
                <div>
                  <label htmlFor="client-request-input" className="sr-only">
                    Paste client request
                  </label>
                  <textarea
                    id="client-request-input"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    rows={10}
                    placeholder="Paste a vague client email, WhatsApp message, or project note…"
                    className="w-full resize-y rounded-lg border border-line bg-canvas p-3 text-sm leading-6 text-ink placeholder:text-ink-3 outline-none focus:border-ink/50"
                  />
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-ink-3">
                      Redact client secrets, credentials, or personal data before pasting.
                    </span>
                    <span
                      className={cn(
                        "tabular-nums",
                        draftOverLimit ? "font-medium text-status-error" : "text-ink-3",
                      )}
                    >
                      {draft.length}/{MAX_DOC_CHARS}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAnalyze}
                    disabled={busy || !draft.trim()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-line disabled:text-ink-2 disabled:hover:bg-line"
                  >
                    {busy ? (
                      <Loader2 aria-hidden className="size-4 animate-spin" />
                    ) : (
                      <Sparkles aria-hidden className="size-4" />
                    )}
                    {busy ? "Analyzing…" : "Analyze"}
                  </button>
                  {result && (
                    <button
                      type="button"
                      onClick={() => setEditingSource(false)}
                      disabled={busy}
                      className="rounded-lg border border-line px-3 py-2 text-sm font-medium text-ink-2 hover:bg-inset hover:text-ink"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {projectTypeChanged && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-xs text-status-warning"
                  >
                    <span>
                      Project type changed to {projectTypeLabel(projectType)} — Re-analyze to update
                      checklist.
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAnalyze(result.documents[0], projectType)}
                      className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-on-accent hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:bg-line disabled:text-ink-2"
                    >
                      {busy ? "Analyzing…" : "Re-analyze"}
                    </button>
                  </div>
                )}

                <SourceView
                  documents={result.documents}
                  findings={result.findings}
                  activeKey={activeKey}
                  onSelectMark={handleSelectMark}
                />

                {!projectTypeChanged && canAddReply && !showReplyBox && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowReplyBox(true);
                      setError(null);
                    }}
                    disabled={busy}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-inset px-3 py-2 text-xs font-medium text-ink hover:bg-tint focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
                  >
                    <Plus aria-hidden className="size-3.5" />
                    Paste Client Reply ({replyCount}/{MAX_REPLIES})
                  </button>
                )}

                {result && !projectTypeChanged && replyCount >= MAX_REPLIES && (
                  <p className="text-center text-xs text-ink-3">
                    Maximum of {MAX_REPLIES} client replies reached.
                  </p>
                )}

                {showReplyBox && !projectTypeChanged && (
                  <div className="space-y-2 rounded-lg border border-line bg-inset p-3">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="client-reply-input" className="font-medium text-ink">
                        Client reply {replyCount + 1}
                      </label>
                      <span
                        className={cn(
                          "tabular-nums",
                          replyOverLimit ? "font-medium text-status-error" : "text-ink-3",
                        )}
                      >
                        {replyDraft.length}/{MAX_DOC_CHARS}
                      </span>
                    </div>
                    <textarea
                      id="client-reply-input"
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      rows={5}
                      placeholder="Paste the client's follow-up message…"
                      className="w-full resize-y rounded-md border border-line bg-surface p-2.5 text-sm leading-6 text-ink placeholder:text-ink-3 outline-none focus:border-accent"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleReReview}
                        disabled={busy || !replyDraft.trim()}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:bg-line disabled:text-ink-2"
                      >
                        {busy && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
                        {busy ? "Re-reviewing…" : "Re-review reply"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReplyBox(false)}
                        disabled={busy}
                        className="rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-2 hover:bg-canvas"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-status-error-border bg-status-error-bg p-3 text-xs text-status-error"
              >
                <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-0.5">
                  <div className="font-medium">{ERROR_COPY[error.code].title}</div>
                  <div>{error.message}</div>
                  <div className="opacity-90">{ERROR_COPY[error.code].hint}</div>
                </div>
              </div>
            )}
          </section>

          {/* Right 60% tabs & output column */}
          <section
            aria-label="Analysis results"
            className="flex w-full flex-col rounded-xl border border-line bg-surface shadow-xs lg:w-[60%]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4">
              <div role="tablist" aria-label="Brief views" className="flex gap-1">
                {(
                  [
                    {
                      id: "findings",
                      label: "Findings",
                      Icon: ListChecks,
                      badge: result ? String(result.findings.length) : null,
                    },
                    {
                      id: "brief",
                      label: "Brief & Checklist",
                      Icon: FileText,
                      badge: counts ? `${counts.Confirmed}/${result!.findings.length}` : null,
                    },
                    {
                      id: "questions",
                      label: "Questions",
                      Icon: HelpCircle,
                      badge: result ? String(result.questions.length) : null,
                    },
                  ] as const
                ).map(({ id, label, Icon, badge }, idx) => {
                  const active = tab === id;
                  return (
                    <button
                      key={id}
                      id={`tab-${id}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={`panel-${id}`}
                      tabIndex={active ? 0 : -1}
                      onClick={() => setTab(id)}
                      onKeyDown={(e) => handleTabKeyDown(e, idx)}
                      className={cn(
                        "inline-flex items-center gap-1.5 border-b-2 px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ink",
                        active
                          ? "border-accent text-accent"
                          : "border-transparent text-ink-2 hover:text-ink",
                      )}
                    >
                      <Icon aria-hidden className="size-4" />
                      {label}
                      {badge !== null && (
                        <span className="rounded-full bg-inset px-1.5 py-0.5 text-[11px] tabular-nums text-ink-2">
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {result?.cached && (
                <span className="rounded-full border border-line bg-inset px-2 py-0.5 text-[11px] font-medium text-ink-2">
                  cached
                </span>
              )}
            </div>

            <div
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
              className="flex-1 p-4"
            >
              {!result ? (
                <div className="rounded-lg border border-dashed border-line bg-canvas px-4 py-12 text-center">
                  <p className="text-sm font-medium text-ink">No analysis yet</p>
                  <p className="mt-1 text-xs text-ink-3">
                    Pick a preset or paste a client message on the left, then click Analyze.
                  </p>
                </div>
              ) : tab === "findings" ? (
                <FindingsTab
                  result={result}
                  activeKey={activeKey}
                  onSelectCard={handleSelectCard}
                />
              ) : tab === "brief" ? (
                <BriefTab
                  result={result}
                  edits={edits}
                  clearedEdits={clearedEdits}
                  onEdit={handleEdit}
                  onDismissClearedEdit={handleDismissClearedEdit}
                />
              ) : (
                <QuestionsTab
                  questions={result.questions}
                  findings={result.findings}
                  format={questionFormat}
                  onFormat={setQuestionFormat}
                  onCopy={handleCopyQuestions}
                  copied={copied === "questions"}
                />
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-canvas px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  disabled={!result}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-inset focus-visible:outline-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {copied === "markdown" ? (
                    <Check aria-hidden className="size-3.5 text-status-success" />
                  ) : (
                    <Copy aria-hidden className="size-3.5" />
                  )}
                  {copied === "markdown" ? "Copied Markdown" : "Copy Markdown"}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={!result}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-inset focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Printer aria-hidden className="size-3.5" />
                  Print / PDF
                </button>
                <button
                  type="button"
                  onClick={handleCopyQuestions}
                  disabled={!result || result.questions.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-inset focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {copied === "questions" ? (
                    <Check aria-hidden className="size-3.5 text-status-success" />
                  ) : (
                    <Copy aria-hidden className="size-3.5" />
                  )}
                  {copied === "questions" ? "Copied Questions" : "Copy Questions"}
                </button>
              </div>
              {result && (
                <span className="text-xs text-ink-3">
                  {result.documents.length} document{result.documents.length === 1 ? "" : "s"} in session
                </span>
              )}
            </footer>
          </section>
        </main>

        <AuditDrawer
          open={auditOpen}
          onClose={() => setAuditOpen(false)}
          audit={result?.audit ?? null}
          lastRun={result?.lastRun ?? null}
          latestDoc={result ? result.documents.length - 1 : 0}
          gate={gateResult}
          gateBusy={gateBusy}
          gateError={gateError}
          onRunGate={handleRunGate}
        />

        <BenchmarksModal
          open={benchmarksOpen}
          onClose={() => setBenchmarksOpen(false)}
        />
      </div>

      {result && <PrintBrief result={result} edits={edits} />}
    </>
  );
}
