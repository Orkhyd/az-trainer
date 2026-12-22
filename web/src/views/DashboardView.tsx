import { Search, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type {
  ConceptProgressItem,
  DashboardData,
  DomainId,
  MasteryStage,
} from "../../../shared/types.ts";
import { DOMAIN_IDS } from "../../../shared/types.ts";
import { Button, ErrorBanner, PageHeader, Spinner, StageDots } from "../components/ui.tsx";
import { useApp } from "../lib/appContext.ts";
import {
  cx,
  DOMAIN_META,
  formatDate,
  formatDateTime,
  isDue,
  isSolid,
  pct,
  readinessPct,
  relativeDue,
  STAGE_META,
} from "../lib/format.ts";

const STAGES: MasteryStage[] = [1, 2, 3, 4];
const PASS_LINE = 70;

type Filter = MasteryStage | "due" | "confused";

export function DashboardView() {
  const { dashboard, dashboardError, refreshDashboard } = useApp();
  if (!dashboard) {
    return dashboardError ? (
      <ErrorBanner message={dashboardError} onRetry={() => void refreshDashboard()} />
    ) : (
      <Spinner label="Loading your progress" />
    );
  }
  return <Progress data={dashboard} />;
}

function Progress({ data }: { data: DashboardData }) {
  const { navigate } = useApp();
  const ready = readinessPct(data.readinessScore);
  const solid = data.concepts.filter(isSolid).length;
  return (
    <div className="mx-auto w-full max-w-[1240px]">
      <PageHeader
        title={
          ready >= PASS_LINE
            ? `${ready}% ready. You're above the pass line.`
            : `${ready}% ready. ${PASS_LINE - ready} points to the pass line.`
        }
        subtitle={`${solid} of ${data.concepts.length} concepts are solid.`}
        actions={
          <>
            <Button size="lg" onClick={() => navigate("calibration")}>
              {data.calibrated ? "Calibrate again" : "Calibrate"}
            </Button>
            <Button variant="primary" size="lg" onClick={() => navigate("study")}>
              Study now
            </Button>
          </>
        }
      />
      <ReadyBar value={ready} />
      <Pace data={data} />
      <Concepts concepts={data.concepts} />
    </div>
  );
}

function ReadyBar({ value }: { value: number }) {
  return (
    <div
      className="relative mt-2 mb-9"
      role="img"
      aria-label={`${value}% ready, the pass line is at ${PASS_LINE}%`}
    >
      <div className="h-6 overflow-hidden rounded-md bg-slate-800">
        <div
          className={cx("h-full", value >= PASS_LINE ? "bg-emerald-400" : "bg-sky-400")}
          style={{ width: `${value}%` }}
        />
      </div>
      <div
        className="absolute -top-1.5 h-9 border-l-[3px] border-white"
        style={{ left: `${PASS_LINE}%` }}
      >
        <span className="absolute top-9 -translate-x-1/2 text-xs whitespace-nowrap text-slate-300">
          Pass, {PASS_LINE}%
        </span>
      </div>
    </div>
  );
}

function paceLine(data: DashboardData): string {
  const { requiredPerDay, actualPerDay, state } = data.pacing;
  if (requiredPerDay === null) {
    return "Set an exam date in Settings to get a pace.";
  }
  const need = `The exam needs ${requiredPerDay.toFixed(1)}.`;
  if (state === "behind") {
    return `${need} You're behind.`;
  }
  return actualPerDay > requiredPerDay ? `${need} You're ahead.` : `${need} You're on track.`;
}

function Pace({ data }: { data: DashboardData }) {
  const p = data.pacing;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-6 md:grid-cols-4">
      <Figure value={p.daysRemaining === null ? "None" : String(p.daysRemaining)} label="days left">
        {p.examDate ? `Exam on ${formatDate(p.examDate)}` : "No exam date yet"}
      </Figure>
      <Figure value={p.actualPerDay.toFixed(1)} label="new solid concepts a day">
        {paceLine(data)}
      </Figure>
      <Figure value={String(data.dueNow)} label="due now">
        {data.reviewsToday === 0 ? "None answered today" : `${data.reviewsToday} answered today`}
      </Figure>
      <Figure
        value={String(p.streakDays)}
        label={p.streakDays === 1 ? "day in a row" : "days in a row"}
      >
        {p.streakDays === 0 ? "Answer one to start again" : "Keep it going"}
      </Figure>
    </dl>
  );
}

