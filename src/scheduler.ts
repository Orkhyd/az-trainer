import { type Card, createEmptyCard, type FSRS, fsrs, type Grade, Rating, State } from "ts-fsrs";
import type {
  CardFormat,
  ConfidenceLevel,
  DomainId,
  MasteryStage,
  PacingState,
  PacingStatus,
} from "../shared/types.ts";
import { type Catalog, domainWeight } from "./catalog.ts";
import type { ConceptState } from "./repo.ts";
import { addMs, clamp, DAY_MS, dayKey, MINUTE_MS, round, startOfUtcDay } from "./util.ts";

export { Rating };

export const STAGE_FORMATS: Record<MasteryStage, readonly CardFormat[]> = {
  1: ["mental_model"],
  2: ["contrast_drill"],
  3: ["exam_mcq", "yes_no_triplet"],
  4: ["adversarial_trap"],
};

export const RELAPSE_DELAY_MS = 10 * MINUTE_MS;
export const PROVE_IT_MIN_STABILITY_DAYS = 10;
export const PASS_SCORE = 0.85;
export const FOLLOW_UP_MIN_SCORE = 0.4;

export function formatForStage(stage: MasteryStage, variant: number): CardFormat {
  const formats = STAGE_FORMATS[stage];
  return formats[Math.abs(variant) % formats.length] ?? "mental_model";
}

const schedulers = new Map<string, FSRS>();

export function getScheduler(retention: number, shortTerm = true): FSRS {
  const r = round(clamp(retention, 0.7, 0.99), 3);
  const key = `${r}:${shortTerm}`;
  let scheduler = schedulers.get(key);
  if (!scheduler) {
    scheduler = fsrs({ request_retention: r, enable_short_term: shortTerm, enable_fuzz: false });
    schedulers.set(key, scheduler);
  }
  return scheduler;
}

export interface ReviewInput {
  current: ConceptState | null;
  correct: boolean;
  confidence: ConfidenceLevel;
  isProveIt: boolean;
  desiredRetention: number;
  now: Date;
}

export interface ReviewComputation {
  previousStage: MasteryStage;
  newStage: MasteryStage;
  rating: Grade;
  fsrs: Card;
  dueAt: Date;
  intervalDays: number;
  lapsed: boolean;
}

function stageUp(stage: MasteryStage): MasteryStage {
  return Math.min(4, stage + 1) as MasteryStage;
}

function stageDown(stage: MasteryStage): MasteryStage {
  return Math.max(1, stage - 1) as MasteryStage;
}

export function computeReview(input: ReviewInput): ReviewComputation {
  const { current, correct, confidence, isProveIt, desiredRetention, now } = input;
  const previousStage: MasteryStage = current?.stage ?? 1;
  const card = current?.fsrs ?? createEmptyCard(now);
  let newStage = previousStage;
  let rating: Grade;
  let shortTerm = true;
  let lapsed = false;

  if (isProveIt && correct) {
    newStage = Math.max(3, previousStage) as MasteryStage;
    rating = Rating.Good;
    shortTerm = false;
  } else if (correct && confidence === "solid") {
    newStage = stageUp(previousStage);
    rating = previousStage === 4 ? Rating.Easy : Rating.Good;
  } else if (correct) {
    rating = Rating.Hard;
  } else if (confidence === "solid") {
    newStage = stageDown(previousStage);
    rating = Rating.Again;
    lapsed = true;
  } else {
    rating = Rating.Again;
  }

  const result = getScheduler(desiredRetention, shortTerm).next(card, now, rating);
  const next: Card = { ...result.card };

  if (isProveIt && correct) {
    if (next.stability < PROVE_IT_MIN_STABILITY_DAYS) {
      next.stability = PROVE_IT_MIN_STABILITY_DAYS;
    }
    const days = Math.max(next.scheduled_days, Math.round(next.stability));
    next.scheduled_days = days;
    next.state = State.Review;
    next.due = addMs(now, days * DAY_MS);
  } else if (lapsed) {
    next.due = addMs(now, RELAPSE_DELAY_MS);
  }

  return {
    previousStage,
    newStage,
    rating,
    fsrs: next,
    dueAt: next.due,
    intervalDays: round((next.due.getTime() - now.getTime()) / DAY_MS, 3),
    lapsed,
  };
}

export function seedFromCalibration(
  correct: boolean,
  confidence: ConfidenceLevel,
  desiredRetention: number,
  now: Date,
): ReviewComputation {
  const stage: MasteryStage = correct ? (confidence === "solid" ? 3 : 2) : 1;
  const rating: Grade = correct
    ? confidence === "solid"
      ? Rating.Good
      : Rating.Hard
    : Rating.Again;
  const result = getScheduler(desiredRetention, stage < 3).next(createEmptyCard(now), now, rating);
  return {
    previousStage: 1,
    newStage: stage,
    rating,
    fsrs: result.card,
    dueAt: result.card.due,
    intervalDays: round((result.card.due.getTime() - now.getTime()) / DAY_MS, 3),
    lapsed: false,
  };
}

export function retrievability(state: ConceptState, desiredRetention: number, now: Date): number {
  if (state.fsrs.state === State.New) {
    return 0;
  }
  const r = getScheduler(desiredRetention).retrievability(state.fsrs, now);
  return Number.isFinite(r) ? clamp(r, 0, 1) : 0;
}

