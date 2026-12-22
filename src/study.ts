import type {
  AnswerBreakdown,
  CardFormat,
  ConfidenceLevel,
  FollowUpRequest,
  GradeResult,
  MasteryStage,
  NextCardResponse,
  StudyCard,
  SubmitAnswerRequest,
} from "../shared/types.ts";
import { type CardSpec, explainObjective, gradeObjective, type ObjectiveKey } from "./cards.ts";
import { requireConcept } from "./catalog.ts";
import type { AppContext } from "./context.ts";
import { isStudyCardFreeText } from "./gemini.ts";
import {
  type ActiveCard,
  type CardStatus,
  type ConceptState,
  countCardsForConcept,
  countIntroducedSince,
  countReviewsSince,
  deleteBufferedForConcept,
  findReusableCard,
  getActiveCard,
  getConceptState,
  insertActiveCard,
  insertReview,
  listConceptStates,
  listConfusions,
  misconceptionHistory,
  readSettings,
  recordConfusion,
  resolveConfusion,
  setCardStatus,
  upsertConceptState,
} from "./repo.ts";
import {
  computeReview,
  FOLLOW_UP_MIN_SCORE,
  formatForStage,
  newConceptAllowance,
  orderNewConcepts,
  PASS_SCORE,
  reviewAllowance,
} from "./scheduler.ts";
import { HttpError, newId, startOfUtcDay } from "./util.ts";

export interface QueueInfo {
  queue: string[];
  dueIds: string[];
  newIds: string[];
  dueCount: number;
  newCount: number;
}

export function selectQueue(ctx: AppContext): QueueInfo {
  const now = ctx.now();
  const settings = readSettings(ctx.db);
  const dayStart = startOfUtcDay(now).toISOString();
  const states = listConceptStates(ctx.db).filter((s) => ctx.catalog.byId.has(s.conceptId));
  const nowIso = now.toISOString();
  const due = states.filter((s) => s.dueAt <= nowIso).map((s) => s.conceptId);
  const dueIds = due.slice(
    0,
    reviewAllowance(settings.dailyReviewLimit, countReviewsSince(ctx.db, dayStart)),
  );
  const allowance = newConceptAllowance(
    settings.dailyNewConcepts,
    countIntroducedSince(ctx.db, dayStart),
  );
  const started = new Set(states.map((s) => s.conceptId));
  const newIds = orderNewConcepts(ctx.catalog, started, allowance);
  return {
    queue: [...dueIds, ...newIds],
    dueIds,
    newIds,
    dueCount: due.length,
    newCount: newIds.length,
  };
}

export interface GenerateParams {
  conceptId: string;
  stage: MasteryStage;
  isProveIt: boolean;
  isConfusionDrill: boolean;
  focusConceptIds: string[];
  status: CardStatus;
  format?: CardFormat;
}

export async function generateAndStore(ctx: AppContext, p: GenerateParams): Promise<StudyCard> {
  const nonce = countCardsForConcept(ctx.db, p.conceptId);
  const state = getConceptState(ctx.db, p.conceptId);
  const settings = readSettings(ctx.db);
  const spec: CardSpec = {
    cardId: newId(),
    conceptId: p.conceptId,
    format: p.format ?? formatForStage(p.stage, nonce + (state?.reviewCount ?? 0)),
    stage: p.stage,
    isProveIt: p.isProveIt,
    isConfusionDrill: p.isConfusionDrill,
    nonce,
    focusConceptIds: p.focusConceptIds,
    misconceptions: misconceptionHistory(ctx.db, p.conceptId),
    locale: settings.locale,
  };
  const generated = await ctx.ai.generateCard(spec);
  insertActiveCard(ctx.db, generated.card, generated.answerKey, p.status, ctx.now().toISOString());
  return generated.card;
}

async function obtainCard(ctx: AppContext, conceptId: string): Promise<StudyCard> {
  await ctx.prefetch.pending(conceptId)?.catch(() => undefined);
  const stage = getConceptState(ctx.db, conceptId)?.stage ?? 1;
  const reusable = findReusableCard(ctx.db, conceptId, stage, ["served", "buffered"]);
  if (reusable) {
    if (reusable.status === "buffered") {
      setCardStatus(ctx.db, reusable.id, "served");
    }
    return reusable.card;
  }
  return generateAndStore(ctx, {
    conceptId,
    stage,
    isProveIt: false,
    isConfusionDrill: false,
    focusConceptIds: [],
    status: "served",
  });
}

