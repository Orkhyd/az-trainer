import {
  CalendarClock,
  Crosshair,
  Flame,
  Gauge,
  Search,
  Swords,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type {
  ConceptProgressItem,
  DashboardData,
  DomainId,
  DomainProgress,
  MasteryStage,
} from "../../../shared/types.ts";
import {
  Badge,
  Button,
  ErrorBanner,
  PageHeader,
  Panel,
  Spinner,
  StageDots,
} from "../components/ui.tsx";
import { useApp } from "../lib/appContext.ts";
import {
  cx,
  DOMAIN_ACCENT,
  DOMAIN_META,
  formatDate,
  formatDateTime,
  PACING_META,
  pct,
  readinessPct,
  relativeDue,
  STAGE_META,
} from "../lib/format.ts";

const STAGES: MasteryStage[] = [1, 2, 3, 4];
const PASS_LINE = 70;

export function DashboardView() {
  const { dashboard, dashboardError, refreshDashboard } = useApp();
  if (!dashboard) {
    return dashboardError ? (
      <ErrorBanner message={dashboardError} onRetry={() => void refreshDashboard()} />
    ) : (
      <Spinner label="Loading dashboard…" />
    );
  }
  return <DashboardContent data={dashboard} />;
}

function DashboardContent({ data }: { data: DashboardData }) {
  const { navigate } = useApp();
  return (
    <div className="mx-auto w-full max-w-7xl">
      <PageHeader
        title="Dashboard"
        subtitle={`${data.pacing.conceptsMastered} of ${data.pacing.conceptsTotal} concepts exam-ready`}
        actions={
          <Button
            variant="primary"
            onClick={() => navigate("study")}
            icon={<Zap className="h-4 w-4" aria-hidden="true" />}
          >
            Study now
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <ReadinessCard score={data.readinessScore} />
        <PacingCard data={data} />
        <DueCard data={data} />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {data.domains.map((d) => (
          <DomainCard key={d.domainId} domain={d} />
        ))}
      </div>
      <Heatmap concepts={data.concepts} />
    </div>
  );
}

function KpiLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-medium text-slate-300">
      <span className="text-slate-400">{icon}</span>
      {children}
    </h2>
  );
}

function ReadinessCard({ score }: { score: number }) {
  const value = readinessPct(score);
  const r = 70;
  const circumference = Math.PI * r;
  const offset = circumference * (1 - value / 100);
  const angle = Math.PI * (1 - PASS_LINE / 100);
  const tx = 90 + Math.cos(angle) * r;
  const ty = 90 - Math.sin(angle) * r;
  const passing = value >= PASS_LINE;
  const arcTone = passing ? "text-emerald-400" : value >= 50 ? "text-sky-400" : "text-amber-400";
  return (
    <Panel className="flex flex-col gap-3">
      <KpiLabel icon={<Gauge className="h-4 w-4" aria-hidden="true" />}>Exam readiness</KpiLabel>
      <div className="flex items-center gap-4">
        <svg
          viewBox="0 0 180 104"
          className="h-24 w-40 shrink-0"
          role="img"
          aria-label={`Readiness ${value}%, pass line ${PASS_LINE}%`}
        >
          <path
            d="M 20 90 A 70 70 0 0 1 160 90"
            fill="none"
            className="text-slate-800"
            stroke="currentColor"
            strokeWidth="14"
            strokeLinecap="round"
          />
          <path
            d="M 20 90 A 70 70 0 0 1 160 90"
            fill="none"
            className={arcTone}
            stroke="currentColor"
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ transition: "stroke-dashoffset 600ms ease" }}
          />
          <line
            x1={90 + Math.cos(angle) * (r - 12)}
            y1={90 - Math.sin(angle) * (r - 12)}
            x2={tx + Math.cos(angle) * 12}
            y2={ty - Math.sin(angle) * 12}
            className="text-slate-200"
            stroke="currentColor"
            strokeWidth="2"
          />
          <text
            x="90"
            y="86"
            textAnchor="middle"
            className="fill-slate-50 tabular-nums"
            fontSize="30"
            fontWeight="600"
          >
            {value}%
          </text>
        </svg>
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <span className={cx("font-semibold", passing ? "text-emerald-300" : "text-amber-300")}>
            {passing ? "Above the pass line" : `${PASS_LINE - value} pts below the pass line`}
          </span>
          <span className="text-pretty text-slate-400">
            Weighted by official domain weights. Target {PASS_LINE}% or more.
          </span>
        </div>
      </div>
    </Panel>
  );
}

