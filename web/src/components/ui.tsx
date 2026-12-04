import { AlertTriangle, Bot, Cpu, Loader2, Mic, MicOff, RotateCw } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  forwardRef,
  type ReactNode,
  type TextareaHTMLAttributes,
  useEffect,
  useRef,
} from "react";
import type { CardSource, ConfidenceLevel, MasteryStage } from "../../../shared/types.ts";
import { CONFIDENCE_META, cx, STAGE_META } from "../lib/format.ts";
import { appendDictation, useSpeech } from "../lib/speech.ts";

type Variant =
  | "primary"
  | "secondary"
  | "ghost"
  | "outline"
  | "danger"
  | "danger-outline"
  | "warning-soft"
  | "success";
type Size = "sm" | "md" | "lg";

const VARIANT: Record<Variant, string> = {
  primary:
    "bg-sky-500 text-slate-950 hover:bg-sky-400 active:bg-sky-600 focus-visible:ring-sky-300",
  secondary:
    "bg-slate-800 text-slate-100 hover:bg-slate-700 border border-slate-700 focus-visible:ring-slate-400",
  ghost: "text-slate-300 hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-slate-400",
  outline:
    "border border-slate-700 text-slate-200 hover:border-slate-600 hover:bg-slate-800 focus-visible:ring-slate-400",
  "danger-outline":
    "border border-rose-500/40 text-rose-200 hover:bg-rose-500/15 focus-visible:ring-rose-300",
  "warning-soft":
    "border border-amber-400 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25 focus-visible:ring-amber-300",
  danger: "bg-rose-500/90 text-white hover:bg-rose-500 focus-visible:ring-rose-300",
  success: "bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:ring-emerald-300",
};

const SIZE: Record<Size, string> = {
  sm: "min-h-9 px-3 text-sm gap-1.5 max-md:min-h-11",
  md: "min-h-10 px-4 text-sm gap-2 max-md:min-h-11",
  lg: "min-h-12 px-5 text-base gap-2",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center rounded-lg font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950",
        "disabled:cursor-not-allowed disabled:opacity-50",
        VARIANT[variant],
        SIZE[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
});

export type PanelTone = "default" | "raised" | "success" | "danger" | "warning";

const PANEL_TONE: Record<PanelTone, string> = {
  default: "border-slate-800 bg-slate-900/70",
  raised: "border-slate-700 bg-slate-900",
  success: "border-emerald-500/40 bg-emerald-950/30",
  danger: "border-rose-500/40 bg-rose-950/30",
  warning: "border-amber-500/40 bg-amber-950/25",
};

