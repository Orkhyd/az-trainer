import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Compass,
  Gauge,
  PlayCircle,
  Send,
} from "lucide-react";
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
  type Draft,
  draftFromExamAnswer,
  emptyDraft,
  optionByDigit,
  toggleOption,
} from "../components/CardBody.tsx";
import {
  Badge,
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
import { DOMAIN_ACCENT, DOMAIN_META, pct, STAGE_META } from "../lib/format.ts";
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
    const digit = digitFromCode(event.code);
    if (digit === null) {
      return undefined;
    }
    const isMcq = probe.card.format === "exam_mcq";
    const conf = CONF_BY_DIGIT[digit];
    if (conf && (event.shiftKey || !isMcq)) {
      setConfidence(conf);
      return true;
    }
    if (isMcq && !event.shiftKey && probe.card.format === "exam_mcq") {
      const card = probe.card;
      const optionId = optionByDigit(card, digit);
      if (optionId) {
        setDraft((d) => toggleOption(card, d, optionId));
        return true;
      }
    }
    return undefined;
  }, probe !== null);

  if (summary) {
    return <SummaryScreen summary={summary} onRestart={start} />;
  }

  if (!session || !probe) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <PageHeader
          title="Calibration"
          subtitle="A diagnostic sweep across the three AZ-900 domains"
        />
        {error ? (
          <div className="mb-4">
            <ErrorBanner message={error} />
          </div>
        ) : null}
        <Panel className="flex flex-col gap-5 p-6">
          <div className="flex items-start gap-4">
            <Compass className="mt-0.5 h-6 w-6 shrink-0 text-sky-300" aria-hidden="true" />
            <div className="flex-1">
              <h2 className="text-lg font-semibold text-slate-50">
                Find out what you already know
              </h2>
              <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-pretty text-slate-400">
                Answer exam-style questions and rate your confidence for each. Results seed the
                starting stage of every probed concept, so you skip what you know and confront
                overconfident blind spots first.
              </p>
            </div>
          </div>
          <dl className="grid grid-cols-3 divide-x divide-slate-800 border-y border-slate-800 py-3 text-sm">
            {(
              [
                ["18", "questions"],
                ["~10", "minutes"],
                ["3", "domains covered"],
              ] as const
            ).map(([value, label]) => (
              <div key={label} className="flex flex-col-reverse px-4 first:pl-0">
                <dt className="text-slate-400">{label}</dt>
                <dd className="text-2xl font-semibold text-slate-50 tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {dashboard?.calibrated ? (
            <p className="flex items-center gap-2 text-sm text-amber-300">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              You already calibrated. Running it again re-seeds the probed concepts.
            </p>
          ) : null}
          <div>
            <Button
              variant="primary"
              size="lg"
              onClick={start}
              loading={busy}
              icon={<PlayCircle className="h-5 w-5" aria-hidden="true" />}
            >
              Start calibration
            </Button>
          </div>
        </Panel>
        <div className="mt-4 text-sm">
          <button
            type="button"
            className="min-h-11 rounded text-slate-400 underline-offset-4 hover:text-slate-200 hover:underline"
            onClick={() => navigate("study")}
          >
            Skip for now and go to Study
          </button>
        </div>
      </div>
    );
  }

  const answeredCount = Object.keys(answers).length;

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="Calibration"
        subtitle={`Question ${index + 1} of ${total} · ${answeredCount} answered`}
      />
      <ProgressBar value={index + (ready ? 1 : 0)} max={total} className="mb-4" />
      {error ? (
        <div className="mb-4">
          <ErrorBanner message={error} />
        </div>
      ) : null}
      <Panel className="flex flex-col gap-5 p-4 md:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={DOMAIN_ACCENT[probe.domainId]}>
            {DOMAIN_META[probe.domainId].short}
          </Badge>
          <Badge>{probe.card.format === "exam_mcq" ? "Exam question" : "Yes / No triplet"}</Badge>
        </div>
        <CardBody
          key={probe.id}
          card={probe.card}
          draft={draft}
          onDraft={setDraft}
          disabled={busy}
        />
        <div className="flex flex-col gap-4 border-t border-slate-800 pt-4">
          <ConfidencePicker
            value={confidence}
            onChange={setConfidence}
            shiftKeys={probe.card.format === "exam_mcq"}
          />
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              onClick={back}
              disabled={index === 0 || busy}
              icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
            >
              Back
            </Button>
            <Button
              variant="primary"
              size="lg"
              onClick={advance}
              disabled={!ready}
              loading={busy}
              icon={
                isLast ? (
                  <Send className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                )
              }
            >
              {isLast ? "Finish calibration" : "Next"}
            </Button>
          </div>
        </div>
      </Panel>
      <p className="mt-4 hidden items-center gap-3 text-xs text-slate-400 md:flex">
        <span>
          <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> next
        </span>
        <span>
          {probe.card.format === "exam_mcq" ? (
            <>
              <Kbd>1</Kbd>–<Kbd>4</Kbd> option · <Kbd>⇧1</Kbd>–<Kbd>⇧3</Kbd> confidence
            </>
          ) : (
            <>
              <Kbd>1</Kbd>–<Kbd>3</Kbd> confidence
            </>
          )}
        </span>
      </p>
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
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="Calibration complete"
        subtitle="Your starting map is set. The study queue now adapts to these results."
        actions={
          <Button variant="ghost" onClick={onRestart}>
            Run again
          </Button>
        }
      />
      <div className="grid gap-4 md:grid-cols-3">
        <Panel className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-sm font-medium text-slate-300">
            <Gauge className="h-4 w-4 text-slate-400" aria-hidden="true" />
            Overall
          </h2>
          <span className="text-4xl font-semibold text-slate-50 tabular-nums">{pct(ratio)}</span>
          <span className="text-sm text-slate-400 tabular-nums">
            {summary.correctCount} / {summary.totalProbes} correct
          </span>
        </Panel>
        <Panel className="flex flex-col gap-3 md:col-span-2">
          <h2 className="text-sm font-medium text-slate-300">By domain</h2>
          {summary.domainScores.map((d) => (
            <div key={d.domainId} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-200">{DOMAIN_META[d.domainId].short}</span>
                <span className="text-slate-400 tabular-nums">
                  {d.correct}/{d.total} · {pct(d.ratio)}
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
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-rose-200">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            Overconfident misses ({summary.overconfidentConceptIds.length})
          </h2>
          {summary.overconfidentConceptIds.length === 0 ? (
            <p className="text-sm text-slate-400">
              None. Your confidence matched your accuracy, which is a great sign.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {summary.overconfidentConceptIds.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => navigate("study", { conceptId: id })}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-left text-sm text-slate-200 hover:bg-rose-500/10"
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
          <h2 className="mb-3 text-sm font-semibold text-slate-200">
            Seeded stages ({seededTotal} concepts)
          </h2>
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
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {stages.map((s) => (
              <li key={s} className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${STAGE_META[s].bar}`} />
                <span className="text-slate-300">
                  S{s} {STAGE_META[s].name}
                </span>
                <span className="ml-auto font-semibold text-slate-100 tabular-nums">
                  {stageCounts[s]}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="mt-6 flex justify-end">
        <Button
          variant="primary"
          size="lg"
          onClick={() => navigate("study")}
          icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
        >
          Start studying
        </Button>
      </div>
    </div>
  );
}
