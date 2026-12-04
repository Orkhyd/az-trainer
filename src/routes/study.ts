import { Hono } from "hono";
import { z } from "zod";
import { CONFIDENCE_LEVELS } from "../../shared/types.ts";
import { startCalibration, submitCalibration } from "../assessment.ts";
import type { AppContext } from "../context.ts";
import { readJson } from "../http.ts";
import { nextCard, proveIt, submitAnswer, submitFollowUp } from "../study.ts";
import { HttpError } from "../util.ts";

const confidence = z.enum(CONFIDENCE_LEVELS);
const elapsedMs = z.number().int().min(0).max(86_400_000);
const freeText = z.string().max(5000);

export const examAnswerSchema = z.discriminatedUnion("format", [
  z.object({ format: z.literal("exam_mcq"), selectedOptionIds: z.array(z.string()).max(10) }),
  z.object({
    format: z.literal("yes_no_triplet"),
    answers: z.tuple([z.boolean(), z.boolean(), z.boolean()]),
  }),
]);

const answerSchema = z.discriminatedUnion("format", [
  z.object({ format: z.literal("mental_model"), text: freeText }),
  z.object({
    format: z.literal("contrast_drill"),
    assignments: z.record(z.string(), z.string()),
  }),
  z.object({ format: z.literal("exam_mcq"), selectedOptionIds: z.array(z.string()).max(10) }),
  z.object({
    format: z.literal("yes_no_triplet"),
    answers: z.tuple([z.boolean(), z.boolean(), z.boolean()]),
  }),
  z.object({ format: z.literal("adversarial_trap"), text: freeText }),
]);

const submitSchema = z.object({
  cardId: z.string().min(1),
  answer: answerSchema,
  confidence,
  elapsedMs,
});

const followUpSchema = z.object({ cardId: z.string().min(1), text: freeText.min(1) });
const proveItSchema = z.object({ conceptId: z.string().min(1) });

const calibrationSubmitSchema = z.object({
  sessionId: z.string().min(1),
  answers: z
    .array(
      z.object({
        probeId: z.string().min(1),
        answer: examAnswerSchema,
        confidence,
        elapsedMs,
      }),
    )
    .max(200),
});

export function studyRoutes(ctx: AppContext): Hono {
  const app = new Hono();

  app.get("/study/next", async (c) => {
    const mode = c.req.query("mode") ?? "normal";
    if (mode !== "normal" && mode !== "confusion") {
      throw new HttpError(400, "mode must be normal or confusion");
    }
    const conceptId = c.req.query("conceptId") || undefined;
    return c.json(await nextCard(ctx, { mode, conceptId }));
  });

  app.post("/study/submit", async (c) => {
    return c.json(await submitAnswer(ctx, await readJson(c, submitSchema)));
  });

  app.post("/study/followup", async (c) => {
    return c.json(await submitFollowUp(ctx, await readJson(c, followUpSchema)));
  });

  app.post("/study/prove-it", async (c) => {
    const { conceptId } = await readJson(c, proveItSchema);
    return c.json(await proveIt(ctx, conceptId));
  });

  app.post("/calibration/start", (c) => c.json(startCalibration(ctx)));

  app.post("/calibration/submit", async (c) => {
    return c.json(submitCalibration(ctx, await readJson(c, calibrationSubmitSchema)));
  });

  return app;
}