function Figure({ value, label, children }: { value: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="order-2 text-base font-semibold">{label}</dt>
      <dd className="order-1 text-[clamp(34px,3.4vw,48px)] leading-none font-bold tracking-[-0.03em] tabular-nums">
        {value}
      </dd>
      <dd className="order-3 mt-0.5 text-base text-pretty text-slate-400">{children}</dd>
    </div>
  );
}

function matches(concept: ConceptProgressItem, filter: Filter, now: number): boolean {
  if (filter === "due") {
    return isDue(concept, now);
  }
  return filter === "confused"
    ? concept.confusedWithConceptIds.length > 0
    : concept.stage === filter;
}

function Concepts({ concepts }: { concepts: ConceptProgressItem[] }) {
  const [filters, setFilters] = useState<Set<Filter>>(() => new Set());
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const now = Date.now();
  const q = query.trim().toLowerCase();
  const selected = selectedId ? concepts.find((c) => c.conceptId === selectedId) : undefined;

  const shown = useMemo(() => {
    const at = Date.now();
    return new Set(
      concepts
        .filter(
          (c) =>
            (filters.size === 0 || [...filters].some((f) => matches(c, f, at))) &&
            (!q || c.title.toLowerCase().includes(q)),
        )
        .map((c) => c.conceptId),
    );
  }, [concepts, filters, q]);

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  const toggle = (filter: Filter) => {
    setFilters((prev) => {
      const next = new Set(prev);
      if (!next.delete(filter)) {
        next.add(filter);
      }
      return next;
    });
  };

  return (
    <section className="mt-12" aria-labelledby="concepts-title">
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <h2 id="concepts-title" className="text-[26px] font-bold tracking-[-0.02em]">
          All {concepts.length} concepts
        </h2>
        <label className="relative flex items-center max-sm:w-full sm:ml-auto">
          <Search
            className="pointer-events-none absolute left-3.5 h-[18px] w-[18px] text-faint"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a concept"
            aria-label="Find a concept"
            className="h-12 w-full rounded-[10px] border-2 border-transparent bg-slate-900 pr-3 pl-10 text-base placeholder:text-faint focus:border-sky-400 focus:outline-none sm:w-64"
          />
        </label>
        <fieldset className="flex w-full flex-wrap gap-2">
          <legend className="sr-only">Show only</legend>
          <FilterChip active={filters.has("due")} onClick={() => toggle("due")}>
            <Swatch className="bg-amber-300" />
            Due now
          </FilterChip>
          {STAGES.map((s) => (
            <FilterChip key={s} active={filters.has(s)} onClick={() => toggle(s)}>
              <Swatch className={STAGE_META[s].map} />
              {STAGE_META[s].name}
            </FilterChip>
          ))}
          <FilterChip active={filters.has("confused")} onClick={() => toggle("confused")}>
            <span className="h-2.5 w-2.5 rounded-full bg-rose-400" aria-hidden="true" />
            Mixed up
          </FilterChip>
        </fieldset>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-7">
          {shown.size === 0 ? (
            <p className="text-base text-slate-400">No concept matches.</p>
          ) : null}
          {DOMAIN_IDS.map((domainId) => (
            <DomainGrid
              key={domainId}
              domainId={domainId}
              items={concepts.filter((c) => c.domainId === domainId)}
              shown={shown}
              selectedId={selectedId}
              onSelect={setSelectedId}
              now={now}
            />
          ))}
        </div>
        {selected ? (
          <ConceptSheet
            concept={selected}
            now={now}
            onSelect={setSelectedId}
            onClose={() => setSelectedId(null)}
          />
        ) : (
          <p className="hidden rounded-[14px] bg-slate-900 p-6 text-base text-pretty text-slate-400 lg:block">
            Pick a square to see the concept, when it comes back, and what you take it for.
          </p>
        )}
      </div>
    </section>
  );
}

