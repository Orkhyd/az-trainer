import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  MessageCircleQuestion,
  PartyPopper,
  Send,
  Swords,
  Target,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { ConfidenceLevel, GradeResult, StudyCard } from "../../../shared/types.ts";
import {
  buildAnswer,
  CardBody,
  type Draft,
  emptyDraft,
  FORMAT_LABEL,
  optionByDigit,
  toggleOption,
} from "../components/CardBody.tsx";
import {
  Badge,
  Button,
  ConfidencePicker,
  DictationArea,
  EmptyState,
  ErrorBanner,
  Kbd,
  PageHeader,
  Panel,
  SourceBadge,
  Spinner,
  StageDots,
} from "../components/ui.tsx";
import { api, errorMessage, type StudyMode } from "../lib/api.ts";
import { useApp } from "../lib/appContext.ts";
import {
  cx,
  DOMAIN_ACCENT,
  DOMAIN_META,
  formatDate,
  formatInterval,
  pct,
  STAGE_META,
} from "../lib/format.ts";
import { digitFromCode, isPlainKey, isSubmitCombo, useHotkeys } from "../lib/hooks.ts";

type Phase = "loading" | "answering" | "result" | "empty" | "error";

const CONFIDENCE_BY_DIGIT: Record<string, ConfidenceLevel> = {
  Digit1: "guess",
  Digit2: "unsure",
  Digit3: "solid",
};

