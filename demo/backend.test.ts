import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { HealthResponse, NextCardResponse } from "../shared/types.ts";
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
  if (!card) {
    throw new Error("no card");
  }
  const before = db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM review_log").get();
  expect(before?.n).toBe(0);
  const res = await handler(
    new Request("http://demo.test/api/study/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cardId: card.id,
        answer: { format: "mental_model", text: "a shared responsibility model" },
        confidence: "unsure",
        elapsedMs: 5000,
      }),
    }),
  );
  expect(res.status).toBe(200);
  const after = db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM review_log").get();
  expect(after?.n).toBeGreaterThan(0);
});
