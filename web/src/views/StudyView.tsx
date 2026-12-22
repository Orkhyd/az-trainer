import { ArrowRight, ExternalLink, Loader2 } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { CardAnswer, ConfidenceLevel, GradeResult, StudyCard } from "../../../shared/types.ts";
import {
  buildAnswer,
  CardBody,
  CardStem,
  type Draft,
  emptyDraft,
  optionByLetter,
  toggleOption,
} from "../components/CardBody.tsx";
import { ConceptMap } from "../components/ConceptMap.tsx";
import {
  Button,
  ConfidencePicker,
  DictationArea,
  EmptyState,
  ErrorBanner,
  Kbd,
  Spinner,
} from "../components/ui.tsx";
import { api, errorMessage, type StudyMode } from "../lib/api.ts";
import { useApp } from "../lib/appContext.ts";
import { comesBack, cx, DOMAIN_META, topicOf, whyNow } from "../lib/format.ts";
import { digitFromCode, isPlainKey, isSubmitCombo, useHotkeys } from "../lib/hooks.ts";

type Phase = "loading" | "answering" | "result" | "empty" | "error";

const CONFIDENCE_BY_DIGIT: Record<number, ConfidenceLevel> = {
  1: "guess",
  2: "unsure",
  3: "solid",
};

const DEFAULT_CONFIDENCE: ConfidenceLevel = "unsure";

