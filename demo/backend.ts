import syllabusJson from "../data/syllabus.json";
import { createAppHandle } from "../src/app.ts";
import type { AppConfig } from "../src/config.ts";
import { type Db, migrate } from "../src/db.ts";
import { parseSyllabus } from "../src/syllabus.ts";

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
}

export function createDemoBackend(db: Db): (req: Request) => Promise<Response> {
  const syllabus = parseSyllabus(syllabusJson);
  const { app } = createAppHandle({ db, syllabus, config: DEMO_CONFIG, prefetch: false });
  return async (req) => app.fetch(req);
}
