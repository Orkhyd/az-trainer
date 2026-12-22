import type {
  ConceptProgressItem,
  ConfidenceLevel,
  DomainId,
  GradeResult,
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

export const STAGE_META: Record<
  MasteryStage,
  { name: string; short: string; cell: string; map: string; text: string; bar: string }
> = {
  1: {
    name: "Mental model",
    short: "S1",
    cell: "bg-slate-800 hover:bg-slate-700",
    map: "bg-slate-700",
    text: "text-slate-300",
    bar: "bg-slate-600",
  },
  2: {
    name: "Contrast",
    short: "S2",
    cell: "bg-recall hover:brightness-125",
    map: "bg-recall",
    text: "text-sky-200",
    bar: "bg-recall",
  },
  3: {
    name: "Exam-ready",
    short: "S3",
    cell: "bg-sky-400 hover:bg-sky-300",
    map: "bg-sky-400",
    text: "text-sky-300",
    bar: "bg-sky-400",
  },
  4: {
    name: "Mastered",
    short: "S4",
    cell: "bg-emerald-400 hover:bg-emerald-300",
    map: "bg-emerald-400",
    text: "text-emerald-300",
    bar: "bg-emerald-400",
  },
};

export const CONFIDENCE_META: Record<ConfidenceLevel, { label: string; key: string }> = {
  guess: { label: "Guessing", key: "1" },
  unsure: { label: "Fairly", key: "2" },
  solid: { label: "Certain", key: "3" },
};

export const PACING_META: Record<PacingState, { label: string; tone: string }> = {
  ahead: { label: "Ahead", tone: "text-emerald-300 bg-emerald-500/10 border-emerald-500/40" },
  on_track: { label: "On track", tone: "text-sky-300 bg-sky-500/10 border-sky-500/40" },
  behind: { label: "Behind", tone: "text-amber-300 bg-amber-500/10 border-amber-500/40" },
  no_target: { label: "No exam date", tone: "text-slate-300 bg-slate-500/10 border-slate-500/40" },
};

export function isSolid(concept: Pick<ConceptProgressItem, "stage">): boolean {
  return concept.stage >= 3;
}

export function isDue(concept: Pick<ConceptProgressItem, "dueAt">, now: number): boolean {
  return concept.dueAt !== null && new Date(concept.dueAt).getTime() <= now;
}

export function topicOf(objective: string): string {
  const topic = objective.replace(/^describe\s+(?:the\s+)?/i, "").trim();
  return topic.charAt(0).toUpperCase() + topic.slice(1);
}

export function whyNow(concept: ConceptProgressItem | undefined, now = Date.now()): string | null {
  if (!concept) {
    return null;
  }
  if (concept.reviewCount === 0 || !concept.lastReviewedAt) {
    return "New to you";
  }
  const days = Math.floor((now - new Date(concept.lastReviewedAt).getTime()) / 86_400_000);
  const seen =
    days <= 0
      ? "Last seen today"
      : days === 1
        ? "Last seen yesterday"
        : `Last seen ${days} days ago`;
  if (concept.lapseCount === 0) {
    return seen;
  }
  return `${seen}, missed ${concept.lapseCount === 1 ? "once" : `${concept.lapseCount} times`}`;
}

export function comesBack(result: GradeResult, confidence: ConfidenceLevel): string {
  const wait = formatInterval(result.intervalDays);
  if (!result.correct) {
    return confidence === "solid"
      ? `You were certain, so this one comes back in ${wait}.`
      : `Not this time. It comes back in ${wait}.`;
  }
  if (result.newStage > result.previousStage) {
    return `Right. That moves it up to ${STAGE_META[result.newStage].name.toLowerCase()}. Back in ${wait}.`;
  }
  if (confidence === "guess") {
    return `Right, but you were guessing. Back in ${wait}.`;
  }
  return confidence === "unsure" && result.newStage < 4
    ? `Right. Back in ${wait}. Say Certain next time to move it up.`
    : `Right. Back in ${wait}.`;
}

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
    const minutes = Math.max(1, Math.round(days * 1440));
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  if (days < 1) {
    const hours = Math.round(days * 24);
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  if (days < 60) {
    const rounded = Math.round(days);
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