function PacingCard({ data }: { data: DashboardData }) {
  const p = data.pacing;
  const meta = PACING_META[p.state];
  return (
    <Panel className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <KpiLabel icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}>
          6-month pacing
        </KpiLabel>
        <Badge className={meta.tone}>{meta.label}</Badge>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-4xl font-semibold text-slate-50 tabular-nums">
          {p.daysRemaining ?? "—"}
        </span>
        <span className="text-sm text-slate-400">
          days left{p.examDate ? ` · exam ${formatDate(p.examDate)}` : ""}
        </span>
      </div>
      <dl className="mt-auto grid grid-cols-3 divide-x divide-slate-800 border-t border-slate-800 pt-3 text-sm tabular-nums">
        <div className="pr-3">
          <dt className="text-xs text-slate-400">Required</dt>
          <dd className="font-semibold text-slate-100">
            {p.requiredPerDay === null ? "—" : `${p.requiredPerDay.toFixed(2)}/d`}
          </dd>
        </div>
        <div className="px-3">
          <dt className="text-xs text-slate-400">Actual</dt>
          <dd
            className={cx(
              "font-semibold",
              p.requiredPerDay !== null && p.actualPerDay < p.requiredPerDay
                ? "text-amber-300"
                : "text-emerald-300",
            )}
          >
            {p.actualPerDay.toFixed(2)}/d
          </dd>
        </div>
        <div className="pl-3">
          <dt className="text-xs text-slate-400">Streak</dt>
          <dd className="flex items-center gap-1 font-semibold text-orange-300">
            <Flame className="h-4 w-4" aria-hidden="true" />
            {p.streakDays}d
          </dd>
        </div>
      </dl>
    </Panel>
  );
}

function DueCard({ data }: { data: DashboardData }) {
  const { navigate } = useApp();
  return (
    <Panel className="flex flex-col gap-3">
      <KpiLabel icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}>
        Due now & today
      </KpiLabel>
      <div className="flex items-end gap-6 tabular-nums">
        <div>
          <span
            className={cx(
              "text-4xl font-semibold",
              data.dueNow > 0 ? "text-amber-300" : "text-emerald-300",
            )}
          >
            {data.dueNow}
          </span>
          <span className="ml-2 text-sm text-slate-400">due now</span>
        </div>
        <div>
          <span className="text-2xl font-semibold text-slate-100">{data.reviewsToday}</span>
          <span className="ml-2 text-sm text-slate-400">reviews today</span>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => navigate("study")}>
          Clear the queue
        </Button>
        <Button
          size="sm"
          onClick={() => navigate("study", { mode: "confusion" })}
          icon={<Swords className="h-4 w-4" aria-hidden="true" />}
        >
          Crush confusions
        </Button>
      </div>
    </Panel>
  );
}

