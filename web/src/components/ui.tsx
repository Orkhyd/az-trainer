import { AlertTriangle, Loader2, Mic, MicOff, RotateCw } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  forwardRef,
  type ReactNode,
  type TextareaHTMLAttributes,
  useEffect,
  useRef,
} from "react";
import type { ConfidenceLevel, MasteryStage } from "../../../shared/types.ts";
import { CONFIDENCE_META, cx, STAGE_META } from "../lib/format.ts";
import { appendDictation, useSpeech } from "../lib/speech.ts";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "warning-soft";
type Size = "sm" | "md" | "lg";

const VARIANT: Record<Variant, string> = {
  primary: "bg-sky-400 font-bold text-on-sky hover:bg-sky-300",
  secondary: "bg-slate-800 text-slate-100 hover:bg-slate-700",
  ghost: "text-slate-400 hover:bg-slate-800 hover:text-slate-100",
  "warning-soft": "bg-amber-300 text-on-sky hover:bg-amber-200",
  danger: "bg-wrong text-rose-300 hover:bg-rose-400 hover:text-on-sky",
};

const SIZE: Record<Size, string> = {
  sm: "min-h-11 px-3.5 text-sm gap-1.5",
  md: "min-h-11 px-4 text-sm gap-2",
  lg: "min-h-[54px] px-7 text-[18px] gap-2",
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
        "inline-flex items-center justify-center rounded-[10px] font-semibold transition-colors",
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

export type PanelTone = "default" | "raised" | "success" | "danger";

const PANEL_TONE: Record<PanelTone, string> = {
  default: "bg-slate-900",
  raised: "bg-slate-900",
  success: "bg-right",
  danger: "bg-wrong",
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
    <Tag className={cx("rounded-[14px] p-4 md:p-6", PANEL_TONE[tone], className)} {...rest}>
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
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        className ?? "bg-slate-800 text-slate-300",
      )}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-[26px] min-w-[26px] place-items-center rounded-[5px] bg-slate-800 px-1.5 font-sans text-xs font-semibold text-slate-400">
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
      className="flex flex-wrap items-center gap-3 rounded-[10px] bg-wrong px-4 py-3 text-sm text-rose-300"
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

export function StageDots({ stage }: { stage: MasteryStage }) {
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
            "h-3 w-6 rounded-[3px]",
            s <= stage ? STAGE_META[stage].bar : "bg-slate-800",
          )}
        />
      ))}
    </div>
  );
}

export function ConfidencePicker({
  value,
  onChange,
  disabled,
}: {
  value: ConfidenceLevel | null;
  onChange: (value: ConfidenceLevel) => void;
  disabled?: boolean;
}) {
  const levels: ConfidenceLevel[] = ["guess", "unsure", "solid"];
  return (
    <fieldset
      className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 text-base text-slate-400"
      disabled={disabled}
    >
      <legend className="contents">Before you answer, how sure are you?</legend>
      <div className="flex rounded-[10px] bg-slate-900 p-1 max-md:w-full">
        {levels.map((level) => {
          const meta = CONFIDENCE_META[level];
          const active = value === level;
          return (
            <button
              key={level}
              type="button"
              aria-pressed={active}
              aria-keyshortcuts={meta.key}
              title={`Key ${meta.key}`}
              onClick={() => onChange(level)}
              className={cx(
                "min-h-11 rounded-[7px] px-[18px] font-semibold transition-colors max-md:flex-1 max-md:px-0",
                active ? "bg-slate-800 text-slate-100" : "text-slate-400 hover:text-slate-100",
              )}
            >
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
        "flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] transition-colors",
        listening
          ? "bg-rose-400 text-on-sky motion-safe:animate-pulse"
          : "bg-slate-800 text-slate-300 hover:bg-slate-700",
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
            "min-h-40 w-full flex-1 resize-y rounded-[14px] border-2 border-transparent bg-slate-900 p-4 text-[18px] leading-normal text-slate-100",
            "placeholder:text-faint focus:border-sky-400 focus:outline-none",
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
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-4 py-6">
      <h2 className="max-w-[21em] text-[clamp(29px,3.4vw,46px)] leading-[1.08] font-bold tracking-[-0.03em] text-balance">
        {title}
      </h2>
      {children ? (
        <div className="max-w-[34em] text-[18px] leading-normal text-pretty text-slate-400">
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
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div>
        <h1 className="text-[clamp(29px,3vw,42px)] leading-[1.08] font-bold tracking-[-0.03em] text-balance">
          {title}
        </h1>
        {subtitle ? <p className="mt-2 text-base text-slate-400">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
