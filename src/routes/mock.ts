import { Hono } from "hono";
import { z } from "zod";
import { mockHistory, startMockExam, submitMockExam } from "../assessment.ts";
import type { AppContext } from "../context.ts";
import { readJson } from "../http.ts";
import { examAnswerSchema } from "./study.ts";

const submitSchema = z.object({
  examId: z.string().min(1),
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1),
        answer: examAnswerSchema,
        flagged: z.boolean().default(false),
      }),
    )
    .max(200),
});

export function mockRoutes(ctx: AppContext): Hono {
  const app = new Hono();
  app.post("/mock/start", (c) => c.json(startMockExam(ctx)));
  app.post("/mock/submit", async (c) => {
    return c.json(submitMockExam(ctx, await readJson(c, submitSchema)));
  });
  app.get("/mock/history", (c) => c.json(mockHistory(ctx)));
  return app;
}