const STAGE_VALUE: Record<MasteryStage, number> = { 1: 0.1, 2: 0.35, 3: 0.75, 4: 1 };

export function conceptReadiness(
  state: ConceptState | undefined,
  desiredRetention: number,
  now: Date,
): number {
  if (!state || state.reviewCount === 0) {
    return 0;
  }
  const r = retrievability(state, desiredRetention, now);
  return STAGE_VALUE[state.stage] * (0.5 + 0.5 * r);
}

export function readinessScore(
  catalog: Catalog,
  states: Map<string, ConceptState>,
  desiredRetention: number,
  now: Date,
): number {
  let weighted = 0;
  let weightSum = 0;
  for (const domain of catalog.domains) {
    const concepts = catalog.concepts.filter((c) => c.domainId === domain.id);
    if (concepts.length === 0) {
      continue;
    }
    const w = domainWeight(domain);
    const avg =
      concepts.reduce((s, c) => s + conceptReadiness(states.get(c.id), desiredRetention, now), 0) /
      concepts.length;
    weighted += w * avg;
    weightSum += w;
  }
  return weightSum === 0 ? 0 : Math.round(clamp((100 * weighted) / weightSum, 0, 100));
}

export interface PacingInput {
  examDate: string | null;
  conceptsTotal: number;
  conceptsMastered: number;
  masteredLast14Days: number;
  firstReviewAt: string | null;
  reviewDays: readonly string[];
  now: Date;
}

export const PACING_WINDOW_DAYS = 14;

export function computeStreak(days: readonly string[], now: Date): number {
  const set = new Set(days);
  let cursor = startOfUtcDay(now);
  if (!set.has(dayKey(cursor))) {
    cursor = addMs(cursor, -DAY_MS);
  }
  let streak = 0;
  while (set.has(dayKey(cursor))) {
    streak += 1;
    cursor = addMs(cursor, -DAY_MS);
  }
  return streak;
}

export function computePacing(input: PacingInput): PacingStatus {
  const { examDate, conceptsTotal, conceptsMastered, now } = input;
  const activeDays = input.firstReviewAt
    ? clamp(
        Math.ceil((now.getTime() - new Date(input.firstReviewAt).getTime()) / DAY_MS),
        1,
        PACING_WINDOW_DAYS,
      )
    : PACING_WINDOW_DAYS;
  const actualPerDay = round(input.masteredLast14Days / activeDays, 2);
  const streakDays = computeStreak(input.reviewDays, now);
  const base = {
    conceptsMastered,
    conceptsTotal,
    actualPerDay,
    streakDays,
  };
  const exam = examDate ? new Date(examDate) : null;
  if (!exam || Number.isNaN(exam.getTime())) {
    return {
      ...base,
      state: "no_target",
      examDate: null,
      daysRemaining: null,
      requiredPerDay: null,
    };
  }
  const daysRemaining = Math.max(0, Math.ceil((exam.getTime() - now.getTime()) / DAY_MS));
  const remaining = Math.max(0, conceptsTotal - conceptsMastered);
  const requiredPerDay = round(remaining / Math.max(1, daysRemaining), 2);
  let state: PacingState;
  if (remaining === 0) {
    state = "ahead";
  } else if (actualPerDay >= requiredPerDay * 1.15) {
    state = "ahead";
  } else if (actualPerDay >= requiredPerDay * 0.85) {
    state = "on_track";
  } else {
    state = "behind";
  }
  return {
    ...base,
    state,
    examDate: exam.toISOString(),
    daysRemaining,
    requiredPerDay,
  };
}

export function newConceptAllowance(dailyNewConcepts: number, introducedToday: number): number {
  return Math.max(0, Math.floor(dailyNewConcepts) - introducedToday);
}

export function reviewAllowance(dailyReviewLimit: number, reviewsToday: number): number {
  return Math.max(0, Math.floor(dailyReviewLimit) - reviewsToday);
}

export function orderNewConcepts(
  catalog: Catalog,
  startedIds: ReadonlySet<string>,
  limit: number,
): string[] {
  const perDomain = new Map<DomainId, string[]>();
  const counts = new Map<DomainId, number>();
  for (const d of catalog.domains) {
    perDomain.set(d.id, []);
    counts.set(d.id, 0);
  }
  for (const c of catalog.concepts) {
    if (startedIds.has(c.id)) {
      counts.set(c.domainId, (counts.get(c.domainId) ?? 0) + 1);
    } else {
      perDomain.get(c.domainId)?.push(c.id);
    }
  }
  const out: string[] = [];
  while (out.length < limit) {
    let best: DomainId | null = null;
    let bestRatio = Number.POSITIVE_INFINITY;
    for (const d of catalog.domains) {
      if ((perDomain.get(d.id)?.length ?? 0) === 0) {
        continue;
      }
      const ratio = (counts.get(d.id) ?? 0) / Math.max(1, domainWeight(d));
      if (ratio < bestRatio) {
        bestRatio = ratio;
        best = d.id;
      }
    }
    if (!best) {
      break;
    }
    const next = perDomain.get(best)?.shift();
    if (!next) {
      break;
    }
    out.push(next);
    counts.set(best, (counts.get(best) ?? 0) + 1);
  }
  return out;
}
