import { ArrowLeft, ArrowRight, CheckCircle2, ExternalLink, Flag, XCircle } from "lucide-react";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  MockExamAnswer,
  MockExamQuestion,
  MockExamResult,
  MockExamStartResponse,
} from "../../../shared/types.ts";
import {
  buildExamAnswer,
  CardBody,
  CardStem,
  type Draft,
  emptyDraft,
  optionByLetter,
  toggleOption,
} from "../components/CardBody.tsx";
import {
  Button,
  ErrorBanner,
  Kbd,
  PageHeader,
  Panel,
  ProgressBar,
  Spinner,
} from "../components/ui.tsx";
import { api, errorMessage } from "../lib/api.ts";
import { useApp } from "../lib/appContext.ts";
import { cx, DOMAIN_META, formatClock, formatDateTime, pct } from "../lib/format.ts";
import { isPlainKey, isSubmitCombo, useAsync, useHotkeys, useNow } from "../lib/hooks.ts";

const STORAGE_KEY = "az900.mock.inProgress";
const PASS_SCORE = 700;

interface InProgress {
  exam: MockExamStartResponse;
  deadline: number;
  drafts: Record<string, Draft>;
  flags: string[];
  index: number;
}

function loadInProgress(): InProgress | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as InProgress;
    return parsed?.exam?.examId ? parsed : null;
  } catch {
    return null;
  }
}

function saveInProgress(value: InProgress | null): void {
  try {
    if (value) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    return;
  }
}

