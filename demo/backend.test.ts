import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { DashboardData, HealthResponse, NextCardResponse } from "../shared/types.ts";
import { createDemoBackend, prepareDemoDb } from "./backend.ts";

function boot() {
  const db = new Database(":memory:", { strict: true });
  prepareDemoDb(db);
  return { db, handler: createDemoBackend(db) };
}

test("demo backend answers health", async () => {
  const { handler } = boot();
  const res = await handler(new Request("http://demo.test/api/health"));
  const body = (await res.json()) as HealthResponse;
  expect(res.status).toBe(200);
  expect(body.status).toBe("ok");
  expect(body.dbOk).toBe(true);
  expect(body.geminiConfigured).toBe(false);
});

test("demo backend serves a card and records an answer", async () => {
  const { db, handler } = boot();
  const next = await handler(new Request("http://demo.test/api/study/next"));
  const body = (await next.json()) as NextCardResponse;
  expect(next.status).toBe(200);
  expect(body.card).not.toBeNull();
  const card = body.card;
  if (card?.format !== "exam_mcq" || !card.options[0]) {
    throw new Error("expected a multiple-choice card");
  }
  const before = db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM review_log").get();
  expect(before?.n).toBeGreaterThan(0);
  const res = await handler(
    new Request("http://demo.test/api/study/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cardId: card.id,
        answer: { format: card.format, selectedOptionIds: [card.options[0].id] },
        confidence: "unsure",
        elapsedMs: 5000,
      }),
    }),
  );
  expect(res.status).toBe(200);
  const after = db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM review_log").get();
  expect(after?.n).toBe((before?.n ?? 0) + 1);
});

test("sample reviews survive reopening with due and upcoming cards across domains", async () => {
  const { db, handler } = boot();
  const dashboard = async () =>
    (await (await handler(new Request("http://demo.test/api/dashboard"))).json()) as DashboardData;
  const initial = await dashboard();
  expect(initial.reviewsToday).toBe(0);
  expect(initial.readinessScore).toBeGreaterThan(0);
  expect(initial.dueNow).toBeGreaterThanOrEqual(6);
  for (const domain of initial.domains) {
    expect(domain.dueCount).toBeGreaterThan(0);
    expect(domain.masteryRatio).toBeGreaterThan(0);
    expect(domain.masteryRatio).toBeLessThan(1);
    expect(
      initial.concepts.some(
        (c) => c.domainId === domain.domainId && c.dueAt && c.dueAt > new Date().toISOString(),
      ),
    ).toBe(true);
  }
  prepareDemoDb(db);
  expect((await dashboard()).concepts.map((c) => c.dueAt)).toEqual(
    initial.concepts.map((c) => c.dueAt),
  );
});
