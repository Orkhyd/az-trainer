import type {
  CalibrationDomainScore,
  CalibrationProbe,
  CalibrationStartResponse,
  CalibrationSubmitRequest,
  CalibrationSummary,
  CardAnswer,
  CardFormat,
  ConfidenceLevel,
  DomainId,
  ExamMcqCard,
  MasteryStage,
  MockExamQuestion,
  MockExamResult,
  MockExamStartResponse,
  MockExamSubmitRequest,
  SyllabusConcept,
  YesNoTripletCard,
} from "../shared/types.ts";
import {
  generateLocalCard,
  gradeObjective,
  type ObjectiveGrade,
  type ObjectiveKey,
} from "./cards.ts";
import { allocateByWeight, type Catalog } from "./catalog.ts";
import type { AppContext } from "./context.ts";
import {
  getConceptState,
  insertReview,
  readSettings,
  recordConfusion,
  upsertConceptState,
  writeSettings,
} from "./repo.ts";
import { computeReview, seedFromCalibration } from "./scheduler.ts";
import { createRng, HttpError, newId, round, shuffle } from "./util.ts";

export const CALIBRATION_PROBES = 18;
export const MOCK_QUESTIONS = 40;
export const MOCK_DURATION_MINUTES = 45;
export const MOCK_PASS_SCORE = 700;

type ExamCard = ExamMcqCard | YesNoTripletCard;
type ExamAnswer = Extract<CardAnswer, { format: "exam_mcq" | "yes_no_triplet" }>;

interface PlannedItem {
  id: string;
  concept: SyllabusConcept;
  card: ExamCard;
  key: ObjectiveKey;
}

function planItems(
  catalog: Catalog,
  total: number,
  seed: string,
  formatFor: (index: number) => CardFormat,
  locale: "fr" | "en",
): PlannedItem[] {
  const rng = createRng(seed);
  const available = new Map<DomainId, number>();
  for (const c of catalog.concepts) {
    available.set(c.domainId, (available.get(c.domainId) ?? 0) + 1);
  }
  const allocation = allocateByWeight(catalog, total, available);
  const chosen: SyllabusConcept[] = [];
  for (const domain of catalog.domains) {
    const pool = shuffle(
      catalog.concepts.filter((c) => c.domainId === domain.id),
      rng,
    );
    chosen.push(...pool.slice(0, allocation.get(domain.id) ?? 0));
  }
  return shuffle(chosen, rng).map((concept, index) => {
    const id = newId();
    const generated = generateLocalCard(catalog, {
      cardId: id,
      conceptId: concept.id,
      format: formatFor(index),
      stage: 3,
      isProveIt: false,
      isConfusionDrill: false,
      nonce: Math.floor(rng() * 1000),
      focusConceptIds: [],
      misconceptions: [],
      locale,
    });
    if (generated.card.format !== "exam_mcq" && generated.card.format !== "yes_no_triplet") {
      throw new Error("Assessment items must be exam questions");
    }
    return { id, concept, card: generated.card, key: generated.answerKey as ObjectiveKey };
  });
}

function domainScores(
  catalog: Catalog,
  results: Array<{ domainId: DomainId; correct: boolean }>,
): CalibrationDomainScore[] {
  return catalog.domains.map((d) => {
    const items = results.filter((r) => r.domainId === d.id);
    const correct = items.filter((r) => r.correct).length;
    return {
      domainId: d.id,
      correct,
      total: items.length,
      ratio: items.length === 0 ? 0 : round(correct / items.length, 3),
    };
  });
}

function gradeExamItem(
  catalog: Catalog,
  card: ExamCard,
  key: ObjectiveKey,
  answer: ExamAnswer | undefined,
): ObjectiveGrade {
  if (!answer || answer.format !== card.format) {
    return {
      correct: false,
      score: 0,
      confusedWithConceptId: null,
      misconceptionTag: null,
      feedback: `Not answered. ${key.explanation}`,
    };
  }
  return gradeObjective(catalog, card, key, answer);
}

