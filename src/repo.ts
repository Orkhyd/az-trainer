import type { Card } from "ts-fsrs";
import type {
  CardFormat,
  CardSource,
  ConfidenceLevel,
  MasteryStage,
  StudyCard,
} from "../shared/types.ts";
import type { AnswerKey } from "./cards.ts";
import type { Db } from "./db.ts";

export interface StoredSettings {
  examDate: string | null;
  dailyNewConcepts: number;
  dailyReviewLimit: number;
  desiredRetention: number;
  geminiModel: string;
  locale: "fr" | "en";
  calibrated: boolean;
}

const SETTING_KEYS = [
  "examDate",
  "dailyNewConcepts",
  "dailyReviewLimit",
  "desiredRetention",
  "geminiModel",
  "locale",
  "calibrated",
] as const;

export function ensureSettings(db: Db, defaults: StoredSettings): void {
  const insert = db.query("INSERT OR IGNORE INTO settings (key, value) VALUES ($key, $value)");
  db.transaction(() => {
    for (const key of SETTING_KEYS) {
      insert.run({ key, value: JSON.stringify(defaults[key]) });
    }
  })();
}

export function readSettings(db: Db): StoredSettings {
  const rows = db
    .query<{ key: string; value: string }, []>("SELECT key, value FROM settings")
    .all();
  const map = new Map(rows.map((r) => [r.key, JSON.parse(r.value) as unknown]));
  const num = (key: string, fallback: number) => {
    const v = map.get(key);
    return typeof v === "number" && Number.isFinite(v) ? v : fallback;
  };
  const examDate = map.get("examDate");
  const geminiModel = map.get("geminiModel");
  return {
    examDate: typeof examDate === "string" ? examDate : null,
    dailyNewConcepts: num("dailyNewConcepts", 3),
    dailyReviewLimit: num("dailyReviewLimit", 20),
    desiredRetention: num("desiredRetention", 0.9),
    geminiModel: typeof geminiModel === "string" ? geminiModel : "gemini-2.5-flash",
    locale: map.get("locale") === "fr" ? "fr" : "en",
    calibrated: map.get("calibrated") === true,
  };
}

export function writeSettings(db: Db, patch: Partial<StoredSettings>): void {
  const upsert = db.query(
    "INSERT INTO settings (key, value) VALUES ($key, $value) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  db.transaction(() => {
    for (const key of SETTING_KEYS) {
      if (key in patch) {
        upsert.run({ key, value: JSON.stringify(patch[key] ?? null) });
      }
    }
  })();
}

export function getOrCreateSecret(db: Db, key: string): string {
  const row = db
    .query<{ value: string }, { key: string }>("SELECT value FROM settings WHERE key = $key")
    .get({ key });
  if (row) {
    return JSON.parse(row.value) as string;
  }
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = Buffer.from(bytes).toString("hex");
  db.query("INSERT OR IGNORE INTO settings (key, value) VALUES ($key, $value)").run({
    key,
    value: JSON.stringify(secret),
  });
  return getOrCreateSecret(db, key);
}

export type ConceptOrigin = "study" | "calibration" | "prove_it";

export interface ConceptState {
  conceptId: string;
  stage: MasteryStage;
  fsrs: Card;
  dueAt: string;
  lastReviewedAt: string | null;
  reviewCount: number;
  lapseCount: number;
  lastConfidence: ConfidenceLevel | null;
  origin: ConceptOrigin;
  createdAt: string;
}

interface ConceptStateRow {
  concept_id: string;
  stage: number;
  fsrs_json: string;
  due_at: string;
  last_reviewed_at: string | null;
  review_count: number;
  lapse_count: number;
  last_confidence: ConfidenceLevel | null;
  origin: ConceptOrigin;
  created_at: string;
}

export function parseFsrsCard(json: string): Card {
  const raw = JSON.parse(json) as Omit<Card, "due" | "last_review"> & {
    due: string;
    last_review?: string | null;
  };
  const { last_review, due, ...rest } = raw;
  const card: Card = { ...rest, due: new Date(due) };
  if (last_review) {
    card.last_review = new Date(last_review);
  }
  return card;
}

