import { Hono } from "hono";
import type { HealthResponse, SyllabusData } from "../shared/types.ts";
import { authMiddleware, authRoutes } from "./auth.ts";
import { buildCatalog } from "./catalog.ts";
import type { AppConfig } from "./config.ts";
import type { AppContext } from "./context.ts";
import { type Db, isDbHealthy } from "./db.ts";
import { type AiEngine, LocalAiEngine } from "./gemini.ts";
import { PrefetchBuffer } from "./prefetch.ts";
import { ensureSettings } from "./repo.ts";
import { dashboardRoutes } from "./routes/dashboard.ts";
import { mockRoutes } from "./routes/mock.ts";
import { settingsRoutes } from "./routes/settings.ts";
import { studyRoutes } from "./routes/study.ts";
import { addMs, DAY_MS, HttpError } from "./util.ts";

export const APP_VERSION = "0.1.0";
export const DEFAULT_EXAM_OFFSET_DAYS = 180;

export interface CreateAppOptions {
  db: Db;
  syllabus: SyllabusData;
  config: AppConfig;
  ai?: AiEngine;
  now?: () => Date;
  prefetch?: boolean;
}

export interface AppHandle {
  app: Hono;
  ctx: AppContext;
}

export function createAppHandle(opts: CreateAppOptions): AppHandle {
  const catalog = buildCatalog(opts.syllabus);
  const now = opts.now ?? (() => new Date());
  const prefetch = new PrefetchBuffer(opts.prefetch ?? opts.config.nodeEnv !== "test");
  const ctx: AppContext = {
    db: opts.db,
    catalog,
    ai: opts.ai ?? new LocalAiEngine(catalog),
    config: opts.config,
    now,
    prefetch,
    startedAt: now().getTime(),
  };
  prefetch.attach(ctx);
  ensureSettings(opts.db, {
    examDate: addMs(now(), DEFAULT_EXAM_OFFSET_DAYS * DAY_MS).toISOString(),
    dailyNewConcepts: 3,
    dailyReviewLimit: 20,
    desiredRetention: 0.9,
    geminiModel: opts.config.geminiModel,
    locale: "en",
    calibrated: false,
  });

  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json({ error: err.message }, err.status);
    }
    console.error(err);
    return c.json({ error: "Internal server error" }, 500);
  });

  app.get("/api/health", (c) => {
    const body: HealthResponse = {
      status: "ok",
      version: APP_VERSION,
      uptimeSeconds: Math.max(0, Math.floor((ctx.now().getTime() - ctx.startedAt) / 1000)),
      dbOk: isDbHealthy(ctx.db),
      geminiConfigured: ctx.ai.isGeminiConfigured(),
    };
    return c.json(body);
  });

  app.use("/api/*", authMiddleware(ctx));
  app.route("/api", authRoutes(ctx));
  app.route("/api", studyRoutes(ctx));
  app.route("/api", dashboardRoutes(ctx));
  app.route("/api", mockRoutes(ctx));
  app.route("/api", settingsRoutes(ctx));
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  return { app, ctx };
}

export function createApp(opts: CreateAppOptions): Hono {
  return createAppHandle(opts).app;
}