export function startCalibration(ctx: AppContext): CalibrationStartResponse {
  const sessionId = newId();
  const settings = readSettings(ctx.db);
  const items = planItems(
    ctx.catalog,
    CALIBRATION_PROBES,
    `calibration:${sessionId}`,
    (i) => (i % 2 === 0 ? "exam_mcq" : "yes_no_triplet"),
    settings.locale,
  );
  const probes: CalibrationProbe[] = items.map((item) => ({
    id: item.id,
    conceptId: item.concept.id,
    domainId: item.concept.domainId,
    card: item.card,
  }));
  ctx.db
    .query(
      `INSERT INTO calibration_sessions (id, probes_json, answer_keys_json, created_at)
       VALUES ($id, $probes, $keys, $createdAt)`,
    )
    .run({
      id: sessionId,
      probes: JSON.stringify(probes),
      keys: JSON.stringify(Object.fromEntries(items.map((i) => [i.id, i.key]))),
      createdAt: ctx.now().toISOString(),
    });
  return { sessionId, probes };
}

export function submitCalibration(
  ctx: AppContext,
  req: CalibrationSubmitRequest,
): CalibrationSummary {
  const row = ctx.db
    .query<
      { probes_json: string; answer_keys_json: string; completed_at: string | null },
      { id: string }
    >("SELECT probes_json, answer_keys_json, completed_at FROM calibration_sessions WHERE id = $id")
    .get({ id: req.sessionId });
  if (!row) {
    throw new HttpError(404, `Unknown calibration session: ${req.sessionId}`);
  }
  if (row.completed_at) {
    throw new HttpError(409, "Calibration session already submitted");
  }
  const probes = JSON.parse(row.probes_json) as CalibrationProbe[];
  const keys = JSON.parse(row.answer_keys_json) as Record<string, ObjectiveKey>;
  const answers = new Map(req.answers.map((a) => [a.probeId, a]));
  const now = ctx.now();
  const nowIso = now.toISOString();
  const settings = readSettings(ctx.db);
  const results: Array<{ domainId: DomainId; correct: boolean }> = [];
  const overconfident: string[] = [];
  const seeded: Record<string, MasteryStage> = {};
  ctx.db.transaction(() => {
    for (const probe of probes) {
      const key = keys[probe.id];
      if (!key || !ctx.catalog.byId.has(probe.conceptId)) {
        continue;
      }
      const given = answers.get(probe.id);
      const confidence: ConfidenceLevel = given?.confidence ?? "guess";
      const grade = gradeExamItem(ctx.catalog, probe.card, key, given?.answer);
      results.push({ domainId: probe.domainId, correct: grade.correct });
      if (!grade.correct && confidence === "solid") {
        overconfident.push(probe.conceptId);
      }
      const existing = getConceptState(ctx.db, probe.conceptId);
      const comp = existing
        ? computeReview({
            current: existing,
            correct: grade.correct,
            confidence,
            isProveIt: false,
            desiredRetention: settings.desiredRetention,
            now,
          })
        : seedFromCalibration(grade.correct, confidence, settings.desiredRetention, now);
      upsertConceptState(ctx.db, {
        conceptId: probe.conceptId,
        stage: comp.newStage,
        fsrs: comp.fsrs,
        dueAt: comp.dueAt.toISOString(),
        lastReviewedAt: nowIso,
        reviewCount: (existing?.reviewCount ?? 0) + 1,
        lapseCount: (existing?.lapseCount ?? 0) + (grade.correct ? 0 : 1),
        lastConfidence: confidence,
        origin: existing?.origin ?? "calibration",
        createdAt: existing?.createdAt ?? nowIso,
      });
      seeded[probe.conceptId] = comp.newStage;
      insertReview(ctx.db, {
        conceptId: probe.conceptId,
        cardId: probe.id,
        stage: comp.newStage,
        format: probe.card.format,
        confidence,
        correct: grade.correct,
        score: grade.score,
        misconceptionTag: grade.misconceptionTag,
        elapsedMs: given?.elapsedMs ?? 0,
        createdAt: nowIso,
      });
      if (!grade.correct && grade.confusedWithConceptId) {
        recordConfusion(ctx.db, probe.conceptId, grade.confusedWithConceptId, nowIso);
      }
    }
    writeSettings(ctx.db, { calibrated: true });
  })();
  const summary: CalibrationSummary = {
    sessionId: req.sessionId,
    totalProbes: results.length,
    correctCount: results.filter((r) => r.correct).length,
    domainScores: domainScores(ctx.catalog, results),
    overconfidentConceptIds: [...new Set(overconfident)],
    seededStages: seeded,
    completedAt: nowIso,
  };
  ctx.db
    .query(
      "UPDATE calibration_sessions SET completed_at = $at, summary_json = $summary WHERE id = $id",
    )
    .run({ id: req.sessionId, at: nowIso, summary: JSON.stringify(summary) });
  ctx.prefetch.schedule();
  return summary;
}

