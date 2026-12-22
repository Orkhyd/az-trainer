import { Settings, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AuthStatus, ConceptProgressItem, DashboardData } from "../../shared/types.ts";
import { Button, ErrorBanner, Spinner } from "./components/ui.tsx";
import { api, errorMessage, onUnauthorized } from "./lib/api.ts";
import { AppContext, type AppContextValue, useApp } from "./lib/appContext.ts";
import { cx, humanizeId } from "./lib/format.ts";
import { useHashRoute, type ViewId } from "./lib/router.ts";
import { CalibrationView } from "./views/CalibrationView.tsx";
import { ConfusionView } from "./views/ConfusionView.tsx";
import { DashboardView } from "./views/DashboardView.tsx";
import { MockExamView } from "./views/MockExamView.tsx";
import { PinGate } from "./views/PinGate.tsx";
import { SettingsView } from "./views/SettingsView.tsx";
import { StudyView } from "./views/StudyView.tsx";

const NAV: ReadonlyArray<{ id: ViewId; label: string }> = [
  { id: "study", label: "Study" },
  { id: "dashboard", label: "Progress" },
  { id: "confusions", label: "Confusions" },
  { id: "mock", label: "Mock exam" },
];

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
      conceptById,
      conceptTitle: (id: string) => conceptById.get(id)?.title ?? humanizeId(id),
      navigate,
      pinRequired,
      logout,
    }),
    [dashboard, dashboardError, refreshDashboard, conceptById, navigate, pinRequired, logout],
  );

  const offerCalibration =
    dashboard !== null && !dashboard.calibrated && route.view === "study" && !bannerDismissed;

  return (
    <AppContext.Provider value={ctx}>
      <div className="grid min-h-dvh grid-rows-[auto_1fr]">
        <div>
          <TopBar current={route.view} onNavigate={navigate} />
          {offerCalibration ? (
            <aside
              aria-label="Calibration suggestion"
              className="flex items-center gap-x-4 gap-y-1 bg-slate-900 py-1.5 pr-2 pl-4 text-base md:px-[clamp(16px,3.4vw,48px)]"
            >
              <p className="min-w-0 flex-1 text-pretty text-slate-300">
                18 questions find out what you already know, so you can skip it.
              </p>
              <Button variant="primary" onClick={() => navigate("calibration")}>
                Start
              </Button>
              <button
                type="button"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                onClick={() => setBannerDismissed(true)}
                aria-label="Not now"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </aside>
          ) : null}
        </div>
        <main className="grid min-w-0 px-4 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] md:px-[clamp(16px,3.4vw,48px)] md:pt-[clamp(18px,4vh,48px)]">
          <ViewSwitch view={route.view} params={route.params} />
        </main>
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

function TopBar({ current, onNavigate }: { current: ViewId; onNavigate: (view: ViewId) => void }) {
  const { dashboard } = useApp();
  return (
    <header className="flex items-center gap-x-6 gap-y-2 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-2 max-md:flex-wrap md:px-[clamp(16px,3.4vw,48px)] md:pt-[calc(1rem+env(safe-area-inset-top))]">
      <a href="#/study" className="flex h-11 shrink-0 items-center rounded-md">
        <span className="sr-only">AZ-900 trainer, study</span>
        <svg viewBox="0 0 512 512" className="h-8 w-8" aria-hidden="true">
          <path d="M256 60 440 440H350L256 246 162 440H72Z" className="fill-sky-400" />
          <path d="M256 306 310 416H202Z" className="fill-emerald-400" />
        </svg>
      </a>
      <nav
        className="flex gap-1 max-md:order-last max-md:-mx-1.5 max-md:w-[calc(100%+0.75rem)] md:ml-1"
        aria-label="Main"
      >
        {NAV.map((item) => {
          const active = current === item.id;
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
                "flex min-h-11 items-center justify-center rounded-lg text-base font-semibold whitespace-nowrap transition-colors max-md:flex-auto max-md:px-1.5 md:px-3.5",
                active ? "bg-slate-900 text-slate-100" : "text-slate-400 hover:text-slate-100",
              )}
            >
              {item.label}
            </a>
          );
        })}
      </nav>
      <p className="ml-auto text-base whitespace-nowrap text-slate-400 tabular-nums">
        {dashboard ? (
          <>
            <b className="font-bold text-slate-100">{dashboard.dueNow}</b> due
          </>
        ) : null}
      </p>
      <a
        href="#/settings"
        aria-label="Settings"
        aria-current={current === "settings" ? "page" : undefined}
        className={cx(
          "-mr-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg max-md:-ml-4",
          current === "settings"
            ? "bg-slate-900 text-slate-100"
            : "text-slate-400 hover:text-slate-100",
        )}
      >
        <Settings className="h-[22px] w-[22px]" aria-hidden="true" />
      </a>
    </header>
  );
}
