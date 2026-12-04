import {
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  LogOut,
  RotateCw,
  Save,
  Server,
  Smartphone,
  XCircle,
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import type { AppSettings, UpdateSettingsRequest } from "../../../shared/types.ts";
import { Badge, Button, ErrorBanner, PageHeader, Panel, Spinner } from "../components/ui.tsx";
import { api, errorMessage } from "../lib/api.ts";
import { useApp } from "../lib/appContext.ts";
import { cx } from "../lib/format.ts";
import { useAsync } from "../lib/hooks.ts";

interface Form {
  examDate: string;
  dailyNewConcepts: string;
  dailyReviewLimit: string;
  desiredRetention: string;
  geminiModel: string;
}

function toForm(s: AppSettings): Form {
  return {
    examDate: s.examDate ? s.examDate.slice(0, 10) : "",
    dailyNewConcepts: String(s.dailyNewConcepts),
    dailyReviewLimit: String(s.dailyReviewLimit),
    desiredRetention: String(s.desiredRetention),
    geminiModel: s.geminiModel,
  };
}

function validate(form: Form): {
  patch: UpdateSettingsRequest;
  errors: Partial<Record<keyof Form, string>>;
} {
  const errors: Partial<Record<keyof Form, string>> = {};
  const newConcepts = Number(form.dailyNewConcepts);
  const reviewLimit = Number(form.dailyReviewLimit);
  const retention = Number(form.desiredRetention);
  if (!Number.isInteger(newConcepts) || newConcepts < 0 || newConcepts > 50) {
    errors.dailyNewConcepts = "Whole number between 0 and 50";
  }
  if (!Number.isInteger(reviewLimit) || reviewLimit < 0 || reviewLimit > 1000) {
    errors.dailyReviewLimit = "Whole number between 0 and 1000";
  }
  if (!Number.isFinite(retention) || retention < 0.7 || retention > 0.99) {
    errors.desiredRetention = "Between 0.70 and 0.99";
  }
  if (!form.geminiModel.trim() || form.geminiModel.trim().length > 100) {
    errors.geminiModel = "Model name required";
  }
  return {
    errors,
    patch: {
      examDate: form.examDate ? form.examDate : null,
      dailyNewConcepts: newConcepts,
      dailyReviewLimit: reviewLimit,
      desiredRetention: retention,
      geminiModel: form.geminiModel.trim(),
    },
  };
}

export function SettingsView() {
  const { pinRequired, logout, refreshDashboard } = useApp();
  const settings = useAsync(() => api.settings(), []);
  const health = useAsync(() => api.health(), []);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (settings.data) {
      setForm(toForm(settings.data));
    }
  }, [settings.data]);

  const { errors, patch } = form ? validate(form) : { errors: {}, patch: {} };
  const hasErrors = Object.keys(errors).length > 0;

  const set = (key: keyof Form, value: string) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setTouched(true);
    setSaved(false);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form || hasErrors || saving) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const original = settings.data ? toForm(settings.data) : null;
      const diff: UpdateSettingsRequest = {};
      if (!original || form.examDate !== original.examDate) {
        diff.examDate = patch.examDate ?? null;
      }
      if (!original || form.dailyNewConcepts !== original.dailyNewConcepts) {
        diff.dailyNewConcepts = patch.dailyNewConcepts;
      }
      if (!original || form.dailyReviewLimit !== original.dailyReviewLimit) {
        diff.dailyReviewLimit = patch.dailyReviewLimit;
      }
      if (!original || form.desiredRetention !== original.desiredRetention) {
        diff.desiredRetention = patch.desiredRetention;
      }
      if (!original || form.geminiModel.trim() !== original.geminiModel) {
        diff.geminiModel = patch.geminiModel;
      }
      const next = await api.updateSettings(diff);
      settings.setData(next);
      setTouched(false);
      setSaved(true);
      void refreshDashboard();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader title="Settings" subtitle="Study plan, AI engine and device" />
      <div className="grid gap-4 lg:grid-cols-5">
        <Panel className="lg:col-span-3">
          <h2 className="mb-4 text-base font-semibold text-slate-100">Study plan</h2>
          {settings.loading && !form ? <Spinner /> : null}
          {settings.error ? (
            <ErrorBanner message={settings.error} onRetry={settings.reload} />
          ) : null}
          {form ? (
            <form onSubmit={save} className="flex flex-col gap-4">
              <Field
                label="Exam date"
                hint="Drives the 6-month pacing target"
                error={undefined}
                htmlFor="examDate"
              >
                <input
                  id="examDate"
                  aria-describedby="examDate-hint"
                  type="date"
                  value={form.examDate}
                  onChange={(e) => set("examDate", e.target.value)}
                  className={inputClass(false)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="New concepts per day"
                  hint="0–50"
                  error={errors.dailyNewConcepts}
                  htmlFor="dailyNewConcepts"
                >
                  <input
                    id="dailyNewConcepts"
                    aria-describedby="dailyNewConcepts-hint"
                    aria-invalid={Boolean(errors.dailyNewConcepts)}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={50}
                    step={1}
                    value={form.dailyNewConcepts}
                    onChange={(e) => set("dailyNewConcepts", e.target.value)}
                    className={inputClass(Boolean(errors.dailyNewConcepts))}
                  />
                </Field>
                <Field
                  label="Daily review limit"
                  hint="0–1000"
                  error={errors.dailyReviewLimit}
                  htmlFor="dailyReviewLimit"
                >
                  <input
                    id="dailyReviewLimit"
                    aria-describedby="dailyReviewLimit-hint"
                    aria-invalid={Boolean(errors.dailyReviewLimit)}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1000}
                    step={1}
                    value={form.dailyReviewLimit}
                    onChange={(e) => set("dailyReviewLimit", e.target.value)}
                    className={inputClass(Boolean(errors.dailyReviewLimit))}
                  />
                </Field>
              </div>
              <Field
                label={`Desired retention · ${Math.round(Number(form.desiredRetention) * 100) || 0}%`}
                hint="Higher retention means shorter FSRS intervals and more reviews"
                error={errors.desiredRetention}
                htmlFor="desiredRetention"
              >
                <input
                  id="desiredRetention"
                  aria-describedby="desiredRetention-hint"
                  aria-invalid={Boolean(errors.desiredRetention)}
                  type="range"
                  min={0.7}
                  max={0.99}
                  step={0.01}
                  value={form.desiredRetention}
                  onChange={(e) => set("desiredRetention", e.target.value)}
                  className="h-11 w-full cursor-pointer accent-sky-400"
                />
              </Field>
              <Field
                label="Gemini model"
                hint="Used for card generation and free-text grading"
                error={errors.geminiModel}
                htmlFor="geminiModel"
              >
                <input
                  id="geminiModel"
                  aria-describedby="geminiModel-hint"
                  aria-invalid={Boolean(errors.geminiModel)}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.geminiModel}
                  onChange={(e) => set("geminiModel", e.target.value)}
                  className={cx(inputClass(Boolean(errors.geminiModel)), "font-mono")}
                />
              </Field>
              {error ? <ErrorBanner message={error} /> : null}
              <div className="flex items-center justify-end gap-3">
                {saved ? (
                  <span className="flex items-center gap-1 text-sm text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Saved
                  </span>
                ) : null}
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!touched || hasErrors}
                  loading={saving}
                  icon={<Save className="h-4 w-4" aria-hidden="true" />}
                >
                  Save changes
                </Button>
              </div>
            </form>
          ) : null}
        </Panel>

        <div className="flex flex-col gap-4 lg:col-span-2">
          <Panel>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-100">Status</h2>
              <Button
                size="sm"
                variant="ghost"
                onClick={health.reload}
                aria-label="Refresh status"
                icon={<RotateCw className="h-4 w-4" aria-hidden="true" />}
              />
            </div>
            {health.error ? <ErrorBanner message={health.error} /> : null}
            <ul className="flex flex-col divide-y divide-slate-800 text-sm">
              <StatusRow
                icon={<Server className="h-4 w-4" aria-hidden="true" />}
                label="Server"
                ok={health.data?.status === "ok"}
                detail={
                  health.data
                    ? `v${health.data.version} · up ${formatUptime(health.data.uptimeSeconds)}`
                    : "…"
                }
              />
              <StatusRow
                icon={<Database className="h-4 w-4" aria-hidden="true" />}
                label="Database"
                ok={health.data?.dbOk === true}
                detail={health.data ? (health.data.dbOk ? "Healthy" : "Unavailable") : "…"}
              />
              <li className="flex items-center gap-3 py-2.5">
                {settings.data?.geminiConfigured || health.data?.geminiConfigured ? (
                  <Bot className="h-4 w-4 text-sky-300" aria-hidden="true" />
                ) : (
                  <Cpu className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
                <span className="flex-1 text-slate-300">AI engine</span>
                {settings.data?.geminiConfigured || health.data?.geminiConfigured ? (
                  <Badge className="border-sky-500/40 bg-sky-500/10 text-sky-300">
                    Gemini Live
                  </Badge>
                ) : (
                  <Badge>Local Rubric</Badge>
                )}
              </li>
            </ul>
            {settings.data && !settings.data.geminiConfigured ? (
              <p className="mt-3 text-xs leading-relaxed text-pretty text-slate-400">
                No Gemini API key on the server: cards come from the curated syllabus and free-text
                answers are graded with a local keyword rubric.
              </p>
            ) : null}
          </Panel>

          <Panel>
            <h2 className="mb-2 flex items-center gap-2 text-base font-semibold text-slate-100">
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              Install on Android
            </h2>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-slate-300">
              <li>Serve the app over HTTPS (Tailscale Serve or a reverse proxy).</li>
              <li>Open it in Chrome on your phone.</li>
              <li>Menu ⋮ → Install app (or Add to Home screen).</li>
            </ol>
            <p className="mt-3 text-xs text-pretty text-slate-400">
              {window.isSecureContext
                ? "This origin is secure: installation and voice input are available."
                : "This origin is not HTTPS: installation and voice input are disabled by the browser."}
            </p>
          </Panel>

          {pinRequired ? (
            <Panel>
              <h2 className="mb-2 text-base font-semibold text-slate-100">Session</h2>
              <p className="mb-3 text-sm text-slate-400">This device is unlocked with your PIN.</p>
              <Button
                variant="danger"
                onClick={() => void logout()}
                icon={<LogOut className="h-4 w-4" aria-hidden="true" />}
              >
                Log out
              </Button>
            </Panel>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function inputClass(invalid: boolean): string {
  return cx(
    "h-11 w-full rounded-lg border bg-slate-950/60 px-3 text-sm text-slate-100 focus:ring-2 focus:outline-none md:h-10",
    invalid
      ? "border-rose-500 focus:ring-rose-500/30"
      : "border-slate-700 focus:border-sky-500 focus:ring-sky-500/30",
  );
}

function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  hint: string;
  error: string | undefined;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-slate-200">
        {label}
      </label>
      {children}
      <span
        id={`${htmlFor}-hint`}
        className={cx("text-xs", error ? "text-rose-300" : "text-slate-400")}
      >
        {error ?? hint}
      </span>
    </div>
  );
}

function StatusRow({
  icon,
  label,
  ok,
  detail,
}: {
  icon: ReactNode;
  label: string;
  ok: boolean;
  detail: string;
}) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="text-slate-400">{icon}</span>
      <span className="text-slate-300">{label}</span>
      <span className="ml-auto truncate text-xs text-slate-400 tabular-nums">{detail}</span>
      {ok ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-label="OK" />
      ) : (
        <XCircle className="h-4 w-4 shrink-0 text-rose-300" aria-label="Down" />
      )}
    </li>
  );
}

function formatUptime(seconds: number): string {
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)} min`;
  }
  if (seconds < 86_400) {
    return `${Math.floor(seconds / 3600)} h`;
  }
  return `${Math.floor(seconds / 86_400)} d`;
}