export function MockExamView() {
  const [progress, setProgress] = useState<InProgress | null>(loadInProgress);
  const [result, setResult] = useState<{
    result: MockExamResult;
    questions: MockExamQuestion[] | null;
    drafts: Record<string, Draft>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { refreshDashboard } = useApp();

  useEffect(() => {
    saveInProgress(progress);
  }, [progress]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const exam = await api.mockStart();
      setResult(null);
      setProgress({
        exam,
        deadline: Date.now() + exam.durationMinutes * 60_000,
        drafts: {},
        flags: [],
        index: 0,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = useCallback(
    async (state: InProgress) => {
      setBusy(true);
      setError(null);
      try {
        const answers: MockExamAnswer[] = state.exam.questions.flatMap((q) => {
          const draft = state.drafts[q.id];
          const answer = draft ? buildExamAnswer(q.card, draft) : null;
          return answer ? [{ questionId: q.id, answer, flagged: state.flags.includes(q.id) }] : [];
        });
        const res = await api.mockSubmit({ examId: state.exam.examId, answers });
        setResult({ result: res, questions: state.exam.questions, drafts: state.drafts });
        setProgress(null);
        void refreshDashboard();
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [refreshDashboard],
  );

  if (result) {
    return (
      <ResultScreen
        result={result.result}
        questions={result.questions}
        drafts={result.drafts}
        onBack={() => setResult(null)}
      />
    );
  }

  if (progress) {
    return (
      <ExamScreen
        state={progress}
        onChange={setProgress}
        onSubmit={submit}
        busy={busy}
        error={error}
        onAbandon={() => setProgress(null)}
      />
    );
  }

  return (
    <Lobby
      onStart={start}
      busy={busy}
      error={error}
      onOpen={(r) => setResult({ result: r, questions: null, drafts: {} })}
    />
  );
}

function Lobby({
  onStart,
  busy,
  error,
  onOpen,
}: {
  onStart: () => void;
  busy: boolean;
  error: string | null;
  onOpen: (r: MockExamResult) => void;
}) {
  const history = useAsync(() => api.mockHistory(), []);
  const attempts = useMemo(
    () => [...(history.data ?? [])].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    [history.data],
  );
  return (
    <div className="mx-auto w-full max-w-[1240px]">
      {error ? (
        <div className="mb-4">
          <ErrorBanner message={error} />
        </div>
      ) : null}
      <div className="grid items-start gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col items-start gap-6">
          <h1 className="max-w-[14em] text-[clamp(31px,4.4vw,62px)] leading-[1.04] font-bold tracking-[-0.03em] text-balance">
            40 questions, 45 minutes, 700 to pass.
          </h1>
          <ul className="flex max-w-[36em] flex-col gap-2 text-[18px] leading-normal text-pretty text-slate-300">
            <li>The three parts of the exam count as much as they do on the day.</li>
            <li>On yes or no questions, all three answers must be right.</li>
            <li>Flag what you want to look at again, and go back to it any time.</li>
            <li>When the time is up, the exam is handed in for you.</li>
          </ul>
          <Button
            variant="primary"
            size="lg"
            className="max-md:w-full"
            onClick={onStart}
            loading={busy}
          >
            Start the exam
          </Button>
        </div>
        <Panel>
          <h2 className="mb-3 text-lg font-semibold">Past exams</h2>
          {history.loading && !history.data ? <Spinner /> : null}
          {history.error ? <ErrorBanner message={history.error} onRetry={history.reload} /> : null}
          {history.data && attempts.length === 0 ? (
            <p className="text-base text-slate-400">None yet.</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {attempts.map((a) => (
              <li key={a.examId}>
                <button
                  type="button"
                  onClick={() => onOpen(a)}
                  aria-label={`${a.passed ? "Passed" : "Failed"} ${formatDateTime(a.submittedAt)}, score ${a.scaledScore}`}
                  className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-slate-800/70"
                >
                  {a.passed ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-300" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-5 w-5 text-rose-300" aria-hidden="true" />
                  )}
                  <span className="flex-1 text-sm text-slate-300">
                    {formatDateTime(a.submittedAt)}
                  </span>
                  <span
                    className={cx(
                      "text-sm font-semibold tabular-nums",
                      a.passed ? "text-emerald-300" : "text-rose-300",
                    )}
                  >
                    {a.scaledScore}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function ExamScreen({
  state,
  onChange,
  onSubmit,
  onAbandon,
  busy,
  error,
}: {
  state: InProgress;
  onChange: Dispatch<SetStateAction<InProgress | null>>;
  onSubmit: (state: InProgress) => Promise<void>;
  onAbandon: () => void;
  busy: boolean;
  error: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const now = useNow(1000);
  const remaining = state.deadline - now;
  const autoSubmitted = useRef(false);
  const { exam, index } = state;
  const total = exam.questions.length;
  const question = exam.questions[index];
  const draft = (question && state.drafts[question.id]) ?? emptyDraft();
  const flagged = question ? state.flags.includes(question.id) : false;

  const isAnswered = useCallback(
    (q: MockExamQuestion) => {
      const d = state.drafts[q.id];
      return d ? buildExamAnswer(q.card, d) !== null : false;
    },
    [state.drafts],
  );
  const answeredCount = exam.questions.filter(isAnswered).length;

  useEffect(() => {
    if (remaining <= 0 && !autoSubmitted.current && !busy) {
      autoSubmitted.current = true;
      setConfirming(false);
      void onSubmit(state);
    }
  }, [remaining, busy, onSubmit, state]);

  const setDraft = (updater: (prev: Draft) => Draft) => {
    if (!question) {
      return;
    }
    const qid = question.id;
    onChange((prev) =>
      prev
        ? {
            ...prev,
            drafts: { ...prev.drafts, [qid]: updater(prev.drafts[qid] ?? emptyDraft()) },
          }
        : prev,
    );
  };
  const go = (target: number) => {
    if (target >= 0 && target < total) {
      onChange((prev) => (prev ? { ...prev, index: target } : prev));
    }
  };
  const toggleFlag = () => {
    if (!question) {
      return;
    }
    const qid = question.id;
    onChange((prev) =>
      prev
        ? {
            ...prev,
            flags: prev.flags.includes(qid)
              ? prev.flags.filter((id) => id !== qid)
              : [...prev.flags, qid],
          }
        : prev,
    );
  };

  useHotkeys((event) => {
    if (confirming) {
      if (event.key === "Escape") {
        setConfirming(false);
        return true;
      }
      if (isSubmitCombo(event)) {
        void onSubmit(state);
        return true;
      }
      return undefined;
    }
    if (isSubmitCombo(event)) {
      setConfirming(true);
      return true;
    }
    if (!isPlainKey(event) || !question) {
      return undefined;
    }
    if (event.key === "ArrowRight" || event.key.toLowerCase() === "j") {
      go(index + 1);
      return true;
    }
    if (event.key === "ArrowLeft" || event.key.toLowerCase() === "k") {
      go(index - 1);
      return true;
    }
    if (event.key.toLowerCase() === "f") {
      toggleFlag();
      return true;
    }
    const card = question.card;
    const optionId = optionByLetter(card, event.key);
    if (card.format === "exam_mcq" && optionId) {
      setDraft((d) => toggleOption(card, d, optionId));
      return true;
    }
    return undefined;
  });

  if (!question) {
    return <ErrorBanner message="This exam has no questions." onRetry={onAbandon} />;
  }

  const lowTime = remaining < 5 * 60_000;
  const unanswered = total - answeredCount;

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="sticky top-0 z-20 -mx-4 mb-5 flex items-center gap-4 bg-slate-950 px-4 py-3 md:mx-0 md:px-0">
        <span className="text-lg font-bold whitespace-nowrap tabular-nums">
          {index + 1}
          <span className="font-normal text-slate-400"> of {total}</span>
        </span>
        <span className="hidden text-base text-slate-400 tabular-nums sm:inline">
          {answeredCount} answered
        </span>
        <span
          className={cx(
            "ml-auto text-[26px] leading-none font-bold tracking-[-0.02em] tabular-nums",
            lowTime ? "text-rose-300" : "text-slate-100",
          )}
          role="timer"
          aria-label="Time remaining"
        >
          {formatClock(remaining)}
        </span>
        <Button onClick={() => setConfirming(true)}>Hand in</Button>
      </div>

      {error ? (
        <div className="mb-4">
          <ErrorBanner message={error} onRetry={() => void onSubmit(state)} />
        </div>
      ) : null}

      <div className="flex flex-col gap-4 lg:flex-row">
        <section
          aria-label={`Question ${index + 1}`}
          className="flex min-w-0 flex-1 flex-col gap-5 lg:pr-6"
        >
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-base font-semibold text-sky-400">
              {DOMAIN_META[question.domainId].short}
            </b>
            <Button
              size="sm"
              variant={flagged ? "warning-soft" : "secondary"}
              className="ml-auto"
              onClick={toggleFlag}
              aria-pressed={flagged}
              icon={<Flag className="h-4 w-4" aria-hidden="true" />}
            >
              {flagged ? "Flagged" : "Flag"}
              <span className="hidden md:inline">
                <Kbd>F</Kbd>
              </span>
            </Button>
          </div>
          <CardStem card={question.card} />
          <CardBody
            key={question.id}
            card={question.card}
            draft={draft}
            onDraft={setDraft}
            narrow
          />
          <div className="flex items-center justify-between gap-2">
            <Button
              onClick={() => go(index - 1)}
              disabled={index === 0}
              icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
            >
              Previous
            </Button>
            {index === total - 1 ? (
              <Button variant="primary" onClick={() => setConfirming(true)}>
                Hand in
              </Button>
            ) : (
              <Button variant="primary" onClick={() => go(index + 1)}>
                Next
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        </section>

        <Panel
          className="lg:w-72 lg:shrink-0 lg:self-start"
          as="aside"
          aria-label="Question navigator"
        >
          <h2 className="mb-3 text-lg font-semibold">All {total} questions</h2>
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
            {exam.questions.map((q, i) => {
              const answered = isAnswered(q);
              const isFlagged = state.flags.includes(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === index ? "step" : undefined}
                  aria-label={`Question ${i + 1}${answered ? ", answered" : ""}${isFlagged ? ", flagged" : ""}`}
                  className={cx(
                    "relative flex h-11 items-center justify-center rounded-md text-sm font-semibold tabular-nums transition-colors",
                    answered
                      ? "bg-sky-400 text-on-sky"
                      : "bg-slate-800 text-slate-300 hover:bg-slate-700",
                    i === index && "outline-3 outline-offset-1 outline-white",
                  )}
                >
                  {i + 1}
                  {isFlagged ? (
                    <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full border-2 border-slate-900 bg-amber-400" />
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <span className="h-3.5 w-3.5 rounded-[3px] bg-sky-400" />
              Answered
            </span>
            <span className="flex items-center gap-1">
              <span className="h-3.5 w-3.5 rounded-full bg-amber-400" />
              Flagged
            </span>
          </div>
          <div className="mt-4 hidden flex-col gap-1 text-xs text-faint md:flex">
            <span>
              <Kbd>←</Kbd> <Kbd>→</Kbd> move, <Kbd>F</Kbd> flag
            </span>
            <span>
              <Kbd>A</Kbd> to <Kbd>D</Kbd> answer
            </span>
          </div>
          <button
            type="button"
            className="mt-3 min-h-11 rounded-md text-base font-semibold text-slate-400 hover:text-rose-300"
            onClick={() => {
              if (window.confirm("Give up this exam? Your answers will be lost.")) {
                onAbandon();
              }
            }}
          >
            Give up this exam
          </button>
        </Panel>
      </div>

      {confirming ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
        >
          <Panel tone="raised" className="w-full max-w-md p-6">
            <h2
              id="confirm-title"
              className="text-[26px] leading-tight font-bold tracking-[-0.02em]"
            >
              Hand in your exam?
            </h2>
            <ul className="mt-3 flex flex-col gap-1 text-base text-slate-300 tabular-nums">
              <li>
                {answeredCount} of {total} answered
              </li>
              {unanswered > 0 ? (
                <li className="text-amber-300">{unanswered} without an answer count as wrong</li>
              ) : null}
              {state.flags.length > 0 ? (
                <li className="text-amber-300">{state.flags.length} still flagged</li>
              ) : null}
              <li className="text-slate-400">{formatClock(remaining)} left</li>
            </ul>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
                Keep working
              </Button>
              <Button
                variant="primary"
                onClick={() => void onSubmit(state)}
                loading={busy}
                autoFocus
              >
                Hand in
              </Button>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}

function ResultScreen({
  result,
  questions,
  drafts,
  onBack,
}: {
  result: MockExamResult;
  questions: MockExamQuestion[] | null;
  drafts: Record<string, Draft>;
  onBack: () => void;
}) {
  const { conceptTitle } = useApp();
  const [filter, setFilter] = useState<"all" | "missed">("missed");
  const byId = useMemo(() => new Map((questions ?? []).map((q) => [q.id, q])), [questions]);
  const missedCount = result.questions.filter((q) => !q.correct).length;
  const visible = result.questions.filter((q) => filter === "all" || !q.correct);

  return (
    <div className="mx-auto w-full max-w-[1240px]">
      <PageHeader
        title={
          result.passed
            ? `${result.scaledScore} points. You passed.`
            : `${result.scaledScore} points. ${PASS_SCORE - result.scaledScore} short of a pass.`
        }
        subtitle={`${result.correctCount} of ${result.totalCount} right, ${formatDateTime(result.submittedAt)}`}
        actions={
          <Button onClick={onBack} icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}>
            All exams
          </Button>
        }
      />
      <div>
        <Panel className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">The three parts of the exam</h2>
          {result.domainScores.map((d) => (
            <div key={d.domainId} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-200">
                  {DOMAIN_META[d.domainId].short}{" "}
                  <span className="text-xs text-faint">{DOMAIN_META[d.domainId].weight}</span>
                </span>
                <span className="text-slate-400 tabular-nums">
                  {d.correct} of {d.total}, {pct(d.ratio)}
                </span>
              </div>
              <ProgressBar
                value={d.ratio}
                barClassName={d.ratio >= 0.7 ? "bg-emerald-400" : "bg-rose-400"}
              />
            </div>
          ))}
        </Panel>
      </div>

      <section className="mt-10" aria-label="Question by question">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-semibold">Question by question</h2>
          {(
            [
              ["all", `All (${result.questions.length})`],
              ["missed", `Missed (${missedCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={cx(
                "min-h-11 rounded-lg px-3.5 text-base font-semibold transition-colors",
                filter === key
                  ? "bg-slate-100 text-on-sky"
                  : "bg-slate-900 text-slate-300 hover:bg-slate-800",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {visible.length === 0 ? (
          <p className="py-6 text-base text-emerald-300">You missed nothing.</p>
        ) : null}
        <ol className="flex flex-col gap-2.5">
          {visible.map((qr) => {
            const q = byId.get(qr.questionId);
            const number = result.questions.indexOf(qr) + 1;
            return (
              <li key={qr.questionId} className="rounded-[14px] bg-slate-900 p-4 md:p-6">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {qr.correct ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-300" aria-label="Right" />
                  ) : (
                    <XCircle className="h-5 w-5 text-rose-300" aria-label="Wrong" />
                  )}
                  <span className="text-base text-slate-400 tabular-nums">{number}</span>
                  <span className="text-lg font-semibold">{conceptTitle(qr.conceptId)}</span>
                </div>
                {q ? <QuestionRecap question={q} draft={drafts[q.id]} /> : null}
                <p className="mt-2 max-w-[44em] text-base text-pretty text-slate-300">
                  {qr.explanation}
                </p>
                {qr.conceptLearnUrl ? (
                  <a
                    href={qr.conceptLearnUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-md text-base font-semibold text-slate-100 underline decoration-slate-600 underline-offset-4 hover:decoration-sky-400"
                  >
                    Read it on Microsoft Learn
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

function QuestionRecap({
  question,
  draft,
}: {
  question: MockExamQuestion;
  draft?: Draft | undefined;
}) {
  const card = question.card;
  if (card.format === "exam_mcq") {
    const chosen = card.options.filter((o) => draft?.selected.includes(o.id)).map((o) => o.text);
    return (
      <div className="text-sm text-slate-200">
        <p className="text-slate-300">{card.prompt}</p>
        <p className="mt-1">
          <span className="text-slate-400">Your answer: </span>
          {chosen.length > 0 ? chosen.join(", ") : "No answer"}
        </p>
      </div>
    );
  }
  return (
    <div className="text-sm text-slate-200">
      <p className="text-slate-300">{card.prompt}</p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {card.statements.map((s, i) => {
          const v = draft?.yesNo[i];
          return (
            <li key={s.id}>
              <span className="mr-2 inline-block w-7 text-xs font-medium text-slate-400">
                {v === true ? "Yes" : v === false ? "No" : "—"}
              </span>
              {s.text}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