function toStage(value: number): MasteryStage {
  return value <= 1 ? 1 : value >= 4 ? 4 : (value as MasteryStage);
}

function mapConceptState(row: ConceptStateRow): ConceptState {
  return {
    conceptId: row.concept_id,
    stage: toStage(row.stage),
    fsrs: parseFsrsCard(row.fsrs_json),
    dueAt: row.due_at,
    lastReviewedAt: row.last_reviewed_at,
    reviewCount: row.review_count,
    lapseCount: row.lapse_count,
    lastConfidence: row.last_confidence,
    origin: row.origin,
    createdAt: row.created_at,
  };
}

export function getConceptState(db: Db, conceptId: string): ConceptState | null {
  const row = db
    .query<ConceptStateRow, { id: string }>("SELECT * FROM concept_state WHERE concept_id = $id")
    .get({ id: conceptId });
  return row ? mapConceptState(row) : null;
}

export function listConceptStates(db: Db): ConceptState[] {
  return db
    .query<ConceptStateRow, []>("SELECT * FROM concept_state ORDER BY due_at ASC")
    .all()
    .map(mapConceptState);
}

export function upsertConceptState(db: Db, state: ConceptState): void {
  db.query(
    `INSERT INTO concept_state (concept_id, stage, fsrs_json, due_at, last_reviewed_at, review_count, lapse_count, last_confidence, origin, created_at)
     VALUES ($conceptId, $stage, $fsrs, $dueAt, $lastReviewedAt, $reviewCount, $lapseCount, $lastConfidence, $origin, $createdAt)
     ON CONFLICT(concept_id) DO UPDATE SET
       stage = excluded.stage,
       fsrs_json = excluded.fsrs_json,
       due_at = excluded.due_at,
       last_reviewed_at = excluded.last_reviewed_at,
       review_count = excluded.review_count,
       lapse_count = excluded.lapse_count,
       last_confidence = excluded.last_confidence`,
  ).run({
    conceptId: state.conceptId,
    stage: state.stage,
    fsrs: JSON.stringify(state.fsrs),
    dueAt: state.dueAt,
    lastReviewedAt: state.lastReviewedAt,
    reviewCount: state.reviewCount,
    lapseCount: state.lapseCount,
    lastConfidence: state.lastConfidence,
    origin: state.origin,
    createdAt: state.createdAt,
  });
}

export interface ConfusionEdge {
  conceptId: string;
  confusedWithConceptId: string;
  count: number;
  lastSeenAt: string;
  resolved: boolean;
}

export function recordConfusion(db: Db, conceptId: string, confusedWith: string, at: string): void {
  if (conceptId === confusedWith) {
    return;
  }
  db.query(
    `INSERT INTO confusion_edges (concept_id, confused_with_concept_id, count, last_seen_at, resolved)
     VALUES ($a, $b, 1, $at, 0)
     ON CONFLICT(concept_id, confused_with_concept_id) DO UPDATE SET
       count = count + 1, last_seen_at = excluded.last_seen_at, resolved = 0`,
  ).run({ a: conceptId, b: confusedWith, at });
}

export function resolveConfusion(db: Db, conceptId: string, confusedWith: string): void {
  db.query(
    `UPDATE confusion_edges SET resolved = 1
     WHERE (concept_id = $a AND confused_with_concept_id = $b)
        OR (concept_id = $b AND confused_with_concept_id = $a)`,
  ).run({ a: conceptId, b: confusedWith });
}

export function listConfusions(db: Db, onlyOpen = false): ConfusionEdge[] {
  const rows = db
    .query<
      {
        concept_id: string;
        confused_with_concept_id: string;
        count: number;
        last_seen_at: string;
        resolved: number;
      },
      []
    >(
      `SELECT * FROM confusion_edges ${onlyOpen ? "WHERE resolved = 0" : ""}
       ORDER BY resolved ASC, count DESC, last_seen_at DESC`,
    )
    .all();
  return rows.map((r) => ({
    conceptId: r.concept_id,
    confusedWithConceptId: r.confused_with_concept_id,
    count: r.count,
    lastSeenAt: r.last_seen_at,
    resolved: r.resolved === 1,
  }));
}

