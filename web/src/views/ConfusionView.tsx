import { ArrowLeftRight, Grid3x3, List, Search } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { ConfusionMatrixResponse } from "../../../shared/types.ts";
import { Button, EmptyState, ErrorBanner, PageHeader, Spinner } from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { useApp } from "../lib/appContext.ts";
import { cx, formatDate, humanizeId } from "../lib/format.ts";
import { useAsync } from "../lib/hooks.ts";

type StatusFilter = "active" | "resolved" | "all";

const STATUS_LABEL: Record<StatusFilter, string> = {
  active: "Still mixed up",
  resolved: "Sorted out",
  all: "All",
};

interface Pair {
  key: string;
  a: string;
  b: string;
  count: number;
  lastSeenAt: string;
  resolved: boolean;
}

function buildPairs(data: ConfusionMatrixResponse): Pair[] {
  const map = new Map<string, Pair>();
  for (const e of data.edges) {
    const [a, b] = [e.conceptId, e.confusedWithConceptId].sort() as [string, string];
    const key = `${a}|${b}`;
    const prev = map.get(key);
    if (prev) {
      prev.count += e.count;
      if (e.lastSeenAt > prev.lastSeenAt) {
        prev.lastSeenAt = e.lastSeenAt;
      }
      prev.resolved = prev.resolved && e.resolved;
    } else {
      map.set(key, { key, a, b, count: e.count, lastSeenAt: e.lastSeenAt, resolved: e.resolved });
    }
  }
  return [...map.values()].sort(
    (x, y) =>
      Number(x.resolved) - Number(y.resolved) ||
      y.count - x.count ||
      y.lastSeenAt.localeCompare(x.lastSeenAt),
  );
}