export function Panel({
  className,
  children,
  tone = "default",
  as: Tag = "section",
  ...rest
}: {
  className?: string;
  children: ReactNode;
  tone?: PanelTone;
  as?: "section" | "div" | "article" | "aside";
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  return (
    <Tag className={cx("rounded-xl border p-4 md:p-5", PANEL_TONE[tone], className)} {...rest}>
      {children}
    </Tag>
  );
}

export function Badge({
  children,
  className,
  title,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        className ?? "border-slate-700 bg-slate-800 text-slate-300",
      )}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
      {children}
    </kbd>
  );
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-slate-400" role="status">
      <Loader2 className="h-5 w-5 animate-spin text-sky-400" aria-hidden="true" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
    >
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="flex-1">{message}</span>
      {onRetry ? (
        <Button size="sm" variant="ghost" onClick={onRetry} icon={<RotateCw className="h-4 w-4" />}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}

export function StageDots({ stage, compact }: { stage: MasteryStage; compact?: boolean }) {
  const stages: MasteryStage[] = [1, 2, 3, 4];
  return (
    <div
      className="flex items-center gap-1"
      role="img"
      aria-label={`Stage ${stage} of 4, ${STAGE_META[stage].name}`}
      title={`Stage ${stage} · ${STAGE_META[stage].name}`}
    >
      {stages.map((s) => (
        <span
          key={s}
          className={cx(
            "flex items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
            compact ? "h-2 w-5" : "h-5 min-w-7 px-1.5",
            s <= stage
              ? cx(STAGE_META[stage].bar, "text-slate-950")
              : "bg-slate-800 text-slate-400",
          )}
        >
          {compact ? null : `S${s}`}
        </span>
      ))}
    </div>
  );
}

export function SourceBadge({ source }: { source: CardSource }) {
  return source === "gemini" ? (
    <Badge className="border-sky-500/40 bg-sky-500/10 text-sky-300" title="Generated by Gemini">
      <Bot className="h-3 w-3" aria-hidden="true" />
      Gemini
    </Badge>
  ) : (
    <Badge
      className="border-slate-600 bg-slate-800 text-slate-300"
      title="Generated from the local syllabus"
    >
      <Cpu className="h-3 w-3" aria-hidden="true" />
      Local
    </Badge>
  );
}

const CONF_ACTIVE: Record<ConfidenceLevel, string> = {
  guess: "border-rose-400 bg-rose-500/15 text-rose-200",
  unsure: "border-amber-400 bg-amber-500/15 text-amber-200",
  solid: "border-emerald-400 bg-emerald-500/15 text-emerald-200",
};

export function ConfidencePicker({
  value,
  onChange,
  disabled,
  shiftKeys,
}: {
  value: ConfidenceLevel | null;
  onChange: (value: ConfidenceLevel) => void;
  disabled?: boolean;
  shiftKeys?: boolean;
}) {
  const levels: ConfidenceLevel[] = ["guess", "unsure", "solid"];
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-2 text-sm font-medium text-slate-300">How sure are you?</legend>
      <div className="grid grid-cols-3 gap-2">
        {levels.map((level) => {
          const meta = CONFIDENCE_META[level];
          const active = value === level;
          return (
            <button
              key={level}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(level)}
              className={cx(
                "flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
                active
                  ? CONF_ACTIVE[level]
                  : "border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800",
              )}
            >
              <span className="hidden md:inline">
                <Kbd>{shiftKeys ? `⇧${meta.key}` : meta.key}</Kbd>
              </span>
              {meta.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function ProgressBar({
  value,
  max = 1,
  className,
  barClassName,
}: {
  value: number;
  max?: number;
  className?: string;
  barClassName?: string;
}) {
  const ratio = max <= 0 ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <div className={cx("h-2 w-full overflow-hidden rounded-full bg-slate-800", className)}>
      <div
        className={cx("h-full rounded-full transition-all", barClassName ?? "bg-sky-400")}
        style={{ width: `${ratio * 100}%` }}
      />
    </div>
  );
}

export function MicButton({
  listening,
  onToggle,
  supported,
}: {
  listening: boolean;
  onToggle: () => void;
  supported: boolean;
}) {
  if (!supported) {
    return null;
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={listening}
      aria-label={listening ? "Stop dictation" : "Start dictation"}
      title={listening ? "Stop dictation" : "Dictate your answer"}
      className={cx(
        "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
        listening
          ? "border-rose-400 bg-rose-500/20 text-rose-200 motion-safe:animate-pulse"
          : "border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700",
      )}
    >
      {listening ? (
        <MicOff className="h-5 w-5" aria-hidden="true" />
      ) : (
        <Mic className="h-5 w-5" aria-hidden="true" />
      )}
    </button>
  );
}

export interface DictationAreaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
  autoFocusDesktop?: boolean;
}

export function DictationArea({
  value,
  onValueChange,
  autoFocusDesktop,
  className,
  ...rest
}: DictationAreaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const speech = useSpeech((text) => onValueChange(appendDictation(valueRef.current, text)));

  useEffect(() => {
    if (autoFocusDesktop && window.matchMedia("(min-width: 768px)").matches) {
      ref.current?.focus();
    }
  }, [autoFocusDesktop]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          className={cx(
            "min-h-36 w-full flex-1 resize-y rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-[15px] leading-relaxed text-slate-100",
            "placeholder:text-faint focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30 focus:outline-none",
            className,
          )}
          {...rest}
        />
        <MicButton
          supported={speech.supported}
          listening={speech.listening}
          onToggle={speech.toggle}
        />
      </div>
      {speech.listening ? (
        <p className="text-xs text-rose-300" aria-live="polite">
          {speech.interim ? `Listening… “${speech.interim}”` : "Listening… speak your answer"}
        </p>
      ) : null}
      {speech.error ? <p className="text-xs text-amber-300">{speech.error}</p> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-700 px-6 py-14 text-center">
      <div className="text-faint">{icon}</div>
      <h2 className="text-lg font-semibold text-slate-100">{title}</h2>
      {children ? (
        <div className="max-w-md text-sm leading-relaxed text-pretty text-slate-400">
          {children}
        </div>
      ) : null}
      {action}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-balance text-slate-50 md:text-2xl">
          {title}
        </h1>
        {subtitle ? <p className="mt-1 text-sm text-slate-400">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