export function misconceptionHistory(db: Db, conceptId: string, limit = 5): string[] {
  return db
    .query<{ tag: string }, { id: string; limit: number }>(
      `SELECT misconception_tag AS tag FROM review_log
       WHERE concept_id = $id AND misconception_tag IS NOT NULL
       ORDER BY id DESC LIMIT $limit`,
    )
    .all({ id: conceptId, limit })
    .map((r) => r.tag);
}

export interface ReviewEntry {
  conceptId: string;
  cardId: string | null;
  stage: MasteryStage;
  format: CardFormat;
  confidence: ConfidenceLevel;
  correct: boolean;
  score: number;
  misconceptionTag: string | null;
  elapsedMs: number;
  createdAt: string;
}

export function insertReview(db: Db, entry: ReviewEntry): void {
  db.query(
    `INSERT INTO review_log (concept_id, card_id, stage, format, confidence, correct, score, misconception_tag, elapsed_ms, created_at)
     VALUES ($conceptId, $cardId, $stage, $format, $confidence, $correct, $score, $tag, $elapsed, $createdAt)`,
  ).run({
    conceptId: entry.conceptId,
    cardId: entry.cardId,
    stage: entry.stage,
    format: entry.format,
    confidence: entry.confidence,
    correct: entry.correct ? 1 : 0,
    score: entry.score,
    tag: entry.misconceptionTag,
    elapsed: Math.max(0, Math.round(entry.elapsedMs)),
    createdAt: entry.createdAt,
  });
}

export function countReviewsSince(db: Db, sinceIso: string): number {
  const row = db
    .query<{ n: number }, { since: string }>(
      "SELECT COUNT(*) AS n FROM review_log WHERE created_at >= $since",
    )
    .get({ since: sinceIso });
  return row?.n ?? 0;
}

export function countIntroducedSince(db: Db, sinceIso: string): number {
  const row = db
    .query<{ n: number }, { since: string }>(
      "SELECT COUNT(*) AS n FROM concept_state WHERE created_at >= $since AND origin = 'study'",
    )
    .get({ since: sinceIso });
  return row?.n ?? 0;
}

export function reviewDays(db: Db): string[] {
  return db
    .query<{ d: string }, []>(
      "SELECT DISTINCT substr(created_at, 1, 10) AS d FROM review_log ORDER BY d DESC",
    )
    .all()
    .map((r) => r.d);
}

export function countMasteredSince(db: Db, sinceIso: string): number {
  const row = db
    .query<{ n: number }, { since: string }>(
      `SELECT COUNT(*) AS n FROM (
         SELECT concept_id, MIN(created_at) AS first_at FROM review_log
         WHERE stage >= 3 GROUP BY concept_id
       ) WHERE first_at >= $since`,
    )
    .get({ since: sinceIso });
  return row?.n ?? 0;
}

export function firstReviewAt(db: Db): string | null {
  const row = db
    .query<{ first: string | null }, []>("SELECT MIN(created_at) AS first FROM review_log")
    .get();
  return row?.first ?? null;
}

export type CardStatus = "buffered" | "served" | "graded" | "followup_done";

export interface PendingResponse {
  confidence: ConfidenceLevel;
  score: number;
  text: string;
  elapsedMs: number;
  followUpPrompt: string;
  misconceptionTag: string | null;
  confusedWithConceptId: string | null;
}

export interface ActiveCard {
  id: string;
  conceptId: string;
  stage: MasteryStage;
  format: CardFormat;
  isProveIt: boolean;
  isConfusionDrill: boolean;
  source: CardSource;
  card: StudyCard;
  answerKey: AnswerKey;
  status: CardStatus;
  response: PendingResponse | null;
  createdAt: string;
}