export function StudyView({ params }: { params: Record<string, string> }) {
  const { navigate, refreshDashboard, conceptById, conceptTitle } = useApp();
  const mode: StudyMode = params.mode === "confusion" ? "confusion" : "normal";
  const targetConceptId = params.conceptId ?? "";

  const [phase, setPhase] = useState<Phase>("loading");
  const [card, setCard] = useState<StudyCard | null>(null);
  const [counts, setCounts] = useState({ due: 0, fresh: 0 });
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [confidence, setConfidence] = useState<ConfidenceLevel | null>(null);
  const [result, setResult] = useState<GradeResult | null>(null);
  const [followUpText, setFollowUpText] = useState("");
  const [followUpResult, setFollowUpResult] = useState<GradeResult | null>(null);
  const [busy, setBusy] = useState<"submit" | "followup" | "prove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessionDone, setSessionDone] = useState(0);
  const startedAt = useRef(Date.now());
  const loadSeq = useRef(0);

  const resetForCard = useCallback((next: StudyCard | null) => {
    setCard(next);
    setDraft(emptyDraft());
    setConfidence(null);
    setResult(null);
    setFollowUpText("");
    setFollowUpResult(null);
    setError(null);
    startedAt.current = Date.now();
  }, []);

  const load = useCallback(async () => {
    const seq = loadSeq.current + 1;
    loadSeq.current = seq;
    setPhase("loading");
    setError(null);
    try {
      const res = await api.nextCard(mode, targetConceptId || undefined);
      if (seq !== loadSeq.current) {
        return;
      }
      setCounts({ due: res.dueCount, fresh: res.newCount });
      resetForCard(res.card);
      setPhase(res.card ? "answering" : "empty");
    } catch (err) {
      if (seq !== loadSeq.current) {
        return;
      }
      setError(errorMessage(err));
      setPhase("error");
    }
  }, [mode, targetConceptId, resetForCard]);

  useEffect(() => {
    void load();
  }, [load]);

  const answer = card ? buildAnswer(card, draft) : null;
  const canSubmit = phase === "answering" && answer !== null && confidence !== null && !busy;
  const canProve = phase === "answering" && card !== null && card.stage <= 2 && !card.isProveIt;
  const pendingFollowUp = result?.needsFollowUp === true && followUpResult === null;

  const submit = useCallback(async () => {
    if (!card || !answer || !confidence || busy) {
      return;
    }
    setBusy("submit");
    setError(null);
    try {
      const graded = await api.submit({
        cardId: card.id,
        answer,
        confidence,
        elapsedMs: Math.min(86_400_000, Date.now() - startedAt.current),
      });
      setResult(graded);
      setPhase("result");
      if (!graded.needsFollowUp) {
        setSessionDone((n) => n + 1);
        void refreshDashboard();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }, [card, answer, confidence, busy, refreshDashboard]);

  const sendFollowUp = useCallback(
    async (text: string) => {
      if (!result || !text.trim() || busy) {
        return;
      }
      setBusy("followup");
      setError(null);
      try {
        const graded = await api.followUp({ cardId: result.cardId, text: text.trim() });
        setFollowUpResult(graded);
        setSessionDone((n) => n + 1);
        void refreshDashboard();
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(null);
      }
    },
    [result, busy, refreshDashboard],
  );

  const proveIt = useCallback(async () => {
    if (!card || busy) {
      return;
    }
    setBusy("prove");
    setError(null);
    try {
      const trap = await api.proveIt(card.conceptId);
      resetForCard(trap);
      setPhase("answering");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }, [card, busy, resetForCard]);

  const next = useCallback(() => {
    if (busy || pendingFollowUp) {
      return;
    }
    void load();
  }, [busy, pendingFollowUp, load]);

  const setMode = (value: StudyMode) => {
    navigate("study", value === "confusion" ? { mode: "confusion" } : {});
  };

  useHotkeys((event) => {
    if (event.key === "Escape") {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      return true;
    }
    if (isSubmitCombo(event)) {
      if (phase === "answering") {
        void submit();
        return true;
      }
      if (phase === "result" && pendingFollowUp) {
        void sendFollowUp(followUpText);
        return true;
      }
      if (phase === "result") {
        next();
        return true;
      }
      return undefined;
    }
    if (!isPlainKey(event)) {
      return undefined;
    }
    if (phase === "answering" && card) {
      const conf = CONFIDENCE_BY_DIGIT[event.code];
      if (conf && (event.shiftKey || card.format !== "exam_mcq")) {
        setConfidence(conf);
        return true;
      }
      const digit = digitFromCode(event.code);
      if (card.format === "exam_mcq" && !event.shiftKey && digit !== null) {
        const optionId = optionByDigit(card, digit);
        if (optionId) {
          setDraft((d) => toggleOption(card, d, optionId));
          return true;
        }
      }
      if (event.key.toLowerCase() === "s" && canProve) {
        void proveIt();
        return true;
      }
    }
    const onButton = event.target instanceof HTMLButtonElement;
    if (
      phase === "result" &&
      !pendingFollowUp &&
      ((event.key === "Enter" && !onButton) || event.key.toLowerCase() === "n")
    ) {
      next();
      return true;
    }
    return undefined;
  });

  const concept = card ? conceptById.get(card.conceptId) : undefined;
  const targetTitle = targetConceptId ? conceptTitle(targetConceptId) : null;

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="Study"
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              <span className="font-semibold text-slate-200">{counts.due}</span> due
            </span>
            <span>
              <span className="font-semibold text-slate-200">{counts.fresh}</span> new available
            </span>
            {sessionDone > 0 ? (
              <span className="text-emerald-300">{sessionDone} answered this session</span>
            ) : null}
          </span>
        }
        actions={
          <fieldset className="flex rounded-lg border border-slate-800 bg-slate-900 p-1">
            <legend className="sr-only">Study mode</legend>
            <ModeTab
              active={mode === "normal"}
              onClick={() => setMode("normal")}
              icon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
            >
              Normal Queue
            </ModeTab>
            <ModeTab
              active={mode === "confusion"}
              onClick={() => setMode("confusion")}
              icon={<Swords className="h-4 w-4" aria-hidden="true" />}
            >
              Crush Confusions
            </ModeTab>
          </fieldset>
        }
      />

      {targetTitle ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 py-1 pr-1 pl-3 text-sm text-sky-200">
          <Crosshair className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">
            Targeting <span className="font-semibold">{targetTitle}</span>
          </span>
          <button
            type="button"
            onClick={() => navigate("study", mode === "confusion" ? { mode } : {})}
            className="flex h-11 w-11 items-center justify-center rounded-md text-sky-300 hover:bg-sky-500/20 md:h-9 md:w-9"
            aria-label="Clear concept target"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {error && phase !== "error" ? (
        <div className="mb-4">
          <ErrorBanner message={error} />
        </div>
      ) : null}

      {phase === "loading" ? <Spinner label="Preparing your next card…" /> : null}
      {phase === "error" && error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {phase === "empty" ? (
        <EmptyState
          icon={<PartyPopper className="h-10 w-10" aria-hidden="true" />}
          title={mode === "confusion" ? "No active confusions" : "Queue cleared"}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {mode === "confusion" ? (
                <Button variant="primary" onClick={() => setMode("normal")}>
                  Back to Normal Queue
                </Button>
              ) : (
                <Button variant="primary" onClick={() => navigate("mock")}>
                  Take a mock exam
                </Button>
              )}
              <Button onClick={() => navigate("dashboard")}>Open dashboard</Button>
            </div>
          }
        >
          {mode === "confusion"
            ? "Every confused pair is resolved. Keep studying the normal queue to surface new ones."
            : "Nothing is due and today's new-concept budget is spent. Come back later or raise the daily limit in Settings."}
        </EmptyState>
      ) : null}

      {card && (phase === "answering" || phase === "result") ? (
        <Panel className="flex flex-col gap-5 p-4 md:p-6" aria-label="Current card">
          <div className="flex flex-wrap items-center gap-2">
            {concept ? (
              <Badge className={DOMAIN_ACCENT[concept.domainId]}>
                {DOMAIN_META[concept.domainId].short}
              </Badge>
            ) : null}
            <Badge>{FORMAT_LABEL[card.format]}</Badge>
            <SourceBadge source={card.source} />
            {card.isProveIt ? (
              <Badge className="border-rose-500/40 bg-rose-500/10 text-rose-300">
                <Zap className="h-3 w-3" aria-hidden="true" />
                Prove It
              </Badge>
            ) : null}
            {card.isConfusionDrill ? (
              <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-300">
                <Swords className="h-3 w-3" aria-hidden="true" />
                Confusion drill
              </Badge>
            ) : null}
            <div className="ml-auto flex items-center gap-3 max-sm:w-full max-sm:justify-between">
              <StageDots stage={card.stage} />
              {canProve ? (
                <Button
                  size="sm"
                  variant="danger-outline"
                  onClick={proveIt}
                  loading={busy === "prove"}
                  icon={<Zap className="h-4 w-4" aria-hidden="true" />}
                  title="Skip ahead: face a Stage 4 trap on this concept"
                >
                  Prove It
                  <span className="hidden md:inline">
                    <Kbd>S</Kbd>
                  </span>
                </Button>
              ) : null}
            </div>
          </div>
          {concept && (card.format === "mental_model" || card.format === "adversarial_trap") ? (
            <h2 className="-mt-1 text-sm font-medium text-slate-400">{concept.title}</h2>
          ) : null}

          <CardBody
            key={card.id}
            card={card}
            draft={draft}
            onDraft={setDraft}
            disabled={phase !== "answering" || busy !== null}
          />

          {phase === "answering" ? (
            <div className="flex flex-col gap-4 border-t border-slate-800 pt-4 md:flex-row md:items-end">
              <div className="flex-1">
                <ConfidencePicker
                  value={confidence}
                  onChange={setConfidence}
                  shiftKeys={card.format === "exam_mcq"}
                  disabled={busy !== null}
                />
              </div>
              <Button
                variant="primary"
                size="lg"
                className="md:min-w-44"
                onClick={submit}
                disabled={!canSubmit}
                loading={busy === "submit"}
                icon={<Send className="h-4 w-4" aria-hidden="true" />}
              >
                Submit
              </Button>
            </div>
          ) : null}

          {phase === "answering" && (answer === null || confidence === null) ? (
            <p className="-mt-2 text-xs text-faint" aria-live="polite">
              {answer === null ? "Complete your answer" : "Pick a confidence level"} to submit.
            </p>
          ) : null}
        </Panel>
      ) : null}

      {phase === "result" && result ? (
        <div className="mt-4 flex flex-col gap-4">
          <ResultPanel result={result} provisional={result.needsFollowUp} />
          {result.needsFollowUp ? (
            <Panel tone="warning" aria-labelledby="followup-title">
              <h2
                id="followup-title"
                className="mb-3 flex items-center gap-2 text-sm font-semibold text-amber-200"
              >
                <MessageCircleQuestion className="h-5 w-5" aria-hidden="true" />
                Socratic follow-up · one turn
              </h2>
              <p className="mb-4 max-w-[68ch] text-[15px] leading-relaxed text-slate-100">
                {result.followUpPrompt}
              </p>
              {followUpResult ? null : (
                <div className="flex flex-col gap-3">
                  <DictationArea
                    value={followUpText}
                    onValueChange={setFollowUpText}
                    autoFocusDesktop
                    disabled={busy === "followup"}
                    placeholder="Refine your answer…"
                    aria-label="Follow-up answer"
                    className="min-h-28"
                  />
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => sendFollowUp("I don't know.")}
                      disabled={busy !== null}
                    >
                      I don't know
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => sendFollowUp(followUpText)}
                      disabled={!followUpText.trim()}
                      loading={busy === "followup"}
                      icon={<Send className="h-4 w-4" aria-hidden="true" />}
                    >
                      Send follow-up
                    </Button>
                  </div>
                </div>
              )}
            </Panel>
          ) : null}
          {followUpResult ? <ResultPanel result={followUpResult} provisional={false} /> : null}
          {pendingFollowUp ? null : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {targetConceptId ? (
                <Button onClick={() => navigate("study", mode === "confusion" ? { mode } : {})}>
                  Back to queue
                </Button>
              ) : null}
              <Button
                variant="primary"
                size="lg"
                onClick={next}
                icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              >
                Next card
              </Button>
            </div>
          )}
        </div>
      ) : null}

      <ShortcutLegend phase={phase} isMcq={card?.format === "exam_mcq"} />
    </div>
  );
}

