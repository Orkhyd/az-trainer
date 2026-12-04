import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { z } from "zod";
import type { Db } from "../src/db.ts";
import { createDemoBackend, prepareDemoDb } from "./backend.ts";
import { startDemo } from "./kit/index.ts";

z.config({ jitless: true });

await startDemo({
  storageKey: "az900-demo:db:v1",
  dbOptions: { strict: true },
  prepare: (db) => prepareDemoDb(db as unknown as Db),
  createHandler: (db) => createDemoBackend(db as unknown as Db),
  wasmUrl,
});

await import("../web/src/main.tsx");
