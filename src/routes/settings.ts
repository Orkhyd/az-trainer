import { Hono } from "hono";
import { z } from "zod";
import type { AppSettings } from "../../shared/types.ts";
import type { AppContext } from "../context.ts";
import { readJson } from "../http.ts";
import { readSettings, type StoredSettings, writeSettings } from "../repo.ts";

const patchSchema = z
  .object({
    examDate: z
      .union([z.iso.datetime({ offset: true }), z.iso.date(), z.null()])
      .optional()
      .transform((v) => (v === undefined || v === null ? v : new Date(v).toISOString())),
    dailyNewConcepts: z.number().int().min(0).max(50),
    dailyReviewLimit: z.number().int().min(0).max(1000),
    desiredRetention: z.number().min(0.7).max(0.99),
    geminiModel: z.string().trim().min(1).max(100),
    locale: z.enum(["fr", "en"]),
  })
  .partial()
  .strict();

export function toAppSettings(ctx: AppContext, s: StoredSettings): AppSettings {
  return {
    examDate: s.examDate,
    dailyNewConcepts: s.dailyNewConcepts,
    dailyReviewLimit: s.dailyReviewLimit,
    desiredRetention: s.desiredRetention,
    geminiModel: s.geminiModel,
    geminiConfigured: ctx.ai.isGeminiConfigured(),
    locale: s.locale,
  };
}

export function settingsRoutes(ctx: AppContext): Hono {
  const app = new Hono();
  app.get("/settings", (c) => c.json(toAppSettings(ctx, readSettings(ctx.db))));
  app.patch("/settings", async (c) => {
    const patch = await readJson(c, patchSchema);
    const clean: Partial<StoredSettings> = {};
    if (patch.examDate !== undefined) {
      clean.examDate = patch.examDate;
    }
    if (patch.dailyNewConcepts !== undefined) {
      clean.dailyNewConcepts = patch.dailyNewConcepts;
    }
    if (patch.dailyReviewLimit !== undefined) {
      clean.dailyReviewLimit = patch.dailyReviewLimit;
    }
    if (patch.desiredRetention !== undefined) {
      clean.desiredRetention = patch.desiredRetention;
    }
    if (patch.geminiModel !== undefined) {
      clean.geminiModel = patch.geminiModel;
    }
    if (patch.locale !== undefined) {
      clean.locale = patch.locale;
    }
    writeSettings(ctx.db, clean);
    ctx.prefetch.schedule();
    return c.json(toAppSettings(ctx, readSettings(ctx.db)));
  });
  return app;
}