export async function nextCard(
  ctx: AppContext,
  opts: { mode: "normal" | "confusion"; conceptId?: string | undefined },
): Promise<NextCardResponse> {
  const info = selectQueue(ctx);
  let card: StudyCard | null = null;
  if (opts.mode === "confusion") {
    const edges = listConfusions(ctx.db, true).filter(
      (e) => ctx.catalog.byId.has(e.conceptId) && ctx.catalog.byId.has(e.confusedWithConceptId),
    );
    const edge = opts.conceptId
      ? edges.find(
          (e) => e.conceptId === opts.conceptId || e.confusedWithConceptId === opts.conceptId,
        )
      : edges[0];
    if (edge) {
      card = await generateAndStore(ctx, {
        conceptId: edge.conceptId,
        stage: getConceptState(ctx.db, edge.conceptId)?.stage ?? 1,
        isProveIt: false,
        isConfusionDrill: true,
        focusConceptIds: [edge.confusedWithConceptId],
        status: "served",
        format: "contrast_drill",
      });
    }
  } else {
    const target = opts.conceptId ? requireConcept(ctx.catalog, opts.conceptId).id : info.queue[0];
    if (target) {
      card = await obtainCard(ctx, target);
    }
  }
  ctx.prefetch.schedule();
  return { card, dueCount: info.dueCount, newCount: info.newCount };
}

export async function proveIt(ctx: AppContext, conceptId: string): Promise<StudyCard> {
  const concept = requireConcept(ctx.catalog, conceptId);
  return generateAndStore(ctx, {
    conceptId: concept.id,
    stage: 4,
    isProveIt: true,
    isConfusionDrill: false,
    focusConceptIds: [],
    status: "served",
    format: "adversarial_trap",
  });
}

interface Outcome {
  correct: boolean;
  score: number;
  confidence: ConfidenceLevel;
  isProveIt: boolean;
  assisted: boolean;
  feedback: string;
  misconceptionTag: string | null;
  confusedWithConceptId: string | null;
  elapsedMs: number;
  status: CardStatus;
  breakdown: AnswerBreakdown | null;
}

function confusionPartner(card: StudyCard): string | null {
  if (card.format !== "contrast_drill") {
    return null;
  }
  return card.choices.find((c) => c.conceptId !== card.conceptId)?.conceptId ?? null;
}

function finalizeReview(ctx: AppContext, row: ActiveCard, outcome: Outcome): GradeResult {
  const now = ctx.now();
  const nowIso = now.toISOString();
  const settings = readSettings(ctx.db);
  const concept = requireConcept(ctx.catalog, row.conceptId);
  const state = getConceptState(ctx.db, row.conceptId);
  const comp = computeReview({
    current: state,
    correct: outcome.correct,
    confidence:
      (outcome.assisted || row.isConfusionDrill) &&
      outcome.correct &&
      outcome.confidence === "solid"
        ? "unsure"
        : outcome.confidence,
    isProveIt: outcome.isProveIt,
    desiredRetention: settings.desiredRetention,
    now,
  });
  const next: ConceptState = {
    conceptId: row.conceptId,
    stage: comp.newStage,
    fsrs: comp.fsrs,
    dueAt: comp.dueAt.toISOString(),
    lastReviewedAt: nowIso,
    reviewCount: (state?.reviewCount ?? 0) + 1,
    lapseCount: (state?.lapseCount ?? 0) + (outcome.correct ? 0 : 1),
    lastConfidence: outcome.confidence,
    origin: state?.origin ?? (row.isProveIt ? "prove_it" : "study"),
    createdAt: state?.createdAt ?? nowIso,
  };
  const confused =
    outcome.confusedWithConceptId && outcome.confusedWithConceptId !== row.conceptId
      ? outcome.confusedWithConceptId
      : null;
  ctx.db.transaction(() => {
    upsertConceptState(ctx.db, next);
    insertReview(ctx.db, {
      conceptId: row.conceptId,
      cardId: row.id,
      stage: comp.newStage,
      format: row.format,
      confidence: outcome.confidence,
      correct: outcome.correct,
      score: outcome.score,
      misconceptionTag: outcome.misconceptionTag,
      elapsedMs: outcome.elapsedMs,
      createdAt: nowIso,
    });
    if (!outcome.correct && confused) {
      recordConfusion(ctx.db, row.conceptId, confused, nowIso);
    }
    const partner = row.isConfusionDrill ? confusionPartner(row.card) : null;
    if (outcome.correct && partner) {
      resolveConfusion(ctx.db, row.conceptId, partner);
    }
    setCardStatus(ctx.db, row.id, outcome.status);
    deleteBufferedForConcept(ctx.db, row.conceptId);
  })();
  ctx.prefetch.schedule();
  return {
    cardId: row.id,
    conceptId: row.conceptId,
    correct: outcome.correct,
    score: outcome.score,
    feedback: outcome.feedback,
    needsFollowUp: false,
    followUpPrompt: null,
    misconceptionTag: outcome.misconceptionTag,
    confusedWithConceptId: confused,
    previousStage: comp.previousStage,
    newStage: comp.newStage,
    nextDueAt: next.dueAt,
    intervalDays: comp.intervalDays,
    conceptLearnUrl: concept.learnUrl,
    breakdown: outcome.breakdown,
  };
}

function loadCard(ctx: AppContext, cardId: string): ActiveCard {
  const row = getActiveCard(ctx.db, cardId);
  if (!row) {
    throw new HttpError(404, `Unknown card: ${cardId}`);
  }
  return row;
}