export function startMockExam(ctx: AppContext): MockExamStartResponse {
  const examId = newId();
  const settings = readSettings(ctx.db);
  const items = planItems(
    ctx.catalog,
    MOCK_QUESTIONS,
    `mock:${examId}`,
    (i) => (i % 3 === 2 ? "yes_no_triplet" : "exam_mcq"),
    settings.locale,
  );
  const questions: MockExamQuestion[] = items.map((item) => ({
    id: item.id,
    conceptId: item.concept.id,
    domainId: item.concept.domainId,
    card: item.card,
  }));
  const startedAt = ctx.now().toISOString();
  ctx.db
    .query(
      `INSERT INTO mock_exams (id, questions_json, answer_keys_json, started_at)
       VALUES ($id, $questions, $keys, $startedAt)`,
    )
    .run({
      id: examId,
      questions: JSON.stringify(questions),
      keys: JSON.stringify(Object.fromEntries(items.map((i) => [i.id, i.key]))),
      startedAt,
    });
  return { examId, questions, durationMinutes: MOCK_DURATION_MINUTES, startedAt };
}

export function scaleScore(correct: number, total: number): number {
  if (total === 0) {
    return 100;
  }
  return Math.round(100 + (900 * correct) / total);
}

export function submitMockExam(ctx: AppContext, req: MockExamSubmitRequest): MockExamResult {
  const row = ctx.db
    .query<
      { questions_json: string; answer_keys_json: string; submitted_at: string | null },
      { id: string }
    >("SELECT questions_json, answer_keys_json, submitted_at FROM mock_exams WHERE id = $id")
    .get({ id: req.examId });
  if (!row) {
    throw new HttpError(404, `Unknown mock exam: ${req.examId}`);
  }
  if (row.submitted_at) {
    throw new HttpError(409, "Mock exam already submitted");
  }
  const questions = JSON.parse(row.questions_json) as MockExamQuestion[];
  const keys = JSON.parse(row.answer_keys_json) as Record<string, ObjectiveKey>;
  const answers = new Map(req.answers.map((a) => [a.questionId, a]));
  const nowIso = ctx.now().toISOString();
  const graded = questions.map((q) => {
    const key = keys[q.id];
    const grade: ObjectiveGrade = key
      ? gradeExamItem(ctx.catalog, q.card, key, answers.get(q.id)?.answer)
      : {
          correct: false,
          score: 0,
          confusedWithConceptId: null,
          misconceptionTag: null,
          feedback: "",
        };
    return { q, grade, explanation: key?.explanation ?? "" };
  });
  const correctCount = graded.filter((g) => g.grade.correct).length;
  const scaledScore = scaleScore(correctCount, questions.length);
  const result: MockExamResult = {
    examId: req.examId,
    scaledScore,
    passed: scaledScore >= MOCK_PASS_SCORE,
    correctCount,
    totalCount: questions.length,
    domainScores: domainScores(
      ctx.catalog,
      graded.map((g) => ({ domainId: g.q.domainId, correct: g.grade.correct })),
    ),
    questions: graded.map((g) => ({
      questionId: g.q.id,
      conceptId: g.q.conceptId,
      correct: g.grade.correct,
      explanation: g.explanation,
      conceptLearnUrl: ctx.catalog.byId.get(g.q.conceptId)?.learnUrl ?? "",
    })),
    submittedAt: nowIso,
  };
  ctx.db.transaction(() => {
    for (const g of graded) {
      if (!g.grade.correct && g.grade.confusedWithConceptId) {
        recordConfusion(ctx.db, g.q.conceptId, g.grade.confusedWithConceptId, nowIso);
      }
    }
    ctx.db
      .query("UPDATE mock_exams SET submitted_at = $at, result_json = $result WHERE id = $id")
      .run({ id: req.examId, at: nowIso, result: JSON.stringify(result) });
  })();
  return result;
}

export function mockHistory(ctx: AppContext): MockExamResult[] {
  return ctx.db
    .query<{ result_json: string }, []>(
      "SELECT result_json FROM mock_exams WHERE submitted_at IS NOT NULL AND result_json IS NOT NULL ORDER BY submitted_at DESC",
    )
    .all()
    .map((r) => JSON.parse(r.result_json) as MockExamResult);
}
