import { ArrowLeftRight, CheckCircle2, Grid3x3, List, Search, Swords } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { ConfusionMatrixResponse, DomainId } from "../../../shared/types.ts";
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  PageHeader,
  Panel,
  Spinner,
} from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { useApp } from "../lib/appContext.ts";
import { cx, DOMAIN_ACCENT, DOMAIN_META, formatDateTime, humanizeId } from "../lib/format.ts";
import { useAsync } from "../lib/hooks.ts";

type StatusFilter = "active" | "resolved" | "all";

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
    const map = new Map<string, { title: string; domainId: DomainId }>();
    for (const c of state.data?.concepts ?? []) {
      map.set(c.id, { title: c.title, domainId: c.domainId });
    }
    return map;
  }, [state.data]);

  const pairs = useMemo(() => (state.data ? buildPairs(state.data) : []), [state.data]);
  const title = useCallback((id: string) => lookup.get(id)?.title ?? humanizeId(id), [lookup]);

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
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        title="Confusions"
        subtitle={`${activeCount} active pair${activeCount === 1 ? "" : "s"} · ${pairs.length - activeCount} resolved`}
        actions={
          <Button
            variant="primary"
            size="lg"
            disabled={activeCount === 0}
            onClick={() => navigate("study", { mode: "confusion" })}
            icon={<Swords className="h-5 w-5" aria-hidden="true" />}
          >
            Crush My Confusions
          </Button>
        }
      />
      {state.loading && !state.data ? <Spinner /> : null}
      {state.error ? <ErrorBanner message={state.error} onRetry={state.reload} /> : null}
      {state.data && pairs.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-10 w-10" aria-hidden="true" />}
          title="No confusions recorded yet"
        >
          When you mix up two look-alike concepts during study, the pair shows up here so you can
          drill the contrast until it sticks.
        </EmptyState>
      ) : null}
      {state.data && pairs.length > 0 ? (
        <Panel>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {(["active", "resolved", "all"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={status === s}
                onClick={() => setStatus(s)}
                className={cx(
                  "min-h-9 rounded-full border px-3 text-xs font-medium capitalize max-md:min-h-11",
                  status === s
                    ? "border-sky-400 bg-sky-500/15 text-sky-100"
                    : "border-slate-700 text-slate-400 hover:text-slate-200",
                )}
              >
                {s}
              </button>
            ))}
            <label className="relative flex items-center max-sm:w-full sm:ml-auto sm:w-48">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-faint"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter pairs…"
                aria-label="Filter pairs"
                className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950/60 pr-3 pl-9 text-sm text-slate-100 placeholder:text-faint focus:border-sky-500 focus:outline-none max-md:h-11"
              />
            </label>
            <div className="hidden rounded-lg border border-slate-800 p-0.5 md:flex">
              <button
                type="button"
                aria-label="List view"
                aria-pressed={layout === "list"}
                onClick={() => setLayout("list")}
                className={cx(
                  "rounded-md p-2 transition-colors",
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
                  "rounded-md p-2 transition-colors",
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
            <p className="py-8 text-center text-sm text-faint">No pair matches this filter.</p>
          ) : layout === "matrix" ? (
            <Matrix pairs={visible} title={title} />
          ) : (
            <ul className="flex flex-col divide-y divide-slate-800 border-t border-slate-800">
              {visible.map((p) => (
                <li
                  key={p.key}
                  className={cx(
                    "flex flex-col gap-3 py-3 sm:flex-row sm:items-center",
                    p.resolved && "opacity-70",
                  )}
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
                    <ConceptChip title={title(p.a)} domainId={lookup.get(p.a)?.domainId} />
                    <ArrowLeftRight className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
                    <ConceptChip title={title(p.b)} domainId={lookup.get(p.b)?.domainId} />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
                    <Badge
                      className={
                        p.count >= 3
                          ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                          : "border-slate-700 bg-slate-800 text-slate-300"
                      }
                    >
                      ×{p.count}
                    </Badge>
                    <span className="whitespace-nowrap">{formatDateTime(p.lastSeenAt)}</span>
                    {p.resolved ? (
                      <Badge className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300">
                        Resolved
                      </Badge>
                    ) : (
                      <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-300">
                        Active
                      </Badge>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate("study", { mode: "confusion", conceptId: p.a })}
                  >
                    Drill
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}
    </div>
  );
}

function ConceptChip({ title, domainId }: { title: string; domainId?: DomainId | undefined }) {
  return (
    <span
      className={cx(
        "inline-flex max-w-full items-center rounded-md border px-2 py-1 font-medium",
        domainId ? DOMAIN_ACCENT[domainId] : "border-slate-700 text-slate-200",
      )}
      title={domainId ? DOMAIN_META[domainId].short : undefined}
    >
      <span className="truncate">{title}</span>
    </span>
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
                      "h-8 w-8 rounded text-center",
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