export async function submitAnswer(
  ctx: AppContext,
  req: SubmitAnswerRequest,
): Promise<GradeResult> {
  const row = loadCard(ctx, req.cardId);
  if (row.status !== "served") {
    throw new HttpError(409, "This card is not awaiting an answer");
  }
  if (req.answer.format !== row.format) {
    throw new HttpError(400, `Answer format ${req.answer.format} does not match ${row.format}`);
  }
  const concept = requireConcept(ctx.catalog, row.conceptId);
  const settings = readSettings(ctx.db);
  const card = row.card;
  const answer = req.answer;
  if (
    isStudyCardFreeText(card) &&
    (answer.format === "mental_model" || answer.format === "adversarial_trap")
  ) {
    if (row.answerKey.format !== "mental_model" && row.answerKey.format !== "adversarial_trap") {
      throw new HttpError(500, "Corrupted answer key");
    }
    const grade = await ctx.ai.gradeFreeText({
      concept,
      card,
      answerKey: row.answerKey,
      text: answer.text,
      locale: settings.locale,
    });
    const partial = grade.score >= FOLLOW_UP_MIN_SCORE && grade.score < PASS_SCORE;
    if (partial && grade.followUpPrompt) {
      setCardStatus(ctx.db, row.id, "graded", {
        confidence: req.confidence,
        score: grade.score,
        text: answer.text,
        elapsedMs: req.elapsedMs,
        followUpPrompt: grade.followUpPrompt,
        misconceptionTag: grade.misconceptionTag,
        confusedWithConceptId: grade.confusedWithConceptId,
      });
      const state = getConceptState(ctx.db, row.conceptId);
      const stage = state?.stage ?? 1;
      return {
        cardId: row.id,
        conceptId: row.conceptId,
        correct: false,
        score: grade.score,
        feedback: grade.feedback,
        needsFollowUp: true,
        followUpPrompt: grade.followUpPrompt,
        misconceptionTag: grade.misconceptionTag,
        confusedWithConceptId: grade.confusedWithConceptId,
        previousStage: stage,
        newStage: stage,
        nextDueAt: state?.dueAt ?? ctx.now().toISOString(),
        intervalDays: 0,
        conceptLearnUrl: concept.learnUrl,
        breakdown: null,
      };
    }
    return finalizeReview(ctx, row, {
      correct: grade.score >= PASS_SCORE,
      score: grade.score,
      confidence: req.confidence,
      isProveIt: row.isProveIt,
      assisted: false,
      feedback: grade.feedback,
      misconceptionTag: grade.misconceptionTag,
      confusedWithConceptId: grade.confusedWithConceptId,
      elapsedMs: req.elapsedMs,
      status: "graded",
      breakdown: null,
    });
  }
  if (row.answerKey.format === "mental_model" || row.answerKey.format === "adversarial_trap") {
    throw new HttpError(500, "Corrupted answer key");
  }
  const key: ObjectiveKey = row.answerKey;
  const grade = gradeObjective(ctx.catalog, card, key, answer);
  return finalizeReview(ctx, row, {
    correct: grade.correct,
    score: grade.score,
    confidence: req.confidence,
    isProveIt: row.isProveIt,
    assisted: false,
    feedback: grade.feedback,
    misconceptionTag: grade.misconceptionTag,
    confusedWithConceptId: grade.confusedWithConceptId,
    elapsedMs: req.elapsedMs,
    status: "graded",
    breakdown: explainObjective(ctx.catalog, card, key),
  });
}

export async function submitFollowUp(ctx: AppContext, req: FollowUpRequest): Promise<GradeResult> {
  const row = loadCard(ctx, req.cardId);
  const pending = row.response;
  if (row.status !== "graded" || !pending) {
    throw new HttpError(409, "No follow-up is pending for this card");
  }
  if (!isStudyCardFreeText(row.card)) {
    throw new HttpError(409, "Follow-ups only apply to free-text cards");
  }
  if (row.answerKey.format !== "mental_model" && row.answerKey.format !== "adversarial_trap") {
    throw new HttpError(500, "Corrupted answer key");
  }
  const concept = requireConcept(ctx.catalog, row.conceptId);
  const settings = readSettings(ctx.db);
  const grade = await ctx.ai.gradeFollowUp({
    concept,
    card: row.card,
    answerKey: row.answerKey,
    text: pending.text,
    locale: settings.locale,
    followUpPrompt: pending.followUpPrompt,
    followUpText: req.text,
    previousScore: pending.score,
  });
  const repaired = grade.score >= PASS_SCORE;
  return finalizeReview(ctx, row, {
    correct: repaired,
    score: grade.score,
    confidence: pending.confidence,
    isProveIt: false,
    assisted: true,
    feedback: grade.feedback,
    misconceptionTag: grade.misconceptionTag ?? pending.misconceptionTag,
    confusedWithConceptId: grade.confusedWithConceptId ?? pending.confusedWithConceptId,
    elapsedMs: pending.elapsedMs,
    status: "followup_done",
    breakdown: null,
  });
}
