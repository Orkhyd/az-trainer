import type {
  ConfidenceLevel,
  DomainId,
  MasteryStage,
  PacingState,
} from "../../../shared/types.ts";

export const DOMAIN_META: Record<DomainId, { short: string; label: string; weight: string }> = {
  "cloud-concepts": { short: "Cloud Concepts", label: "Describe cloud concepts", weight: "25–30%" },
  "architecture-services": {
    short: "Architecture & Services",
    label: "Describe Azure architecture and services",
    weight: "35–40%",
  },
  "management-governance": {
    short: "Management & Governance",
    label: "Describe Azure management and governance",
    weight: "30–35%",
  },
};

export const DOMAIN_ACCENT: Record<DomainId, string> = {
  "cloud-concepts": "text-sky-300 border-sky-500/40 bg-sky-500/10",
  "architecture-services": "text-violet-300 border-violet-500/40 bg-violet-500/10",
  "management-governance": "text-teal-300 border-teal-500/40 bg-teal-500/10",
};

export const STAGE_META: Record<
  MasteryStage,
  { name: string; short: string; cell: string; text: string; bar: string }
> = {
  1: {
    name: "Mental model",
    short: "S1",
    cell: "bg-slate-700/70 hover:bg-slate-600 border-slate-600",
    text: "text-slate-300",
    bar: "bg-slate-400",
  },
  2: {
    name: "Contrast",
    short: "S2",
    cell: "bg-amber-500/35 hover:bg-amber-500/50 border-amber-500/50",
    text: "text-amber-300",
    bar: "bg-amber-400",
  },
  3: {
    name: "Exam-ready",
    short: "S3",
    cell: "bg-sky-500/40 hover:bg-sky-500/60 border-sky-400/60",
    text: "text-sky-300",
    bar: "bg-sky-400",
  },
  4: {
    name: "Mastered",
    short: "S4",
    cell: "bg-emerald-500/50 hover:bg-emerald-500/70 border-emerald-400/70",
    text: "text-emerald-300",
    bar: "bg-emerald-400",
  },
};

export const CONFIDENCE_META: Record<
  ConfidenceLevel,
  { label: string; key: string; tone: string }
> = {
  guess: { label: "Guess", key: "1", tone: "rose" },
  unsure: { label: "Unsure", key: "2", tone: "amber" },
  solid: { label: "Solid", key: "3", tone: "emerald" },
};

export const PACING_META: Record<PacingState, { label: string; tone: string }> = {
  ahead: { label: "Ahead", tone: "text-emerald-300 bg-emerald-500/10 border-emerald-500/40" },
  on_track: { label: "On track", tone: "text-sky-300 bg-sky-500/10 border-sky-500/40" },
  behind: { label: "Behind", tone: "text-amber-300 bg-amber-500/10 border-amber-500/40" },
  no_target: { label: "No exam date", tone: "text-slate-300 bg-slate-500/10 border-slate-500/40" },
};

export function pct(ratio: number, digits = 0): string {
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function readinessPct(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function formatDate(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return "—";
  }
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return "—";
  }
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function relativeDue(iso: string | null, now = Date.now()): string {
  if (!iso) {
    return "Not started";
  }
  const diff = new Date(iso).getTime() - now;
  if (Number.isNaN(diff)) {
    return "—";
  }
  if (diff <= 0) {
    return "Due now";
  }
  const hours = diff / 3_600_000;
  if (hours < 1) {
    return `in ${Math.max(1, Math.round(diff / 60_000))} min`;
  }
  if (hours < 24) {
    return `in ${Math.round(hours)} h`;
  }
  return `in ${Math.round(hours / 24)} d`;
}

export function formatInterval(days: number): string {
  if (days < 1 / 24) {
    return `${Math.max(1, Math.round(days * 1440))} min`;
  }
  if (days < 1) {
    return `${Math.round(days * 24)} h`;
  }
  if (days < 60) {
    const rounded = Math.round(days * 10) / 10;
    return `${rounded} day${rounded === 1 ? "" : "s"}`;
  }
  return `${Math.round(days / 30)} months`;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function humanizeId(id: string): string {
  return id
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
