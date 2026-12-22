import { ArrowLeft, ArrowRight } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import type {
  CalibrationAnswer,
  CalibrationStartResponse,
  CalibrationSummary,
  ConfidenceLevel,
  MasteryStage,
} from "../../../shared/types.ts";
import {
  buildExamAnswer,
  CardBody,
  CardStem,
  type Draft,
  draftFromExamAnswer,
  emptyDraft,
  optionByLetter,
  toggleOption,
} from "../components/CardBody.tsx";
import {
  Button,
  ConfidencePicker,
  ErrorBanner,
  Kbd,
  PageHeader,
  Panel,
  ProgressBar,
} from "../components/ui.tsx";
import { api, errorMessage } from "../lib/api.ts";
import { useApp } from "../lib/appContext.ts";
import { cx, DOMAIN_META, pct, STAGE_META } from "../lib/format.ts";
import { digitFromCode, isPlainKey, isSubmitCombo, useHotkeys } from "../lib/hooks.ts";

const CONF_BY_DIGIT: Record<number, ConfidenceLevel> = { 1: "guess", 2: "unsure", 3: "solid" };

export function CalibrationView() {
  const { navigate, refreshDashboard, dashboard } = useApp();
  const [session, setSession] = useState<CalibrationStartResponse | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, CalibrationAnswer>>({});
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [confidence, setConfidence] = useState<ConfidenceLevel | null>(null);
  const [summary, setSummary] = useState<CalibrationSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shownAt = useRef(Date.now());

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.calibrationStart();
      setSession(res);
      setIndex(0);
      setAnswers({});
      setDraft(emptyDraft());
      setConfidence(null);
      setSummary(null);
      shownAt.current = Date.now();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const probe = session?.probes[index] ?? null;
  const total = session?.probes.length ?? 0;
  const answer = probe ? buildExamAnswer(probe.card, draft) : null;
  const ready = answer !== null && confidence !== null;
  const isLast = index === total - 1;

  const goTo = useCallback(
    (target: number, store: Record<string, CalibrationAnswer>) => {
      const nextProbe = session?.probes[target];
      if (!nextProbe) {
        return;
      }
      const saved = store[nextProbe.id];
      setIndex(target);
      setDraft(draftFromExamAnswer(saved?.answer));
      setConfidence(saved?.confidence ?? null);
      shownAt.current = Date.now();
    },
    [session],
  );

  const record = (): Record<string, CalibrationAnswer> | null => {
    if (!probe || !answer || !confidence) {
      return null;
    }
    const prev = answers[probe.id];
    const nextStore = {
      ...answers,
      [probe.id]: {
        probeId: probe.id,
        answer,
        confidence,
        elapsedMs: Math.min(86_400_000, (prev?.elapsedMs ?? 0) + (Date.now() - shownAt.current)),
      },
    };
    setAnswers(nextStore);
    return nextStore;
  };

  const advance = async () => {
    if (!session || busy) {
      return;
    }
    const store = record();
    if (!store) {
      return;
    }
    if (!isLast) {
      goTo(index + 1, store);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.calibrationSubmit({
        sessionId: session.sessionId,
        answers: session.probes.flatMap((p) => {
          const a = store[p.id];
          return a ? [a] : [];
        }),
      });
      setSummary(res);
      setSession(null);
      void refreshDashboard();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const back = () => {
    if (index === 0) {
      return;
    }
    const store = record() ?? answers;
    goTo(index - 1, store);
  };

  useHotkeys((event) => {
    if (!probe) {
      return undefined;
    }
    if (isSubmitCombo(event)) {
      void advance();
      return true;
    }
    if (!isPlainKey(event)) {
      return undefined;
    }
    const conf = CONF_BY_DIGIT[digitFromCode(event.code) ?? 0];
    if (conf) {
      setConfidence(conf);
      return true;
    }
    const card = probe.card;
    const optionId = optionByLetter(card, event.key);
    if (card.format === "exam_mcq" && optionId) {
      setDraft((d) => toggleOption(card, d, optionId));
      return true;
    }
    return undefined;
  }, probe !== null);

  if (summary) {
    return <SummaryScreen summary={summary} onRestart={start} />;
  }

  if (!session || !probe) {
    return (
      <div className="mx-auto grid w-full max-w-[1240px] content-start gap-6 md:content-center">
        {error ? <ErrorBanner message={error} /> : null}
        <h1 className="max-w-[17em] text-[clamp(31px,4.4vw,62px)] leading-[1.04] font-bold tracking-[-0.03em] text-balance">
          18 questions to find out what you already know.
        </h1>
        <p className="max-w-[36em] text-[clamp(18px,1.5vw,21px)] leading-normal text-pretty text-slate-300">
          It takes about ten minutes and covers the three parts of the exam. What you know starts
          further along. What you were certain about and got wrong comes first.
        </p>
        {dashboard?.calibrated ? (
          <p className="text-[18px] text-amber-300">
            You already did this once. Doing it again resets the concepts it asks about.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="primary"
            size="lg"
            className="max-md:w-full"
            onClick={start}
            loading={busy}
          >
            Start the 18 questions
          </Button>
          <Button
            variant="ghost"
            size="lg"
            className="max-md:w-full"
            onClick={() => navigate("study")}
          >
            Skip it and study
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid w-full grid-rows-[1fr_auto] gap-6">
      <div className="mx-auto grid w-full max-w-[1240px] content-start gap-4 md:content-center md:gap-6">
        <p className="flex flex-wrap gap-x-[22px] gap-y-1 text-base text-slate-400">
          <b className="font-semibold text-sky-400">{DOMAIN_META[probe.domainId].short}</b>
          <span className="tabular-nums">
            Question {index + 1} of {total}
          </span>
        </p>
        {error ? <ErrorBanner message={error} /> : null}
        <CardStem card={probe.card} />
        <ConfidencePicker value={confidence} onChange={setConfidence} disabled={busy} />
        <CardBody
          key={probe.id}
          card={probe.card}
          draft={draft}
          onDraft={setDraft}
          disabled={busy}
        />
        <div className="flex min-h-[58px] flex-wrap items-center gap-2.5">
          <Button
            variant="primary"
            size="lg"
            className="max-md:flex-1"
            onClick={advance}
            disabled={!ready}
            loading={busy}
          >
            {isLast ? "See the result" : "Next question"}
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="lg"
            className="max-md:order-first max-md:px-4"
            onClick={back}
            disabled={index === 0 || busy}
            icon={<ArrowLeft className="h-5 w-5" aria-hidden="true" />}
          >
            Back
          </Button>
          <span
            className="text-base text-slate-400 max-md:order-last max-md:w-full"
            aria-live="polite"
          >
            {answer === null
              ? "Pick an answer to go on."
              : confidence === null
                ? "Say how sure you are to go on."
                : ""}
          </span>
          <p className="ml-auto hidden items-center gap-4 text-xs text-faint lg:flex">
            {probe.card.format === "exam_mcq" ? (
              <span>
                <Kbd>A</Kbd> to <Kbd>{"ABCDEFGHI"[probe.card.options.length - 1]}</Kbd> answer
              </span>
            ) : null}
            <span>
              <Kbd>1</Kbd> to <Kbd>3</Kbd> how sure
            </span>
            <span>
              <Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd> next
            </span>
          </p>
        </div>
      </div>
      <ol
        className="mx-auto flex w-full max-w-[1240px] gap-[3px]"
        aria-label={`${Object.keys(answers).length} of ${total} answered`}
      >
        {session.probes.map((item, i) => (
          <li
            key={item.id}
            className={cx(
              "h-3 flex-1 rounded-[3px] md:h-[26px] md:rounded",
              answers[item.id] ? "bg-sky-400" : "bg-slate-800",
              i === index && "outline-2 outline-offset-1 outline-white md:outline-3",
            )}
          />
        ))}
      </ol>
    </div>
  );
}

function SummaryScreen({
  summary,
  onRestart,
}: {
  summary: CalibrationSummary;
  onRestart: () => void;
}) {
  const { navigate, conceptTitle } = useApp();
  const stageCounts: Record<MasteryStage, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const stage of Object.values(summary.seededStages)) {
    stageCounts[stage] += 1;
  }
  const seededTotal = Object.values(stageCounts).reduce((a, b) => a + b, 0);
  const ratio = summary.totalProbes === 0 ? 0 : summary.correctCount / summary.totalProbes;
  const stages: MasteryStage[] = [1, 2, 3, 4];

  return (
    <div className="mx-auto w-full max-w-[1240px]">
      <PageHeader
        title={`You know ${pct(ratio)} of it already.`}
        subtitle={`${summary.correctCount} of ${summary.totalProbes} right. Your questions now start from here.`}
        actions={
          <>
            <Button variant="ghost" size="lg" onClick={onRestart}>
              Run it again
            </Button>
            <Button variant="primary" size="lg" onClick={() => navigate("study")}>
              Start studying
            </Button>
          </>
        }
      />
      <div className="grid gap-4">
        <Panel className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">The three parts of the exam</h2>
          {summary.domainScores.map((d) => (
            <div key={d.domainId} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-200">{DOMAIN_META[d.domainId].short}</span>
                <span className="text-slate-400 tabular-nums">
                  {d.correct} of {d.total}
                </span>
              </div>
              <ProgressBar
                value={d.ratio}
                barClassName={
                  d.ratio >= 0.7
                    ? "bg-emerald-400"
                    : d.ratio >= 0.5
                      ? "bg-amber-400"
                      : "bg-rose-400"
                }
              />
            </div>
          ))}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Panel>
          <h2 className="mb-3 text-lg font-semibold text-balance">
            You were certain, and wrong: {summary.overconfidentConceptIds.length}
          </h2>
          {summary.overconfidentConceptIds.length === 0 ? (
            <p className="text-base text-slate-400">None. When you were certain, you were right.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {summary.overconfidentConceptIds.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => navigate("study", { conceptId: id })}
                    className="flex min-h-12 w-full items-center justify-between gap-2 rounded-lg bg-wrong px-4 py-2 text-left text-base font-semibold hover:brightness-125"
                  >
                    {conceptTitle(id)}
                    <ArrowRight className="h-4 w-4 text-rose-300" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel>
          <h2 className="mb-3 text-lg font-semibold">Where {seededTotal} concepts start</h2>
          <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-slate-800">
            {stages.map((s) =>
              stageCounts[s] > 0 ? (
                <div
                  key={s}
                  className={STAGE_META[s].bar}
                  style={{ width: `${(stageCounts[s] / Math.max(1, seededTotal)) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <ul className="flex flex-col gap-1.5 text-base">
            {stages.map((s) => (
              <li key={s} className="flex items-center gap-2">
                <span className={`h-3.5 w-3.5 rounded-[3px] ${STAGE_META[s].bar}`} />
                <span className="text-slate-300">{STAGE_META[s].name}</span>
                <span className="ml-auto font-semibold text-slate-100 tabular-nums">
                  {stageCounts[s]}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
