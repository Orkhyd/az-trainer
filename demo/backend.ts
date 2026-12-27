import syllabusJson from "../data/syllabus.json";
import { createAppHandle } from "../src/app.ts";
import type { AppConfig } from "../src/config.ts";
import { type Db, migrate } from "../src/db.ts";
import {
  type ConceptState,
  insertReview,
  readSettings,
  upsertConceptState,
  writeSettings,
} from "../src/repo.ts";
import { computeReview, formatForStage } from "../src/scheduler.ts";
import { parseSyllabus } from "../src/syllabus.ts";
import { addMs, DAY_MS, MINUTE_MS } from "../src/util.ts";

export const DEMO_CONFIG: AppConfig = {
  port: 0,
  dataDir: "",
  syllabusPath: "",
  geminiApiKey: null,
  geminiModel: "demo",
  appPin: null,
  sessionSecret: null,
  nodeEnv: "production",
};

export function prepareDemoDb(db: Db): void {
  db.run("PRAGMA foreign_keys = ON");
  migrate(db);
  if (!db.query("SELECT 1 FROM settings LIMIT 1").get()) {
    db.transaction(() => seedReviews(db, new Date()))();
  }
}

export function createDemoBackend(db: Db): (req: Request) => Promise<Response> {
  const syllabus = parseSyllabus(syllabusJson);
  const { app } = createAppHandle({ db, syllabus, config: DEMO_CONFIG, prefetch: false });
  return async (req) => app.fetch(req);
}

function seedReviews(db: Db, now: Date): void {
  writeSettings(db, { calibrated: true });
  const { desiredRetention } = readSettings(db);
  const syllabus = parseSyllabus(syllabusJson);
  const historyDays = [14, 13, 10];
  for (const [domainIndex, domain] of syllabus.domains.entries()) {
    const length = historyDays[domainIndex] ?? 0;
    const concepts = syllabus.concepts.filter((c) => c.domainId === domain.id).slice(0, length);
    for (const [index, { id: conceptId }] of concepts.entries()) {
      const days = length - index;
      const start = addMs(now, -days * DAY_MS - domainIndex * MINUTE_MS);
      let current: ConceptState | null = null;
      const attempts = days <= 2 ? 1 : days >= 4 && index % 5 !== 0 ? 3 : 2;
      for (let turn = 0; turn < attempts; turn++) {
        const at = turn === 2 ? addMs(start, 3 * DAY_MS) : addMs(start, turn * 10 * MINUTE_MS);
        const correct = !(turn === 0 && days === 2);
        const confidence = correct ? "solid" : "unsure";
        const review = computeReview({
          current,
          correct,
          confidence,
          isProveIt: false,
          desiredRetention,
          now: at,
        });
        current = {
          conceptId,
          stage: review.newStage,
          fsrs: review.fsrs,
          dueAt: review.dueAt.toISOString(),
          lastReviewedAt: at.toISOString(),
          reviewCount: turn + 1,
          lapseCount: correct ? 0 : 1,
          lastConfidence: confidence,
          origin: "study",
          createdAt: start.toISOString(),
        };
        insertReview(db, {
          conceptId,
          cardId: null,
          stage: review.newStage,
          format: formatForStage(review.previousStage, turn),
          confidence,
          correct,
          score: correct ? 1 : 0,
          misconceptionTag: null,
          elapsedMs: 12000 + index * 710 + turn * 2300,
          createdAt: at.toISOString(),
        });
      }
      if (current) upsertConceptState(db, current);
    }
  }
}