function ModeTab({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "flex min-h-9 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors max-md:min-h-11",
        active
          ? "bg-slate-700 text-slate-50"
          : "text-slate-400 hover:bg-slate-800 hover:text-slate-200",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function ResultPanel({ result, provisional }: { result: GradeResult; provisional: boolean }) {
  const { conceptTitle } = useApp();
  const tone = provisional ? "warning" : result.correct ? "success" : "danger";
  const stageChanged = result.newStage !== result.previousStage;
  return (
    <Panel tone={tone} aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        {provisional ? (
          <MessageCircleQuestion className="h-7 w-7 text-amber-300" aria-hidden="true" />
        ) : result.correct ? (
          <CheckCircle2 className="h-7 w-7 text-emerald-300" aria-hidden="true" />
        ) : (
          <XCircle className="h-7 w-7 text-rose-300" aria-hidden="true" />
        )}
        <div className="flex-1">
          <p
            className={cx(
              "text-lg font-semibold",
              provisional
                ? "text-amber-200"
                : result.correct
                  ? "text-emerald-200"
                  : "text-rose-200",
            )}
          >
            {provisional ? "Almost there" : result.correct ? "Correct" : "Not quite"}
          </p>
          <p className="text-sm text-slate-400 tabular-nums">Score {pct(result.score)}</p>
        </div>
        {provisional ? null : (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge
              className={cx(
                "border-slate-700 bg-slate-800",
                stageChanged
                  ? result.newStage > result.previousStage
                    ? "text-emerald-300"
                    : "text-amber-300"
                  : "text-slate-300",
              )}
            >
              Stage {result.previousStage} → Stage {result.newStage}
            </Badge>
            <Badge title={`Next review ${formatDate(result.nextDueAt)}`}>
              Next in {formatInterval(result.intervalDays)}
            </Badge>
          </div>
        )}
      </div>
      <p className="mt-4 max-w-[68ch] text-[15px] leading-relaxed whitespace-pre-line text-slate-200">
        {result.feedback}
      </p>
      {result.misconceptionTag || result.confusedWithConceptId ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {result.misconceptionTag ? (
            <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-300">
              <Target className="h-3 w-3" aria-hidden="true" />
              {result.misconceptionTag}
            </Badge>
          ) : null}
          {result.confusedWithConceptId ? (
            <Badge className="border-rose-500/40 bg-rose-500/10 text-rose-300">
              Confused with {conceptTitle(result.confusedWithConceptId)}
            </Badge>
          ) : null}
        </div>
      ) : null}
      {result.conceptLearnUrl ? (
        <a
          href={result.conceptLearnUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-sky-300 underline-offset-4 hover:text-sky-200 hover:underline md:min-h-9"
        >
          Microsoft Learn
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      ) : null}
      {provisional ? null : (
        <p className="sr-only">
          {STAGE_META[result.newStage].name} stage, next review {formatDate(result.nextDueAt)}
        </p>
      )}
    </Panel>
  );
}

function ShortcutLegend({ phase, isMcq }: { phase: Phase; isMcq: boolean }) {
  return (
    <div className="mt-6 hidden flex-wrap items-center gap-x-4 gap-y-2 text-xs text-faint md:flex">
      {phase === "answering" ? (
        <>
          {isMcq ? (
            <span className="flex items-center gap-1">
              <Kbd>1</Kbd>–<Kbd>9</Kbd> option
            </span>
          ) : null}
          <span className="flex items-center gap-1">
            {isMcq ? <Kbd>⇧1</Kbd> : <Kbd>1</Kbd>}–{isMcq ? <Kbd>⇧3</Kbd> : <Kbd>3</Kbd>} confidence
          </span>
          <span className="flex items-center gap-1">
            <Kbd>S</Kbd> prove it
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> submit
          </span>
        </>
      ) : null}
      {phase === "result" ? (
        <span className="flex items-center gap-1">
          <Kbd>Enter</Kbd> or <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> next
        </span>
      ) : null}
      <span className="flex items-center gap-1">
        <Kbd>Esc</Kbd> leave text field
      </span>
    </div>
  );
}