export function StudyView({ params }: { params: Record<string, string> }) {
  const { navigate, refreshDashboard, conceptById, conceptTitle, dashboard } = useApp();
  const mode: StudyMode = params.mode === "confusion" ? "confusion" : "normal";
  const targetConceptId = params.conceptId ?? "";

  const [phase, setPhase] = useState<Phase>("loading");
  const [card, setCard] = useState<StudyCard | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [confidence, setConfidence] = useState<ConfidenceLevel>(DEFAULT_CONFIDENCE);
  const [result, setResult] = useState<GradeResult | null>(null);
  const [followUpText, setFollowUpText] = useState("");
  const [followUpResult, setFollowUpResult] = useState<GradeResult | null>(null);
  const [busy, setBusy] = useState<"submit" | "followup" | "prove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessionDone, setSessionDone] = useState(0);
  const startedAt = useRef(Date.now());
  const loadSeq = useRef(0);
  const nextButton = useRef<HTMLButtonElement>(null);

  const resetForCard = useCallback((next: StudyCard | null) => {
    setCard(next);
    setDraft(emptyDraft());
    setConfidence(DEFAULT_CONFIDENCE);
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
      resetForCard(res.card);
      setPhase(res.card ? "answering" : "empty");
      window.scrollTo({ top: 0 });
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
  const oneTap = card?.format === "exam_mcq" && !card.multiSelect;
  const canProve = phase === "answering" && card !== null && card.stage <= 2 && !card.isProveIt;
  const pendingFollowUp = result?.needsFollowUp === true && followUpResult === null;
  const finalResult = followUpResult ?? (result && !result.needsFollowUp ? result : null);

  useEffect(() => {
    if (finalResult) {
      nextButton.current?.focus({ preventScroll: true });
    }
  }, [finalResult]);

  const send = useCallback(
    async (given: CardAnswer | null) => {
      if (!card || !given || busy || phase !== "answering") {
        return;
      }
      setBusy("submit");
      setError(null);
      try {
        const graded = await api.submit({
          cardId: card.id,
          answer: given,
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
        if (given.format === "exam_mcq") {
          setDraft(emptyDraft());
        }
      } finally {
        setBusy(null);
      }
    },
    [card, busy, phase, confidence, refreshDashboard],
  );

  const pick = useCallback(
    (optionId: string) => {
      if (card?.format !== "exam_mcq" || busy || phase !== "answering") {
        return;
      }
      const picked = toggleOption(card, draft, optionId);
      if (card.multiSelect) {
        setDraft(picked);
        return;
      }
      const only = { ...draft, selected: [optionId] };
      setDraft(only);
      void send(buildAnswer(card, only));
    },
    [card, busy, phase, draft, send],
  );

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

  useHotkeys((event) => {
    if (event.key === "Escape") {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      return true;
    }
    if (isSubmitCombo(event)) {
      if (phase === "answering") {
        void send(answer);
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
      const level = CONFIDENCE_BY_DIGIT[digitFromCode(event.code) ?? 0];
      if (level) {
        setConfidence(level);
        return true;
      }
      const optionId = optionByLetter(card, event.key);
      if (optionId) {
        pick(optionId);
        return true;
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
  const showCard = card !== null && (phase === "answering" || phase === "result");
  const reason = useRef<string | null>(null);
  if (phase === "answering") {
    reason.current = whyNow(concept);
  }

  return (
    <div className={cx("grid w-full grid-rows-[1fr_auto] gap-8", finalResult && "max-md:pb-32")}>
      <div className="mx-auto grid w-full max-w-[1240px] content-start gap-4 md:content-center md:gap-6">
        {showCard ? (
          <div className="flex flex-wrap items-center gap-x-[22px] gap-y-1 text-base text-slate-400">
            {concept ? (
              <b className="font-semibold text-sky-400" title={DOMAIN_META[concept.domainId].short}>
                {topicOf(concept.objective)}
              </b>
            ) : null}
            <span>
              {card.isConfusionDrill
                ? "You mix these up"
                : card.isProveIt
                  ? "The harder version"
                  : targetConceptId
                    ? `You picked ${conceptTitle(targetConceptId)}`
                    : reason.current}
            </span>
            {targetConceptId || mode === "confusion" ? (
              <button
                type="button"
                onClick={() => navigate("study")}
                className="-my-2 min-h-11 rounded-md font-semibold text-slate-100 underline decoration-slate-600 underline-offset-4 hover:decoration-sky-400"
              >
                Back to today's questions
              </button>
            ) : null}
          </div>
        ) : null}

        {error && phase !== "error" ? <ErrorBanner message={error} /> : null}
        {phase === "loading" ? <Spinner label="Getting your next question" /> : null}
        {phase === "error" && error ? <ErrorBanner message={error} onRetry={load} /> : null}
        {phase === "empty" ? <NothingLeft mode={mode} done={sessionDone} /> : null}

        {showCard ? (
          <>
            <CardStem card={card} />
            {phase === "answering" ? (
              <ConfidencePicker
                value={confidence}
                onChange={setConfidence}
                disabled={busy !== null}
              />
            ) : null}
            <CardBody
              key={card.id}
              card={card}
              draft={draft}
              onDraft={setDraft}
              disabled={phase !== "answering" || busy !== null}
              breakdown={result?.breakdown ?? null}
              onPick={card.format === "exam_mcq" ? pick : undefined}
            />
          </>
        ) : null}

        {phase === "answering" && card ? (
          <div className="flex min-h-[58px] flex-wrap items-center gap-x-5 gap-y-3">
            {oneTap ? null : (
              <Button
                variant="primary"
                size="lg"
                className="max-md:w-full"
                onClick={() => void send(answer)}
                disabled={answer === null || busy !== null}
                loading={busy === "submit"}
              >
                Check my answer
              </Button>
            )}
            {oneTap && busy === "submit" ? (
              <span className="flex items-center gap-2 text-base text-slate-400" role="status">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                Checking
              </span>
            ) : null}
            {canProve ? (
              <button
                type="button"
                onClick={() => void proveIt()}
                disabled={busy !== null}
                className="min-h-11 rounded-md text-left text-base text-slate-400 hover:text-slate-100"
              >
                Too easy?{" "}
                <span className="font-semibold text-slate-100 underline decoration-slate-600 underline-offset-4">
                  Skip to the harder version
                </span>
              </button>
            ) : null}
            <KeyHints card={card} canProve={canProve} />
          </div>
        ) : null}

        {pendingFollowUp && result ? (
          <FollowUp
            result={result}
            text={followUpText}
            onText={setFollowUpText}
            onSend={sendFollowUp}
            busy={busy === "followup"}
          />
        ) : null}

        {finalResult && card ? (
          <div className="grid items-start gap-x-8 gap-y-2 md:min-h-[58px] md:grid-cols-[minmax(0,1fr)_auto]">
            <div
              className="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:grid max-md:gap-2.5 max-md:bg-slate-900 max-md:px-4 max-md:pt-3 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))] md:contents"
              aria-live="polite"
            >
              <p className="text-[clamp(19px,1.7vw,24px)] leading-snug font-semibold text-balance">
                {comesBack(finalResult, confidence)}
              </p>
              <Button
                ref={nextButton}
                variant="primary"
                size="lg"
                className="max-md:w-full md:row-span-2"
                onClick={next}
              >
                Next question
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Button>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Explanation result={finalResult} />
              <div className="flex flex-wrap gap-x-6">
                {finalResult.confusedWithConceptId ? (
                  <QuietLink
                    href={`#/study?mode=confusion&conceptId=${encodeURIComponent(finalResult.conceptId)}`}
                  >
                    Compare {conceptTitle(finalResult.conceptId)} and{" "}
                    {conceptTitle(finalResult.confusedWithConceptId)}
                  </QuietLink>
                ) : null}
                {finalResult.conceptLearnUrl ? (
                  <QuietLink href={finalResult.conceptLearnUrl} external>
                    Read it on Microsoft Learn
                  </QuietLink>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {dashboard ? (
        <ConceptMap
          concepts={dashboard.concepts}
          currentId={showCard ? card.conceptId : null}
          hideCurrentTitle={phase === "answering"}
        />
      ) : null}
    </div>
  );
}

function Explanation({ result }: { result: GradeResult }) {
  const text = result.breakdown ? result.breakdown.explanation : result.feedback;
  return text ? (
    <p className="max-w-[44em] text-[18px] leading-normal text-pretty whitespace-pre-line text-slate-300">
      {text}
    </p>
  ) : null;
}

function QuietLink({
  href,
  external = false,
  children,
}: {
  href: string;
  external?: boolean;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-base font-semibold text-slate-100 underline decoration-slate-600 underline-offset-4 hover:decoration-sky-400"
    >
      <span>{children}</span>
      {external ? <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
    </a>
  );
}

function FollowUp({
  result,
  text,
  onText,
  onSend,
  busy,
}: {
  result: GradeResult;
  text: string;
  onText: (value: string) => void;
  onSend: (value: string) => Promise<void>;
  busy: boolean;
}) {
  return (
    <section
      aria-labelledby="followup-title"
      className="flex flex-col gap-3.5 rounded-[14px] bg-slate-900 p-4 md:p-6"
    >
      <p className="max-w-[44em] text-[18px] leading-normal text-pretty text-slate-300">
        {result.feedback}
      </p>
      <h2
        id="followup-title"
        className="max-w-[30em] text-[clamp(21px,2vw,28px)] leading-tight font-bold tracking-[-0.02em] text-balance"
      >
        {result.followUpPrompt}
      </h2>
      <DictationArea
        value={text}
        onValueChange={onText}
        autoFocusDesktop
        disabled={busy}
        placeholder="Add what was missing"
        aria-label="Your second try"
        className="min-h-28 bg-slate-950"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="lg"
          className="max-md:w-full"
          onClick={() => void onSend(text)}
          disabled={!text.trim()}
          loading={busy}
        >
          Check again
        </Button>
        <Button
          variant="ghost"
          size="lg"
          className="max-md:w-full"
          onClick={() => void onSend("I don't know.")}
          disabled={busy}
        >
          I don't know
        </Button>
      </div>
    </section>
  );
}

function NothingLeft({ mode, done }: { mode: StudyMode; done: number }) {
  const { navigate } = useApp();
  const confusion = mode === "confusion";
  return (
    <EmptyState
      title={confusion ? "You have no mix-ups left." : "That's all for today."}
      action={
        <div className="flex flex-wrap gap-2.5">
          {confusion ? (
            <Button variant="primary" size="lg" onClick={() => navigate("study")}>
              Back to today's questions
            </Button>
          ) : (
            <Button variant="primary" size="lg" onClick={() => navigate("mock")}>
              Take a mock exam
            </Button>
          )}
          <Button size="lg" onClick={() => navigate("dashboard")}>
            See your progress
          </Button>
        </div>
      }
    >
      {done > 0 ? `You answered ${done} question${done === 1 ? "" : "s"} just now. ` : ""}
      {confusion
        ? "New ones show up here when you take one concept for another."
        : "Nothing is due and today's new concepts are done. You can raise the daily limit in Settings."}
    </EmptyState>
  );
}

function KeyHints({ card, canProve }: { card: StudyCard; canProve: boolean }) {
  const mcq = card.format === "exam_mcq" ? card : null;
  const last = mcq ? "ABCDEFGHI"[mcq.options.length - 1] : null;
  return (
    <p className="ml-auto hidden items-center gap-x-4 gap-y-2 text-xs text-faint lg:flex">
      {last ? (
        <span>
          <Kbd>A</Kbd> to <Kbd>{last}</Kbd> answer
        </span>
      ) : null}
      <span>
        <Kbd>1</Kbd> to <Kbd>3</Kbd> how sure
      </span>
      {canProve ? (
        <span>
          <Kbd>S</Kbd> harder
        </span>
      ) : null}
      {mcq && !mcq.multiSelect ? null : (
        <span>
          <Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd> check
        </span>
      )}
    </p>
  );
}