interface ActiveCardRow {
  id: string;
  concept_id: string;
  stage: number;
  format: CardFormat;
  is_prove_it: number;
  is_confusion_drill: number;
  source: CardSource;
  card_json: string;
  answer_key_json: string;
  status: CardStatus;
  response_json: string | null;
  created_at: string;
}

function mapActiveCard(row: ActiveCardRow): ActiveCard {
  return {
    id: row.id,
    conceptId: row.concept_id,
    stage: toStage(row.stage),
    format: row.format,
    isProveIt: row.is_prove_it === 1,
    isConfusionDrill: row.is_confusion_drill === 1,
    source: row.source,
    card: JSON.parse(row.card_json) as StudyCard,
    answerKey: JSON.parse(row.answer_key_json) as AnswerKey,
    status: row.status,
    response: row.response_json ? (JSON.parse(row.response_json) as PendingResponse) : null,
    createdAt: row.created_at,
  };
}

export function insertActiveCard(
  db: Db,
  card: StudyCard,
  answerKey: AnswerKey,
  status: CardStatus,
  createdAt: string,
): void {
  db.query(
    `INSERT INTO active_cards (id, concept_id, stage, format, is_prove_it, is_confusion_drill, source, card_json, answer_key_json, status, created_at)
     VALUES ($id, $conceptId, $stage, $format, $proveIt, $confusion, $source, $card, $key, $status, $createdAt)`,
  ).run({
    id: card.id,
    conceptId: card.conceptId,
    stage: card.stage,
    format: card.format,
    proveIt: card.isProveIt ? 1 : 0,
    confusion: card.isConfusionDrill ? 1 : 0,
    source: card.source,
    card: JSON.stringify(card),
    key: JSON.stringify(answerKey),
    status,
    createdAt,
  });
}

export function getActiveCard(db: Db, id: string): ActiveCard | null {
  const row = db
    .query<ActiveCardRow, { id: string }>("SELECT * FROM active_cards WHERE id = $id")
    .get({ id });
  return row ? mapActiveCard(row) : null;
}

export function findReusableCard(
  db: Db,
  conceptId: string,
  stage: MasteryStage,
  statuses: readonly CardStatus[],
): ActiveCard | null {
  const placeholders = statuses.map((_, i) => `$s${i}`).join(", ");
  const params: Record<string, string | number> = { conceptId, stage };
  statuses.forEach((s, i) => {
    params[`s${i}`] = s;
  });
  const row = db
    .query<ActiveCardRow, Record<string, string | number>>(
      `SELECT * FROM active_cards
       WHERE concept_id = $conceptId AND stage = $stage AND is_prove_it = 0 AND is_confusion_drill = 0
         AND status IN (${placeholders})
       ORDER BY CASE status WHEN 'served' THEN 0 ELSE 1 END, created_at ASC LIMIT 1`,
    )
    .get(params);
  return row ? mapActiveCard(row) : null;
}

export function setCardStatus(
  db: Db,
  id: string,
  status: CardStatus,
  response?: PendingResponse | null,
): void {
  if (response === undefined) {
    db.query("UPDATE active_cards SET status = $status WHERE id = $id").run({ id, status });
    return;
  }
  db.query(
    "UPDATE active_cards SET status = $status, response_json = $response WHERE id = $id",
  ).run({ id, status, response: response ? JSON.stringify(response) : null });
}

export function deleteBufferedForConcept(db: Db, conceptId: string): void {
  db.query("DELETE FROM active_cards WHERE concept_id = $id AND status = 'buffered'").run({
    id: conceptId,
  });
}

export function countCardsForConcept(db: Db, conceptId: string): number {
  const row = db
    .query<{ n: number }, { id: string }>(
      "SELECT COUNT(*) AS n FROM active_cards WHERE concept_id = $id",
    )
    .get({ id: conceptId });
  return row?.n ?? 0;
}

export function countBuffered(db: Db): number {
  const row = db
    .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM active_cards WHERE status = 'buffered'")
    .get();
  return row?.n ?? 0;
}
