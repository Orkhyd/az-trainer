import "./demo.css";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { z } from "zod";
import type { Db } from "../src/db.ts";
import { createDemoBackend, prepareDemoDb } from "./backend.ts";
import { startDemo } from "./kit/index.ts";

z.config({ jitless: true });

await startDemo({
  banner: {
    appName: "AZ-900 Trainer",
    tagline: "Azure flashcards that return just before you forget",
    accent: "#38bdf8",
    tone: "dark",
    repoUrl: "https://github.com/Orkhyd/az-trainer",
    tips: [
      "Press 1–3 to rate your confidence, then A–D to answer the first card. See when FSRS schedules it again.",
      "Open Progress to compare mastery across exam domains. Select a concept to see its next review.",
      "Start a Mock exam and flag a question to revisit before the 45 minutes run out.",
      "Reload after a review. SQLite saves your progress in this browser. Reset restores the sample history.",
    ],
  },
  storageKey: "az900-demo:db:v1",
  dbOptions: { strict: true },
  prepare: (db) => prepareDemoDb(db as unknown as Db),
  createHandler: (db) => createDemoBackend(db as unknown as Db),
  wasmUrl,
});

await import("../web/src/main.tsx");
