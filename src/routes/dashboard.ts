import { Hono } from "hono";
import {
  type ConceptProgressItem,
  type ConfusionMatrixResponse,
  type DashboardData,
  type DomainProgress,
  MASTERY_STAGES,
  type MasteryStage,
} from "../../shared/types.ts";
import type { AppContext } from "../context.ts";
import {
  countMasteredSince,
  countReviewsSince,
  firstReviewAt,
  listConceptStates,
  listConfusions,
  readSettings,
  reviewDays,
} from "../repo.ts";
import { computePacing, PACING_WINDOW_DAYS, readinessScore, retrievability } from "../scheduler.ts";
import { addMs, DAY_MS, round, startOfUtcDay } from "../util.ts";

export function buildDashboard(ctx: AppContext): DashboardData {
  const now = ctx.now();
  const nowIso = now.toISOString();
  const settings = readSettings(ctx.db);
  const states = new Map(
    listConceptStates(ctx.db)
      .filter((s) => ctx.catalog.byId.has(s.conceptId))
      .map((s) => [s.conceptId, s]),
  );
  const openEdges = listConfusions(ctx.db, true);
  const concepts: ConceptProgressItem[] = ctx.catalog.concepts.map((c) => {
    const s = states.get(c.id);
    return {
      conceptId: c.id,
      domainId: c.domainId,
      objective: c.objective,
      title: c.title,
      stage: s?.stage ?? 1,
      dueAt: s?.dueAt ?? null,
      lastReviewedAt: s?.lastReviewedAt ?? null,
      reviewCount: s?.reviewCount ?? 0,
      lapseCount: s?.lapseCount ?? 0,
      retrievability: s ? round(retrievability(s, settings.desiredRetention, now), 3) : null,
      confusedWithConceptIds: openEdges
        .filter((e) => e.conceptId === c.id)
        .map((e) => e.confusedWithConceptId),
    };
  });
  const domains: DomainProgress[] = ctx.catalog.domains.map((d) => {
    const items = concepts.filter((c) => c.domainId === d.id);
    const stageCounts = Object.fromEntries(MASTERY_STAGES.map((st) => [st, 0])) as Record<
      MasteryStage,
      number
    >;
    for (const item of items) {
      stageCounts[item.stage] += 1;
    }
    const mastered = items.filter((i) => i.stage >= 3).length;
    return {
      domainId: d.id,
      title: d.title,
      weightMin: d.weightMin,
      weightMax: d.weightMax,
      conceptCount: items.length,
      stageCounts,
      masteryRatio: items.length === 0 ? 0 : round(mastered / items.length, 3),
      dueCount: items.filter((i) => i.dueAt !== null && i.dueAt <= nowIso).length,
    };
  });
  const conceptsMastered = [...states.values()].filter((s) => s.stage >= 3).length;
  const pacing = computePacing({
    examDate: settings.examDate,
    conceptsTotal: ctx.catalog.concepts.length,
    conceptsMastered,
    masteredLast14Days: countMasteredSince(
      ctx.db,
      addMs(now, -PACING_WINDOW_DAYS * DAY_MS).toISOString(),
    ),
    firstReviewAt: firstReviewAt(ctx.db),
    reviewDays: reviewDays(ctx.db),
    now,
  });
  return {
    domains,
    concepts,
    pacing,
    dueNow: [...states.values()].filter((s) => s.dueAt <= nowIso).length,
    reviewsToday: countReviewsSince(ctx.db, startOfUtcDay(now).toISOString()),
    calibrated: settings.calibrated,
    readinessScore: readinessScore(ctx.catalog, states, settings.desiredRetention, now),
  };
}

export function buildConfusions(ctx: AppContext): ConfusionMatrixResponse {
  const edges = listConfusions(ctx.db).filter(
    (e) => ctx.catalog.byId.has(e.conceptId) && ctx.catalog.byId.has(e.confusedWithConceptId),
  );
  const involved = new Set(edges.flatMap((e) => [e.conceptId, e.confusedWithConceptId]));
  return {
    concepts: ctx.catalog.concepts
      .filter((c) => involved.has(c.id))
      .map((c) => ({ id: c.id, title: c.title, domainId: c.domainId })),
    edges,
  };
}

export function dashboardRoutes(ctx: AppContext): Hono {
  const app = new Hono();
  app.get("/dashboard", (c) => c.json(buildDashboard(ctx)));
  app.get("/confusions", (c) => c.json(buildConfusions(ctx)));
  return app;
}