export function ConfusionView() {
  const { navigate } = useApp();
  const state = useAsync(() => api.confusions(), []);
  const [status, setStatus] = useState<StatusFilter>("active");
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState<"list" | "matrix">("list");

  const lookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of state.data?.concepts ?? []) {
      map.set(c.id, c.title);
    }
    return map;
  }, [state.data]);

  const pairs = useMemo(() => (state.data ? buildPairs(state.data) : []), [state.data]);
  const title = useCallback((id: string) => lookup.get(id) ?? humanizeId(id), [lookup]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pairs.filter(
      (p) =>
        (status === "all" || (status === "active" ? !p.resolved : p.resolved)) &&
        (!q || `${title(p.a)} ${title(p.b)}`.toLowerCase().includes(q)),
    );
  }, [pairs, status, query, title]);

  const activeCount = pairs.filter((p) => !p.resolved).length;

  return (
    <div className="mx-auto w-full max-w-[1240px]">
      {pairs.length > 0 ? (
        <PageHeader
          title={
            activeCount === 0
              ? "No mix-ups left."
              : `You mix up ${activeCount} pair${activeCount === 1 ? "" : "s"}.`
          }
          subtitle={`${pairs.length - activeCount} sorted out so far.`}
          actions={
            <Button
              variant="primary"
              size="lg"
              disabled={activeCount === 0}
              onClick={() => navigate("study", { mode: "confusion" })}
            >
              Practise them
            </Button>
          }
        />
      ) : null}
      {state.loading && !state.data ? <Spinner /> : null}
      {state.error ? <ErrorBanner message={state.error} onRetry={state.reload} /> : null}
      {state.data && pairs.length === 0 ? (
        <EmptyState
          title="No mix-ups yet."
          action={
            <Button variant="primary" size="lg" onClick={() => navigate("study")}>
              Study now
            </Button>
          }
        >
          When you take one concept for another, the pair shows up here so you can practise telling
          them apart.
        </EmptyState>
      ) : null}
      {state.data && pairs.length > 0 ? (
        <section aria-label="Pairs you mix up">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {(["active", "resolved", "all"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={status === s}
                onClick={() => setStatus(s)}
                className={cx(
                  "min-h-11 rounded-lg px-3.5 text-base font-semibold transition-colors",
                  status === s
                    ? "bg-slate-100 text-on-sky"
                    : "bg-slate-900 text-slate-300 hover:bg-slate-800",
                )}
              >
                {STATUS_LABEL[s]}
              </button>
            ))}
            <label className="relative flex items-center max-sm:w-full sm:ml-auto sm:w-64">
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
                className="h-12 w-full rounded-[10px] border-2 border-transparent bg-slate-900 pr-3 pl-10 text-base placeholder:text-faint focus:border-sky-400 focus:outline-none"
              />
            </label>
            <div className="hidden rounded-[10px] bg-slate-900 p-1 md:flex">
              <button
                type="button"
                aria-label="List view"
                aria-pressed={layout === "list"}
                onClick={() => setLayout("list")}
                className={cx(
                  "grid h-11 w-11 place-items-center rounded-[7px] transition-colors",
                  layout === "list"
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200",
                )}
              >
                <List className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Matrix view"
                aria-pressed={layout === "matrix"}
                onClick={() => setLayout("matrix")}
                className={cx(
                  "grid h-11 w-11 place-items-center rounded-[7px] transition-colors",
                  layout === "matrix"
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200",
                )}
              >
                <Grid3x3 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {visible.length === 0 ? (
            <p className="py-6 text-base text-slate-400">No pair matches.</p>
          ) : layout === "matrix" ? (
            <Matrix pairs={visible} title={title} />
          ) : (
            <ul className="flex flex-col gap-2.5">
              {visible.map((p) => (
                <li
                  key={p.key}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-[14px] bg-slate-900 p-4 md:grid-cols-[minmax(0,1fr)_auto_auto] md:gap-x-6 md:px-5"
                >
                  <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[19px] leading-tight font-semibold">
                    {title(p.a)}
                    <ArrowLeftRight
                      className="h-[18px] w-[18px] shrink-0 text-sky-400"
                      aria-label="and"
                    />
                    {title(p.b)}
                  </p>
                  <p className="text-base text-slate-400 tabular-nums max-md:col-start-1">
                    <span className={p.resolved ? "text-emerald-300" : "text-rose-300"}>
                      {p.resolved ? "Sorted out" : `${p.count} time${p.count === 1 ? "" : "s"}`}
                    </span>
                    , last on {formatDate(p.lastSeenAt)}
                  </p>
                  {p.resolved ? null : (
                    <Button
                      className="max-md:col-start-2 max-md:row-span-2 max-md:row-start-1"
                      onClick={() => navigate("study", { mode: "confusion", conceptId: p.a })}
                    >
                      Practise
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

function Matrix({ pairs, title }: { pairs: Pair[]; title: (id: string) => string }) {
  const ids = useMemo(() => {
    const weight = new Map<string, number>();
    for (const p of pairs) {
      weight.set(p.a, (weight.get(p.a) ?? 0) + p.count);
      weight.set(p.b, (weight.get(p.b) ?? 0) + p.count);
    }
    return [...weight.entries()]
      .sort((x, y) => y[1] - x[1])
      .slice(0, 16)
      .map(([id]) => id);
  }, [pairs]);
  const cell = new Map(pairs.map((p) => [p.key, p]));
  const max = Math.max(1, ...pairs.map((p) => p.count));
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-1 text-xs">
        <thead>
          <tr>
            <th />
            {ids.map((id, i) => (
              <th
                key={id}
                className="w-8 font-normal text-slate-400 tabular-nums"
                title={title(id)}
              >
                {i + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ids.map((row, ri) => (
            <tr key={row}>
              <th
                className="max-w-56 truncate pr-2 text-left font-normal text-slate-300"
                title={title(row)}
              >
                <span className="mr-1 text-slate-400 tabular-nums">{ri + 1}</span>
                {title(row)}
              </th>
              {ids.map((col) => {
                const key = [row, col].sort().join("|");
                const p = row === col ? undefined : cell.get(key);
                return (
                  <td
                    key={col}
                    title={p ? `${title(row)} ↔ ${title(col)} ×${p.count}` : undefined}
                    className={cx(
                      "h-9 w-9 rounded-md text-center",
                      row === col ? "bg-slate-800/40" : p ? "" : "bg-slate-900",
                      p?.resolved ? "text-emerald-200" : "text-rose-50",
                    )}
                    style={
                      p
                        ? {
                            backgroundColor: p.resolved
                              ? "color-mix(in oklab, var(--color-emerald-500) 25%, transparent)"
                              : `color-mix(in oklab, var(--color-rose-500) ${Math.round(20 + 70 * (p.count / max))}%, transparent)`,
                          }
                        : undefined
                    }
                  >
                    {p ? p.count : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {ids.length >= 16 ? (
        <p className="mt-2 text-xs text-slate-400">Showing the 16 most-confused concepts.</p>
      ) : null}
    </div>
  );
}
