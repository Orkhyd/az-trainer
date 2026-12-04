import type { Catalog } from "./catalog.ts";
import type { AppConfig } from "./config.ts";
import type { Db } from "./db.ts";
import type { AiEngine } from "./gemini.ts";
import type { PrefetchBuffer } from "./prefetch.ts";

export interface AppContext {
  db: Db;
  catalog: Catalog;
  ai: AiEngine;
  config: AppConfig;
  now: () => Date;
  prefetch: PrefetchBuffer;
  startedAt: number;
}