function DomainCard({ domain }: { domain: DomainProgress }) {
  const meta = DOMAIN_META[domain.domainId];
  return (
    <Panel className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-100">{meta.short}</h2>
          <p className="text-xs text-pretty text-slate-400">{domain.title}</p>
        </div>
        <Badge className={DOMAIN_ACCENT[domain.domainId]}>
          {domain.weightMin}–{domain.weightMax}%
        </Badge>
      </div>
      <div className="flex items-baseline justify-between">
        <span className="text-2xl font-semibold text-slate-50 tabular-nums">
          {pct(domain.masteryRatio)}
        </span>
        <span className="text-xs text-slate-400 tabular-nums">
          {domain.conceptCount} concepts · {domain.dueCount} due
        </span>
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-800">
        {STAGES.map((s) =>
          domain.stageCounts[s] > 0 ? (
            <div
              key={s}
              className={STAGE_META[s].bar}
              style={{
                width: `${(domain.stageCounts[s] / Math.max(1, domain.conceptCount)) * 100}%`,
              }}
              title={`Stage ${s}: ${domain.stageCounts[s]}`}
            />
          ) : null,
        )}
      </div>
      <dl className="grid grid-cols-4 text-xs tabular-nums">
        {STAGES.map((s) => (
          <div key={s} className="flex items-baseline gap-1.5" title={STAGE_META[s].name}>
            <dt className="flex items-center gap-1.5 text-slate-400">
              <span className={cx("h-2 w-2 rounded-full", STAGE_META[s].bar)} aria-hidden="true" />S
              {s}
            </dt>
            <dd className={cx("font-semibold", STAGE_META[s].text)}>{domain.stageCounts[s]}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function Heatmap({ concepts }: { concepts: ConceptProgressItem[] }) {
  const { navigate, conceptTitle } = useApp();
  const [domainFilter, setDomainFilter] = useState<DomainId | "all">("all");
  const [stageFilter, setStageFilter] = useState<Set<MasteryStage>>(() => new Set());
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return concepts.filter(
      (c) =>
        (domainFilter === "all" || c.domainId === domainFilter) &&
        (stageFilter.size === 0 || stageFilter.has(c.stage)) &&
        (!q || c.title.toLowerCase().includes(q) || c.conceptId.toLowerCase().includes(q)),
    );
  }, [concepts, domainFilter, stageFilter, query]);

  const grouped = useMemo(() => {
    const map = new Map<DomainId, ConceptProgressItem[]>();
    for (const c of filtered) {
      const list = map.get(c.domainId) ?? [];
      list.push(c);
      map.set(c.domainId, list);
    }
    return [...map.entries()];
  }, [filtered]);

  const selected = selectedId ? concepts.find((c) => c.conceptId === selectedId) : undefined;
  const now = Date.now();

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

  const toggleStage = (s: MasteryStage) => {
    setStageFilter((prev) => {
      const next = new Set(prev);
      if (next.has(s)) {
        next.delete(s);
      } else {
        next.add(s);
      }
      return next;
    });
  };

  const domainOptions: Array<DomainId | "all"> = [
    "all",
    "cloud-concepts",
    "architecture-services",
    "management-governance",
  ];

  return (
    <Panel className="mt-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-base font-semibold text-slate-100">
          Concept heatmap{" "}
          <span className="text-sm font-normal text-slate-400 tabular-nums">
            {filtered.length}/{concepts.length}
          </span>
        </h2>
        <label className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3 h-4 w-4 text-faint"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search concepts…"
            aria-label="Search concepts"
            className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950/60 pr-3 pl-9 text-sm text-slate-100 placeholder:text-faint focus:border-sky-500 focus:outline-none sm:w-56 max-md:h-11"
          />
        </label>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {domainOptions.map((d) => (
          <FilterChip key={d} active={domainFilter === d} onClick={() => setDomainFilter(d)}>
            {d === "all" ? "All domains" : DOMAIN_META[d].short}
          </FilterChip>
        ))}
        <span className="mx-1 hidden w-px bg-slate-800 sm:block" aria-hidden="true" />
        {STAGES.map((s) => (
          <FilterChip key={s} active={stageFilter.has(s)} onClick={() => toggleStage(s)}>
            <span className={cx("h-2.5 w-2.5 rounded-sm", STAGE_META[s].bar)} aria-hidden="true" />S
            {s} {STAGE_META[s].name}
          </FilterChip>
        ))}
      </div>

      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {grouped.length === 0 ? (
            <p className="py-8 text-center text-sm text-faint">No concept matches.</p>
          ) : null}
          {grouped.map(([domainId, items]) => (
            <div key={domainId}>
              <h3 className="mb-2 text-sm font-medium text-slate-300">
                {DOMAIN_META[domainId].short}{" "}
                <span className="font-normal text-slate-400 tabular-nums">{items.length}</span>
              </h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5">
                {items.map((c) => {
                  const due = c.dueAt !== null && new Date(c.dueAt).getTime() <= now;
                  const confused = c.confusedWithConceptIds.length > 0;
                  return (
                    <button
                      key={c.conceptId}
                      type="button"
                      onClick={() => setSelectedId(c.conceptId)}
                      title={`${c.title} · S${c.stage}${due ? " · due" : ""}`}
                      aria-label={`${c.title}, stage ${c.stage}${due ? ", due" : ""}`}
                      aria-pressed={selectedId === c.conceptId}
                      className={cx(
                        "relative aspect-square min-h-11 rounded-md border transition-colors md:min-h-0",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300",
                        STAGE_META[c.stage].cell,
                        selectedId === c.conceptId && "ring-2 ring-sky-300",
                        c.reviewCount === 0 && "opacity-60",
                      )}
                    >
                      {due ? (
                        <span className="absolute top-1 left-1 h-1.5 w-1.5 rounded-full bg-amber-300" />
                      ) : null}
                      {confused ? (
                        <span className="absolute right-1 bottom-1 h-1.5 w-1.5 rounded-full bg-rose-400" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
              due
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
              active confusion
            </span>
            <span>faded = never reviewed</span>
          </div>
        </div>

        {selected ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close details"
            onClick={() => setSelectedId(null)}
            className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          />
        ) : null}
        {selected ? (
          <aside
            aria-label={`${selected.title} details`}
            className="fixed inset-x-0 bottom-0 z-50 max-h-[75dvh] overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl shadow-black/60 lg:static lg:z-auto lg:max-h-none lg:w-80 lg:shrink-0 lg:self-start lg:rounded-none lg:border-0 lg:border-l lg:border-slate-800 lg:bg-transparent lg:py-0 lg:pr-0 lg:pl-5 lg:shadow-none max-lg:pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-start gap-2">
              <div className="flex-1">
                <Badge className={DOMAIN_ACCENT[selected.domainId]}>
                  {DOMAIN_META[selected.domainId].short}
                </Badge>
                <h3 className="mt-2 text-base font-semibold text-slate-50">{selected.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 md:h-9 md:w-9"
                aria-label="Close details"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mb-4 flex items-center gap-2">
              <StageDots stage={selected.stage} />
              <span className={cx("text-sm", STAGE_META[selected.stage].text)}>
                {STAGE_META[selected.stage].name}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-800 pt-4 text-sm">
              <Detail label="Due">{relativeDue(selected.dueAt, now)}</Detail>
              <Detail label="Last review">{formatDateTime(selected.lastReviewedAt)}</Detail>
              <Detail label="Reviews">{selected.reviewCount}</Detail>
              <Detail label="Lapses">
                <span className={selected.lapseCount > 0 ? "text-amber-300" : undefined}>
                  {selected.lapseCount}
                </span>
              </Detail>
              <Detail label="Recall odds">
                {selected.retrievability === null ? "—" : pct(selected.retrievability)}
              </Detail>
              <Detail label="Due date">{formatDate(selected.dueAt)}</Detail>
            </dl>
            {selected.confusedWithConceptIds.length > 0 ? (
              <div className="mt-4">
                <h4 className="mb-2 text-sm font-medium text-rose-300">Confused with</h4>
                <ul className="flex flex-wrap gap-1.5">
                  {selected.confusedWithConceptIds.map((id) => (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(id)}
                        className="min-h-9 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 text-xs text-rose-200 hover:bg-rose-500/20 max-md:min-h-11"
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
              className="mt-5 w-full"
              onClick={() => navigate("study", { conceptId: selected.conceptId })}
              icon={<Crosshair className="h-4 w-4" aria-hidden="true" />}
            >
              Drill Now
            </Button>
          </aside>
        ) : (
          <p className="hidden w-80 shrink-0 self-stretch border-l border-slate-800 pl-5 text-sm text-pretty text-slate-400 lg:block">
            Select a concept tile to see its stage, schedule, lapses and confusions.
          </p>
        )}
      </div>
    </Panel>
  );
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
        "flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors max-md:min-h-11",
        active
          ? "border-sky-400 bg-sky-500/15 text-sky-100"
          : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200",
      )}
    >
      {children}
    </button>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="font-medium text-slate-100 tabular-nums">{children}</dd>
    </div>
  );
}