function DomainGrid({
  domainId,
  items,
  shown,
  selectedId,
  onSelect,
  now,
}: {
  domainId: DomainId;
  items: ConceptProgressItem[];
  shown: Set<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  now: number;
}) {
  const visible = items.filter((c) => shown.has(c.conceptId));
  if (visible.length === 0) {
    return null;
  }
  return (
    <div>
      <h3 className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4 text-[18px] font-semibold">
        {DOMAIN_META[domainId].short}
        <span className="text-base font-normal text-slate-400 tabular-nums">
          {items.filter(isSolid).length} of {items.length} solid, {DOMAIN_META[domainId].weight} of
          the exam
        </span>
      </h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-1.5">
        {visible.map((c) => {
          const due = isDue(c, now);
          const confused = c.confusedWithConceptIds.length > 0;
          return (
            <button
              key={c.conceptId}
              type="button"
              onClick={() => onSelect(c.conceptId)}
              title={c.title}
              aria-label={[
                c.title,
                c.reviewCount === 0 ? "not started" : STAGE_META[c.stage].name.toLowerCase(),
                due ? "due now" : null,
                confused ? "mixed up" : null,
              ]
                .filter(Boolean)
                .join(", ")}
              aria-pressed={selectedId === c.conceptId}
              className={cx(
                "relative h-11 rounded-md transition-[filter] hover:brightness-125",
                due
                  ? "bg-amber-300"
                  : c.reviewCount === 0
                    ? "bg-slate-800"
                    : STAGE_META[c.stage].map,
                selectedId === c.conceptId && "outline-3 outline-offset-2 outline-white",
              )}
            >
              {confused ? (
                <span className="absolute right-1 bottom-1 h-3 w-3 rounded-full border-2 border-slate-950 bg-rose-400" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ConceptSheet({
  concept,
  now,
  onSelect,
  onClose,
}: {
  concept: ConceptProgressItem;
  now: number;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { navigate, conceptTitle } = useApp();
  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close details"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/60 lg:hidden"
      />
      <aside
        aria-label={`${concept.title} details`}
        className="flex flex-col gap-4 bg-slate-900 p-5 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:max-h-[80dvh] max-lg:overflow-y-auto max-lg:rounded-t-[18px] max-lg:pb-[calc(1.25rem+env(safe-area-inset-bottom))] lg:sticky lg:top-4 lg:rounded-[14px] lg:p-6"
      >
        <div className="flex items-start gap-3">
          <h3 className="flex-1 text-[23px] leading-tight font-bold tracking-[-0.02em] text-balance">
            {concept.title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="-mt-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close details"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center gap-3 text-base font-semibold">
          <StageDots stage={concept.stage} />
          {concept.reviewCount === 0 ? "Not started" : STAGE_META[concept.stage].name}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-base tabular-nums">
          <Detail label="Comes back">{relativeDue(concept.dueAt, now)}</Detail>
          <Detail label="Last seen">
            {concept.lastReviewedAt ? formatDateTime(concept.lastReviewedAt) : "Never"}
          </Detail>
          <Detail label="Answered">
            {concept.reviewCount} times, {concept.lapseCount} missed
          </Detail>
          {concept.retrievability === null ? null : (
            <Detail label="Chance you know it">{pct(concept.retrievability)}</Detail>
          )}
        </dl>
        {concept.confusedWithConceptIds.length > 0 ? (
          <div>
            <h4 className="mb-2 text-base font-semibold text-rose-300">You take it for</h4>
            <ul className="flex flex-wrap gap-1.5">
              {concept.confusedWithConceptIds.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onSelect(id)}
                    className="min-h-11 rounded-lg bg-slate-800 px-3.5 text-left text-base font-semibold hover:bg-slate-700"
                  >
                    {conceptTitle(id)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          onClick={() => navigate("study", { conceptId: concept.conceptId })}
        >
          Practise this one
        </Button>
      </aside>
    </>
  );
}

function Swatch({ className }: { className: string }) {
  return <span className={cx("h-3.5 w-3.5 rounded-[3px]", className)} aria-hidden="true" />;
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "flex min-h-11 items-center gap-2 rounded-lg px-3.5 text-base font-semibold transition-colors",
        active
          ? "bg-slate-100 text-on-sky"
          : "bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-slate-100",
      )}
    >
      {children}
    </button>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate-400">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </>
  );
}
