import {
  BookOpen,
  Bot,
  CalendarClock,
  Compass,
  Cpu,
  Flame,
  Gauge,
  LayoutDashboard,
  type LucideIcon,
  Settings,
  Swords,
  Timer,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import type {
  AuthStatus,
  ConceptProgressItem,
  DashboardData,
  HealthResponse,
} from "../../shared/types.ts";
import { Button, ErrorBanner, Spinner } from "./components/ui.tsx";
import { api, errorMessage, onUnauthorized } from "./lib/api.ts";
import { AppContext, type AppContextValue, useApp } from "./lib/appContext.ts";
import { cx, humanizeId, readinessPct } from "./lib/format.ts";
import { useHashRoute, type ViewId } from "./lib/router.ts";
import { CalibrationView } from "./views/CalibrationView.tsx";
import { ConfusionView } from "./views/ConfusionView.tsx";
import { DashboardView } from "./views/DashboardView.tsx";
import { MockExamView } from "./views/MockExamView.tsx";
import { PinGate } from "./views/PinGate.tsx";
import { SettingsView } from "./views/SettingsView.tsx";
import { StudyView } from "./views/StudyView.tsx";

const NAV: ReadonlyArray<{ id: ViewId; label: string; short: string; icon: LucideIcon }> = [
  { id: "study", label: "Study", short: "Study", icon: BookOpen },
  { id: "calibration", label: "Calibration", short: "Calibrate", icon: Compass },
  { id: "dashboard", label: "Dashboard", short: "Stats", icon: LayoutDashboard },
  { id: "confusions", label: "Confusions", short: "Confusions", icon: Swords },
  { id: "mock", label: "Mock Exam", short: "Mock", icon: Timer },
  { id: "settings", label: "Settings", short: "Settings", icon: Settings },
];

const VIEW_WIDTH: Record<ViewId, string> = {
  study: "max-w-4xl",
  calibration: "max-w-3xl",
  dashboard: "max-w-7xl",
  confusions: "max-w-5xl",
  mock: "max-w-7xl",
  settings: "max-w-5xl",
};

type AuthPhase = { kind: "checking" } | { kind: "error"; message: string } | AuthStatusPhase;
type AuthStatusPhase = { kind: "status"; status: AuthStatus };

export function App() {
  const [auth, setAuth] = useState<AuthPhase>({ kind: "checking" });

  const check = useCallback(async () => {
    setAuth({ kind: "checking" });
    try {
      setAuth({ kind: "status", status: await api.authStatus() });
    } catch (err) {
      setAuth({ kind: "error", message: errorMessage(err) });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(
    () =>
      onUnauthorized(() =>
        setAuth({ kind: "status", status: { pinRequired: true, authenticated: false } }),
      ),
    [],
  );

  if (auth.kind === "checking") {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner label="Connecting…" />
      </div>
    );
  }
  if (auth.kind === "error") {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md items-center px-4">
        <ErrorBanner message={auth.message} onRetry={check} />
      </div>
    );
  }
  if (auth.status.pinRequired && !auth.status.authenticated) {
    return <PinGate onAuthenticated={(status) => setAuth({ kind: "status", status })} />;
  }
  return (
    <Shell
      pinRequired={auth.status.pinRequired}
      onLoggedOut={(status) => setAuth({ kind: "status", status })}
    />
  );
}

function Shell({
  pinRequired,
  onLoggedOut,
}: {
  pinRequired: boolean;
  onLoggedOut: (status: AuthStatus) => void;
}) {
  const [route, navigate] = useHashRoute();
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const refreshDashboard = useCallback(async () => {
    try {
      setDashboard(await api.dashboard());
      setDashboardError(null);
    } catch (err) {
      setDashboardError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void refreshDashboard();
    api
      .health()
      .then(setHealth)
      .catch(() => setHealth(null));
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshDashboard();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refreshDashboard]);

  const conceptById = useMemo(
    () =>
      new Map<string, ConceptProgressItem>(
        (dashboard?.concepts ?? []).map((c) => [c.conceptId, c]),
      ),
    [dashboard],
  );

  const logout = useCallback(async () => {
    try {
      onLoggedOut(await api.logout());
    } catch {
      onLoggedOut({ pinRequired: true, authenticated: false });
    }
  }, [onLoggedOut]);

  const ctx = useMemo<AppContextValue>(
    () => ({
      dashboard,
      dashboardError,
      refreshDashboard,
      health,
      conceptById,
      conceptTitle: (id: string) => conceptById.get(id)?.title ?? humanizeId(id),
      navigate,
      pinRequired,
      logout,
    }),
    [
      dashboard,
      dashboardError,
      refreshDashboard,
      health,
      conceptById,
      navigate,
      pinRequired,
      logout,
    ],
  );

  const showCalibrationBanner =
    dashboard !== null &&
    !dashboard.calibrated &&
    route.view !== "calibration" &&
    route.view !== "mock" &&
    !bannerDismissed;

  return (
    <AppContext.Provider value={ctx}>
      <div className="min-h-dvh md:pl-64">
        <Sidebar current={route.view} onNavigate={navigate} />
        <main className="px-4 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:px-8 md:pt-8 md:pb-12">
          <MobileTopBar />
          {showCalibrationBanner ? (
            <aside
              aria-label="Calibration suggestion"
              className={cx(
                "mx-auto mb-5 flex items-center gap-3 rounded-lg border border-sky-500/30 bg-sky-500/10 py-1.5 pr-1.5 pl-4 text-sm text-sky-100",
                VIEW_WIDTH[route.view],
              )}
            >
              <Compass
                className="hidden h-4 w-4 shrink-0 text-sky-300 sm:block"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 text-pretty">
                Run the 18-question calibration to skip what you already know.
              </span>
              <Button size="sm" variant="primary" onClick={() => navigate("calibration")}>
                Calibrate
              </Button>
              <button
                type="button"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-sky-300 hover:bg-sky-500/20 max-md:h-11 max-md:w-11"
                onClick={() => setBannerDismissed(true)}
                aria-label="Dismiss calibration suggestion"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </aside>
          ) : null}
          <ViewSwitch view={route.view} params={route.params} />
        </main>
        <BottomNav current={route.view} onNavigate={navigate} />
      </div>
    </AppContext.Provider>
  );
}

function ViewSwitch({ view, params }: { view: ViewId; params: Record<string, string> }) {
  switch (view) {
    case "study":
      return <StudyView key={`${params.mode ?? ""}:${params.conceptId ?? ""}`} params={params} />;
    case "calibration":
      return <CalibrationView />;
    case "dashboard":
      return <DashboardView />;
    case "confusions":
      return <ConfusionView />;
    case "mock":
      return <MockExamView />;
    case "settings":
      return <SettingsView />;
  }
}

function AiBadge({ live }: { live: boolean | null }) {
  if (live === null) {
    return null;
  }
  return live ? (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-xs font-medium text-sky-300">
      <Bot className="h-3.5 w-3.5" aria-hidden="true" />
      Gemini Live
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-medium text-slate-300">
      <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
      Local Rubric
    </span>
  );
}

function Sidebar({ current, onNavigate }: { current: ViewId; onNavigate: (view: ViewId) => void }) {
  const { dashboard, health } = useApp();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-800 bg-slate-900 md:flex">
      <div className="flex items-center gap-3 px-5 py-5">
        <img src="/icon.svg" alt="" className="h-9 w-9 rounded-lg" />
        <div>
          <div className="text-sm font-semibold text-slate-50">AZ-900</div>
          <div className="text-xs text-faint">Adaptive Trainer</div>
        </div>
      </div>
      <nav className="flex flex-col gap-0.5 px-3" aria-label="Main">
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = current === item.id;
          const badge =
            item.id === "study" && dashboard && dashboard.dueNow > 0 ? dashboard.dueNow : null;
          return (
            <a
              key={item.id}
              href={`#/${item.id}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(item.id);
              }}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                active
                  ? "bg-sky-500/15 text-sky-200"
                  : "text-slate-400 hover:bg-slate-800 hover:text-slate-100",
              )}
            >
              <Icon className={cx("h-4.5 w-4.5", active && "text-sky-300")} aria-hidden="true" />
              <span className="flex-1">{item.label}</span>
              {badge !== null ? (
                <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-slate-950 tabular-nums">
                  {badge}
                  <span className="sr-only"> due</span>
                </span>
              ) : null}
            </a>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col gap-3 border-t border-slate-800 p-4">
        <dl className="flex flex-col gap-1.5 text-sm">
          <Indicator
            icon={<CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />}
            label="Due"
            value={dashboard ? String(dashboard.dueNow) : "—"}
            tone={dashboard && dashboard.dueNow > 0 ? "text-amber-300" : "text-slate-100"}
          />
          <Indicator
            icon={<Gauge className="h-3.5 w-3.5" aria-hidden="true" />}
            label="Readiness"
            value={dashboard ? `${readinessPct(dashboard.readinessScore)}%` : "—"}
            tone={
              dashboard && readinessPct(dashboard.readinessScore) >= 70
                ? "text-emerald-300"
                : "text-sky-300"
            }
          />
          <Indicator
            icon={<Flame className="h-3.5 w-3.5" aria-hidden="true" />}
            label="Streak"
            value={dashboard ? `${dashboard.pacing.streakDays}d` : "—"}
            tone="text-orange-300"
          />
        </dl>
        <div className="flex">
          <AiBadge live={health ? health.geminiConfigured : null} />
        </div>
      </div>
    </aside>
  );
}

function Indicator({
  icon,
  label,
  value,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="flex items-center gap-2 text-slate-400">
        {icon}
        {label}
      </dt>
      <dd className={cx("font-semibold tabular-nums", tone)}>{value}</dd>
    </div>
  );
}

function MobileTopBar() {
  const { dashboard, health } = useApp();
  return (
    <div className="mb-4 flex items-center gap-3 md:hidden">
      <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
      <div className="flex flex-1 items-center gap-3 text-xs text-slate-300 tabular-nums">
        {dashboard ? (
          <>
            <span className="flex items-center gap-1">
              <CalendarClock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              {dashboard.dueNow} due
            </span>
            <span className="flex items-center gap-1">
              <Gauge className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
              {readinessPct(dashboard.readinessScore)}%<span className="sr-only"> readiness</span>
            </span>
            <span className="flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 text-orange-300" aria-hidden="true" />
              {dashboard.pacing.streakDays}d<span className="sr-only"> streak</span>
            </span>
          </>
        ) : null}
      </div>
      <AiBadge live={health ? health.geminiConfigured : null} />
    </div>
  );
}

function BottomNav({
  current,
  onNavigate,
}: {
  current: ViewId;
  onNavigate: (view: ViewId) => void;
}) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-slate-800 bg-slate-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      aria-label="Main"
    >
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = current === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            aria-current={active ? "page" : undefined}
            className={cx(
              "flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium",
              active ? "text-sky-300" : "text-slate-400 active:text-slate-200",
            )}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            {item.short}
          </button>
        );
      })}
    </nav>
  );
}
