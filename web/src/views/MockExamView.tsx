import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flag,
  History,
  PlayCircle,
  Send,
  Trophy,
  XCircle,
} from "lucide-react";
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
  type Draft,
  emptyDraft,
  optionByDigit,
  toggleOption,
} from "../components/CardBody.tsx";
import {
  Badge,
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
import { cx, DOMAIN_ACCENT, DOMAIN_META, formatClock, formatDateTime, pct } from "../lib/format.ts";
import {
  digitFromCode,
  isPlainKey,
  isSubmitCombo,
  useAsync,
  useHotkeys,
  useNow,
} from "../lib/hooks.ts";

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
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader title="Mock Exam" subtitle="Full-length AZ-900 simulation under exam rules" />
      {error ? (
        <div className="mb-4">
          <ErrorBanner message={error} />
        </div>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-5">
        <Panel className="flex flex-col gap-5 p-6 lg:col-span-3">
          <dl className="grid grid-cols-3 divide-x divide-slate-800">
            <Rule value="40" label="questions" />
            <Rule value="45" label="minutes" />
            <Rule value="700" label="of 1000 to pass" />
          </dl>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed text-slate-300 marker:text-slate-600">
            <li>Questions are weighted across the three official domains.</li>
            <li>Yes / No triplets award no partial credit: all three must be right.</li>
            <li>Flag questions to revisit them; you can navigate freely before submitting.</li>
            <li>The exam auto-submits when the timer reaches zero.</li>
          </ul>
          <div>
            <Button
              variant="primary"
              size="lg"
              onClick={onStart}
              loading={busy}
              icon={<PlayCircle className="h-5 w-5" aria-hidden="true" />}
            >
              Start mock exam
            </Button>
          </div>
        </Panel>
        <Panel className="lg:col-span-2">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-200">
            <History className="h-4 w-4" aria-hidden="true" />
            Past attempts
          </h2>
          {history.loading && !history.data ? <Spinner /> : null}
          {history.error ? <ErrorBanner message={history.error} onRetry={history.reload} /> : null}
          {history.data && attempts.length === 0 ? (
            <p className="text-sm text-faint">No attempts yet.</p>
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

function Rule({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col-reverse px-3 first:pl-0 last:pr-0">
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="text-2xl font-semibold text-slate-50 tabular-nums md:text-3xl">{value}</dd>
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
    const digit = digitFromCode(event.code);
    if (digit !== null && question.card.format === "exam_mcq") {
      const card = question.card;
      const optionId = optionByDigit(card, digit);
      if (optionId) {
        setDraft((d) => toggleOption(card, d, optionId));
        return true;
      }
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
      <div className="sticky top-0 z-20 -mx-4 mb-4 flex items-center gap-3 border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <span className="text-sm font-semibold whitespace-nowrap text-slate-200 tabular-nums">
          Question {index + 1}
          <span className="font-normal text-faint"> / {total}</span>
        </span>
        <ProgressBar value={answeredCount} max={total} className="hidden max-w-48 sm:block" />
        <span className="hidden text-xs text-slate-400 tabular-nums sm:inline">
          {answeredCount} answered
        </span>
        <span
          className={cx(
            "ml-auto flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-base font-semibold tabular-nums",
            lowTime
              ? "border-rose-500/60 bg-rose-500/15 text-rose-200 motion-safe:animate-pulse"
              : "border-slate-700 bg-slate-900 text-slate-100",
          )}
          role="timer"
          aria-label="Time remaining"
        >
          <Clock className="h-4 w-4" aria-hidden="true" />
          {formatClock(remaining)}
        </span>
        <Button
          variant="primary"
          onClick={() => setConfirming(true)}
          aria-label="Submit exam"
          icon={<Send className="h-4 w-4" aria-hidden="true" />}
        >
          <span className="hidden sm:inline">Submit</span>
        </Button>
      </div>

      {error ? (
        <div className="mb-4">
          <ErrorBanner message={error} onRetry={() => void onSubmit(state)} />
        </div>
      ) : null}

      <div className="flex flex-col gap-4 lg:flex-row">
        <Panel className="flex min-w-0 flex-1 flex-col gap-5 p-4 md:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={DOMAIN_ACCENT[question.domainId]}>
              {DOMAIN_META[question.domainId].short}
            </Badge>
            <Button
              size="sm"
              variant={flagged ? "warning-soft" : "outline"}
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
          <CardBody key={question.id} card={question.card} draft={draft} onDraft={setDraft} />
          <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-4">
            <Button
              onClick={() => go(index - 1)}
              disabled={index === 0}
              icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
            >
              Previous
            </Button>
            {index === total - 1 ? (
              <Button variant="primary" onClick={() => setConfirming(true)}>
                Review & submit
              </Button>
            ) : (
              <Button variant="primary" onClick={() => go(index + 1)}>
                Next
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        </Panel>

        <Panel
          className="lg:w-72 lg:shrink-0 lg:self-start"
          as="aside"
          aria-label="Question navigator"
        >
          <h2 className="mb-3 text-sm font-medium text-slate-300">Questions</h2>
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
                    "relative flex aspect-square min-h-11 items-center justify-center rounded-md border text-xs font-semibold tabular-nums transition-colors md:min-h-9",
                    answered
                      ? "border-sky-500/50 bg-sky-500/20 text-sky-100"
                      : "border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800",
                    i === index && "ring-2 ring-sky-300 ring-offset-2 ring-offset-slate-900",
                  )}
                >
                  {i + 1}
                  {isFlagged ? (
                    <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full border border-slate-950 bg-amber-400" />
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-500/40" />
              answered
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              flagged
            </span>
          </div>
          <div className="mt-4 hidden flex-col gap-1 text-xs text-faint md:flex">
            <span>
              <Kbd>←</Kbd> <Kbd>→</Kbd> navigate · <Kbd>F</Kbd> flag
            </span>
            <span>
              <Kbd>1</Kbd>–<Kbd>4</Kbd> option · <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> submit
            </span>
          </div>
          <button
            type="button"
            className="mt-4 min-h-11 rounded text-xs text-slate-400 underline-offset-4 hover:text-rose-300 hover:underline"
            onClick={() => {
              if (window.confirm("Abandon this mock exam? Your answers will be lost.")) {
                onAbandon();
              }
            }}
          >
            Abandon exam
          </button>
        </Panel>
      </div>

      {confirming ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
        >
          <Panel tone="raised" className="w-full max-w-md p-6 shadow-2xl shadow-black/50">
            <h2 id="confirm-title" className="text-lg font-semibold text-slate-50">
              Submit your exam?
            </h2>
            <ul className="mt-3 flex flex-col gap-1 text-sm text-slate-300 tabular-nums">
              <li>
                {answeredCount} / {total} answered
              </li>
              {unanswered > 0 ? (
                <li className="text-amber-300">{unanswered} unanswered will be scored as wrong</li>
              ) : null}
              {state.flags.length > 0 ? (
                <li className="text-amber-300">{state.flags.length} still flagged for review</li>
              ) : null}
              <li className="text-slate-400">Time left {formatClock(remaining)}</li>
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
                Submit exam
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
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        title="Mock exam result"
        subtitle={formatDateTime(result.submittedAt)}
        actions={
          <Button onClick={onBack} icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}>
            Back to lobby
          </Button>
        }
      />
      <div className="grid gap-4 md:grid-cols-3">
        <Panel
          tone={result.passed ? "success" : "danger"}
          className="flex flex-col items-center justify-center gap-2 py-8 text-center"
        >
          {result.passed ? (
            <Trophy className="h-8 w-8 text-emerald-300" aria-hidden="true" />
          ) : (
            <XCircle className="h-8 w-8 text-rose-300" aria-hidden="true" />
          )}
          <div className="text-5xl font-semibold tracking-tight text-slate-50 tabular-nums">
            {result.scaledScore}
          </div>
          <div className="text-sm text-slate-400 tabular-nums">/ 1000 · pass at {PASS_SCORE}</div>
          <Badge
            className={
              result.passed
                ? "border-emerald-400 bg-emerald-500/20 text-sm text-emerald-200"
                : "border-rose-400 bg-rose-500/20 text-sm text-rose-200"
            }
          >
            {result.passed ? "Pass" : "Fail"}
          </Badge>
          <div className="text-xs text-slate-400 tabular-nums">
            {result.correctCount} / {result.totalCount} correct
          </div>
        </Panel>
        <Panel className="flex flex-col gap-3 md:col-span-2">
          <h2 className="text-sm font-medium text-slate-300">By domain</h2>
          {result.domainScores.map((d) => (
            <div key={d.domainId} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-200">
                  {DOMAIN_META[d.domainId].short}{" "}
                  <span className="text-xs text-faint">{DOMAIN_META[d.domainId].weight}</span>
                </span>
                <span className="text-slate-400 tabular-nums">
                  {d.correct}/{d.total} · {pct(d.ratio)}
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

      <Panel className="mt-4">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-base font-semibold text-slate-100">Review</h2>
          {(
            [
              ["all", `All (${result.questions.length})`],
              ["missed", `Missed only (${missedCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={cx(
                "min-h-9 rounded-full border px-3 text-xs font-medium max-md:min-h-11",
                filter === key
                  ? "border-sky-400 bg-sky-500/15 text-sky-100"
                  : "border-slate-700 text-slate-400 hover:text-slate-200",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {visible.length === 0 ? (
          <p className="py-6 text-center text-sm text-emerald-300">Nothing missed. Excellent.</p>
        ) : null}
        <ol className="flex flex-col divide-y divide-slate-800 border-t border-slate-800">
          {visible.map((qr) => {
            const q = byId.get(qr.questionId);
            const number = result.questions.indexOf(qr) + 1;
            return (
              <li key={qr.questionId} className="py-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {qr.correct ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-300" aria-hidden="true" />
                  )}
                  <span className="text-xs text-slate-400 tabular-nums">Q{number}</span>
                  <span className="text-sm font-medium text-slate-200">
                    {conceptTitle(qr.conceptId)}
                  </span>
                </div>
                {q ? <QuestionRecap question={q} draft={drafts[q.id]} /> : null}
                <p className="mt-2 max-w-[72ch] text-sm leading-relaxed text-pretty text-slate-300">
                  {qr.explanation}
                </p>
                {qr.conceptLearnUrl ? (
                  <a
                    href={qr.conceptLearnUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex min-h-11 items-center gap-1 rounded text-xs font-medium text-sky-300 underline-offset-4 hover:text-sky-200 hover:underline md:min-h-9"
                  >
                    Microsoft Learn
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
              </li>
            );
          })}
        </ol>
      </Panel>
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
          {chosen.length > 0 ? chosen.join(" · ") : "No answer"}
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
