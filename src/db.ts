import { Database } from "bun:sqlite";

export type Db = Database;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS concept_state (
    concept_id TEXT PRIMARY KEY,
    stage INTEGER NOT NULL CHECK (stage BETWEEN 1 AND 4),
    fsrs_json TEXT NOT NULL,
    due_at TEXT NOT NULL,
    last_reviewed_at TEXT,
    review_count INTEGER NOT NULL DEFAULT 0,
    lapse_count INTEGER NOT NULL DEFAULT 0,
    last_confidence TEXT CHECK (last_confidence IN ('guess', 'unsure', 'solid')),
    origin TEXT NOT NULL DEFAULT 'study',
    created_at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS idx_concept_state_due ON concept_state (due_at)",
  `CREATE TABLE IF NOT EXISTS confusion_edges (
    concept_id TEXT NOT NULL,
    confused_with_concept_id TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    last_seen_at TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (concept_id, confused_with_concept_id)
  )`,
  `CREATE TABLE IF NOT EXISTS active_cards (
    id TEXT PRIMARY KEY,
    concept_id TEXT NOT NULL,
    stage INTEGER NOT NULL CHECK (stage BETWEEN 1 AND 4),
    format TEXT NOT NULL,
    is_prove_it INTEGER NOT NULL DEFAULT 0,
    is_confusion_drill INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL,
    card_json TEXT NOT NULL,
    answer_key_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('buffered', 'served', 'graded', 'followup_done')),
    response_json TEXT,
    created_at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS idx_active_cards_concept ON active_cards (concept_id, status)",
  `CREATE TABLE IF NOT EXISTS review_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    concept_id TEXT NOT NULL,
    card_id TEXT,
    stage INTEGER NOT NULL,
    format TEXT NOT NULL,
    confidence TEXT NOT NULL,
    correct INTEGER NOT NULL,
    score REAL NOT NULL,
    misconception_tag TEXT,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS idx_review_log_created ON review_log (created_at)",
  `CREATE TABLE IF NOT EXISTS calibration_sessions (
    id TEXT PRIMARY KEY,
    probes_json TEXT NOT NULL,
    answer_keys_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    summary_json TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS mock_exams (
    id TEXT PRIMARY KEY,
    questions_json TEXT NOT NULL,
    answer_keys_json TEXT NOT NULL,
    started_at TEXT NOT NULL,
    submitted_at TEXT,
    result_json TEXT
  )`,
];

export function migrate(db: Database): void {
  db.transaction(() => {
    for (const statement of SCHEMA) {
      db.run(statement);
    }
  })();
}

export function openDatabase(path: string): Database {
  const db = new Database(path, { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run("PRAGMA foreign_keys = ON");
  db.run("PRAGMA busy_timeout = 5000");
  migrate(db);
  return db;
}

export function isDbHealthy(db: Database): boolean {
  try {
    const row = db.query<{ ok: number }, []>("SELECT 1 AS ok").get();
    return row?.ok === 1;
  } catch {
    return false;
  }
}
