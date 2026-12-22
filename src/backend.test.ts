import { describe, expect, test } from "bun:test";
import type { Hono } from "hono";
import { createEmptyCard } from "ts-fsrs";
import type {
  AppSettings,
  CalibrationStartResponse,
  CalibrationSummary,
  CardAnswer,
  ConfusionMatrixResponse,
  DashboardData,
  GradeResult,
  HealthResponse,
  MockExamResult,
  MockExamStartResponse,
  NextCardResponse,
  StudyCard,
  SyllabusConcept,
  SyllabusData,
} from "../shared/types.ts";
import { createAppHandle } from "./app.ts";
import {
  type AnswerKey,
  explainObjective,
  generateLocalCard,
  gradeLocalFreeText,
  gradeObjective,
} from "./cards.ts";
import { allocateByWeight, buildCatalog } from "./catalog.ts";
import { type AppConfig, loadConfig } from "./config.ts";
import type { AppContext } from "./context.ts";
import { type Db, openDatabase } from "./db.ts";
import { GeminiAiEngine } from "./gemini.ts";
import {
  type ConceptState,
  countBuffered,
  getActiveCard,
  getConceptState,
  listConfusions,
  upsertConceptState,
} from "./repo.ts";
import {
  computePacing,
  computeReview,
  getScheduler,
  newConceptAllowance,
  Rating,
  RELAPSE_DELAY_MS,
  readinessScore,
} from "./scheduler.ts";
import { DAY_MS, MINUTE_MS } from "./util.ts";

function concept(
  id: string,
  domainId: SyllabusConcept["domainId"],
  title: string,
  facts: string[],
  lookalikeIds: string[],
  keywords: string[],
  traps: string[] = [],
): SyllabusConcept {
  return {
    id,
    domainId,
    objective: `Describe ${title}`,
    title,
    summary: facts[0] ?? title,
    facts,
    traps,
    lookalikeIds,
    learnUrl: `https://learn.microsoft.com/azure/${id}`,
    keywords,
  };
}

const FIXTURE: SyllabusData = {
  version: "test-1",
  examCode: "AZ-900",
  domains: [
    {
      id: "cloud-concepts",
      title: "Describe cloud concepts",
      weightMin: 25,
      weightMax: 30,
      objectives: ["Describe cloud service types"],
    },
    {
      id: "architecture-services",
      title: "Describe Azure architecture and services",
      weightMin: 35,
      weightMax: 40,
      objectives: ["Describe Azure compute services"],
    },
    {
      id: "management-governance",
      title: "Describe Azure management and governance",
      weightMin: 30,
      weightMax: 35,
      objectives: ["Describe governance features"],
    },
  ],
  concepts: [
    concept(
      "iaas",
      "cloud-concepts",
      "Infrastructure as a Service (IaaS)",
      [
        "IaaS gives you the most control over the operating system and installed software.",
        "With IaaS the customer patches and maintains the guest operating system.",
        "Renting raw compute, storage and networking capacity is the essence of IaaS.",
      ],
      ["paas", "saas"],
      ["operating system", "control"],
      ["IaaS does not mean Microsoft patches your guest operating system."],
    ),
    concept(
      "paas",
      "cloud-concepts",
      "Platform as a Service (PaaS)",
      [
        "PaaS lets developers deploy code without managing servers.",
        "In PaaS the cloud provider handles runtime patching and middleware.",
        "PaaS accelerates development with managed databases and frameworks.",
      ],
      ["iaas", "saas"],
      ["runtime", "middleware"],
    ),
    concept(
      "saas",
      "cloud-concepts",
      "Software as a Service (SaaS)",
      [
        "SaaS delivers complete applications such as Microsoft 365 over the internet.",
        "With SaaS the customer only manages data, devices and identities.",
        "SaaS requires the least management effort from the customer.",
      ],
      ["paas", "iaas"],
      ["subscription", "complete application"],
    ),
    concept(
      "shared-responsibility",
      "cloud-concepts",
      "Shared responsibility model",
      [
        "The customer is always responsible for data, accounts and access management.",
        "Physical datacenter security always belongs to the cloud provider.",
        "Responsibilities shift toward the provider when moving from on-premises to SaaS.",
      ],
      ["iaas", "saas"],
      ["responsibility", "provider"],
    ),
    concept(
      "virtual-machines",
      "architecture-services",
      "Azure Virtual Machines",
      [
        "Virtual Machines provide full control of the guest operating system.",
        "Virtual machine scale sets add automatic scaling of identical instances.",
        "You pay for compute while a VM is running, even when idle.",
      ],
      ["app-service", "container-instances"],
      ["guest operating system", "scale sets"],
    ),
    concept(
      "app-service",
      "architecture-services",
      "Azure App Service",
      [
        "App Service hosts web apps and REST APIs on a fully managed platform.",
        "App Service supports deployment slots for staging and swapping.",
        "App Service plans define the compute resources shared by hosted apps.",
      ],
      ["functions", "virtual-machines"],
      ["web apps", "deployment slots"],
    ),
    concept(
      "functions",
      "architecture-services",
      "Azure Functions",
      [
        "Azure Functions runs event-driven code fired by timers, queues or HTTP requests.",
        "The Consumption plan bills only for execution time and number of executions.",
        "Functions scale automatically, including down to zero instances.",
      ],
      ["app-service", "container-instances"],
      ["serverless", "triggers"],
    ),
    concept(
      "container-instances",
      "architecture-services",
      "Azure Container Instances",
      [
        "Container Instances runs a container without managing virtual machines or an orchestrator.",
        "Container Instances bills per second for allocated CPU and memory.",
        "Container Instances suits simple isolated containers rather than complex orchestration.",
      ],
      ["functions", "virtual-machines"],
      ["containers", "per second"],
    ),
    concept(
      "azure-policy",
      "management-governance",
      "Azure Policy",
      [
        "Azure Policy evaluates resources for compliance with organizational rules.",
        "Azure Policy can deny the creation of non-compliant resources.",
        "Policy initiatives group several policy definitions together.",
      ],
      ["rbac", "resource-locks"],
      ["compliance", "initiative"],
      ["Azure Policy does not grant or restrict user permissions; that is RBAC."],
    ),
    concept(
      "rbac",
      "management-governance",
      "Azure role-based access control (RBAC)",
      [
        "RBAC controls which actions users, groups and identities can perform.",
        "Role assignments combine a security principal, a role definition and a scope.",
        "RBAC applies the principle of least privilege.",
      ],
      ["azure-policy", "resource-locks"],
      ["role assignment", "least privilege"],
    ),
    concept(
      "resource-locks",
      "management-governance",
      "Resource locks",
      [
        "A CanNotDelete lock prevents deletion but still allows modification.",
        "A ReadOnly lock blocks any change to the resource.",
        "Locks apply even to owners until the lock itself is removed.",
      ],
      ["rbac", "azure-policy"],
      ["CanNotDelete", "ReadOnly"],
    ),
    concept(
      "cost-management",
      "management-governance",
      "Microsoft Cost Management",
      [
        "Cost Management analyses spending and forecasts future costs.",
        "Budgets raise alerts when spending thresholds are reached.",
        "Tags help allocate costs to departments and projects.",
      ],
      ["azure-policy"],
      ["budgets", "forecast"],
    ),
  ],
};

const T0 = new Date("2026-06-01T08:00:00.000Z");

interface Harness {
  app: Hono;
  ctx: AppContext;
  db: Db;
  clock: { now: Date };
  call: <T>(
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) => Promise<{ status: number; body: T; headers: Headers }>;
}

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    ...loadConfig({ NODE_ENV: "test" }),
    ...overrides,
  };
}

function harness(
  opts: { pin?: string; prefetch?: boolean; ai?: AppContext["ai"]; syllabus?: SyllabusData } = {},
): Harness {
  const db = openDatabase(":memory:");
  const clock = { now: new Date(T0) };
  const handle = createAppHandle({
    db,
    syllabus: opts.syllabus ?? FIXTURE,
    config: testConfig({ appPin: opts.pin ?? null }),
    now: () => new Date(clock.now),
    prefetch: opts.prefetch ?? false,
    ...(opts.ai ? { ai: opts.ai } : {}),
  });
  const call = async <T>(method: string, path: string, body?: unknown, cookie?: string) => {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers["content-type"] = "application/json";
    }
    if (cookie) {
      headers.cookie = cookie;
    }
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }
    const res = await handle.app.request(path, init);
    return { status: res.status, body: (await res.json()) as T, headers: res.headers };
  };
  return { app: handle.app, ctx: handle.ctx, db, clock, call };
}

function keyOf(db: Db, cardId: string): AnswerKey {
  const row = getActiveCard(db, cardId);
  if (!row) {
    throw new Error(`missing card ${cardId}`);
  }
  return row.answerKey;
}

function fullText(key: AnswerKey): string {
  if (key.format !== "mental_model" && key.format !== "adversarial_trap") {
    throw new Error("not free text");
  }
  return `That claim is not right. ${key.keyPoints.map((p) => p.text).join(" ")} Keywords: ${key.keywords.join(", ")}.`;
}

function correctAnswer(card: StudyCard, key: AnswerKey): CardAnswer {
  switch (key.format) {
    case "mental_model":
      return { format: "mental_model", text: fullText(key) };
    case "adversarial_trap":
      return { format: "adversarial_trap", text: fullText(key) };
    case "contrast_drill":
      return { format: "contrast_drill", assignments: { ...key.mapping } };
    case "exam_mcq":
      return { format: "exam_mcq", selectedOptionIds: [...key.correctOptionIds] };
    case "yes_no_triplet":
      return { format: "yes_no_triplet", answers: [...key.answers] };
  }
  throw new Error(`unexpected card ${card.id}`);
}

function wrongAnswer(card: StudyCard, key: AnswerKey): CardAnswer {
  switch (key.format) {
    case "mental_model":
      return { format: "mental_model", text: "I am not sure at all." };
    case "adversarial_trap":
      return { format: "adversarial_trap", text: "Looks true to me." };
    case "contrast_drill": {
      const choices = card.format === "contrast_drill" ? card.choices : [];
      const assignments: Record<string, string> = {};
      for (const [itemId, truth] of Object.entries(key.mapping)) {
        assignments[itemId] = choices.find((c) => c.conceptId !== truth)?.conceptId ?? truth;
      }
      return { format: "contrast_drill", assignments };
    }
    case "exam_mcq": {
      const options = card.format === "exam_mcq" ? card.options : [];
      const wrong = options.find(
        (o) =>
          !key.correctOptionIds.includes(o.id) && key.optionConceptIds[o.id] !== card.conceptId,
      );
      return { format: "exam_mcq", selectedOptionIds: wrong ? [wrong.id] : [] };
    }
    case "yes_no_triplet":
      return { format: "yes_no_triplet", answers: [true, true, true] };
  }
  throw new Error(`unexpected card ${card.id}`);
}

function seedState(db: Db, conceptId: string, stage: 1 | 2 | 3 | 4, now: Date): void {
  const result = getScheduler(0.9, false).next(createEmptyCard(now), now, Rating.Good);
  const state: ConceptState = {
    conceptId,
    stage,
    fsrs: result.card,
    dueAt: result.card.due.toISOString(),
    lastReviewedAt: now.toISOString(),
    reviewCount: 1,
    lapseCount: 0,
    lastConfidence: "solid",
    origin: "study",
    createdAt: now.toISOString(),
  };
  upsertConceptState(db, state);
}

function stateOf(db: Db, conceptId: string): ConceptState {
  const s = getConceptState(db, conceptId);
  if (!s) {
    throw new Error(`no state for ${conceptId}`);
  }
  return s;
}

describe("scheduler: FSRS + 4-stage mastery ladder", () => {
  const now = T0;
  const base = (stage: 1 | 2 | 3 | 4): ConceptState => {
    const card = getScheduler(0.9, false).next(createEmptyCard(now), now, Rating.Good).card;
    return {
      conceptId: "x",
      stage,
      fsrs: card,
      dueAt: card.due.toISOString(),
      lastReviewedAt: now.toISOString(),
      reviewCount: 1,
      lapseCount: 0,
      lastConfidence: "solid",
      origin: "study",
      createdAt: now.toISOString(),
    };
  };
  const later = new Date(now.getTime() + 3 * DAY_MS);

  test("solid + wrong demotes one stage, rates Again and relapses in 10 minutes", () => {
    const r = computeReview({
      current: base(3),
      correct: false,
      confidence: "solid",
      isProveIt: false,
      desiredRetention: 0.9,
      now: later,
    });
    expect(r.previousStage).toBe(3);
    expect(r.newStage).toBe(2);
    expect(r.rating).toBe(Rating.Again);
    expect(r.dueAt.getTime() - later.getTime()).toBe(RELAPSE_DELAY_MS);
    expect(r.lapsed).toBe(true);
    const floor = computeReview({
      current: base(1),
      correct: false,
      confidence: "solid",
      isProveIt: false,
      desiredRetention: 0.9,
      now: later,
    });
    expect(floor.newStage).toBe(1);
  });

  test("guess or unsure + correct keeps the stage and rates Hard", () => {
    for (const confidence of ["guess", "unsure"] as const) {
      const r = computeReview({
        current: base(2),
        correct: true,
        confidence,
        isProveIt: false,
        desiredRetention: 0.9,
        now: later,
      });
      expect(r.newStage).toBe(2);
      expect(r.rating).toBe(Rating.Hard);
    }
  });

  test("solid + correct promotes one stage with Good, Easy at stage 4", () => {
    const up = computeReview({
      current: base(2),
      correct: true,
      confidence: "solid",
      isProveIt: false,
      desiredRetention: 0.9,
      now: later,
    });
    expect(up.newStage).toBe(3);
    expect(up.rating).toBe(Rating.Good);
    expect(up.fsrs.stability).toBeGreaterThan(base(2).fsrs.stability);
    const top = computeReview({
      current: base(4),
      correct: true,
      confidence: "solid",
      isProveIt: false,
      desiredRetention: 0.9,
      now: later,
    });
    expect(top.newStage).toBe(4);
    expect(top.rating).toBe(Rating.Easy);
    const fresh = computeReview({
      current: null,
      correct: true,
      confidence: "solid",
      isProveIt: false,
      desiredRetention: 0.9,
      now,
    });
    expect(fresh.previousStage).toBe(1);
    expect(fresh.newStage).toBe(2);
  });

  test("Prove It + correct jumps straight to stage 3 with high stability", () => {
    const r = computeReview({
      current: null,
      correct: true,
      confidence: "guess",
      isProveIt: true,
      desiredRetention: 0.9,
      now,
    });
    expect(r.newStage).toBe(3);
    expect(r.rating).toBe(Rating.Good);
    expect(r.fsrs.stability).toBeGreaterThanOrEqual(10);
    expect(r.intervalDays).toBeGreaterThanOrEqual(10);
  });

  test("governor caps new concepts per day and pacing reacts to the exam date", () => {
    expect(newConceptAllowance(3, 0)).toBe(3);
    expect(newConceptAllowance(3, 5)).toBe(0);
    const behind = computePacing({
      examDate: new Date(now.getTime() + 10 * DAY_MS).toISOString(),
      conceptsTotal: 12,
      conceptsMastered: 0,
      masteredLast14Days: 0,
      firstReviewAt: null,
      reviewDays: [],
      now,
    });
    expect(behind.state).toBe("behind");
    expect(behind.daysRemaining).toBe(10);
    expect(behind.requiredPerDay).toBe(1.2);
    const ahead = computePacing({
      examDate: new Date(now.getTime() + 100 * DAY_MS).toISOString(),
      conceptsTotal: 12,
      conceptsMastered: 6,
      masteredLast14Days: 6,
      firstReviewAt: new Date(now.getTime() - 3 * DAY_MS).toISOString(),
      reviewDays: ["2026-06-01", "2026-05-31", "2026-05-30", "2026-05-28"],
      now,
    });
    expect(ahead.state).toBe("ahead");
    expect(ahead.streakDays).toBe(3);
    const none = computePacing({
      examDate: null,
      conceptsTotal: 12,
      conceptsMastered: 0,
      masteredLast14Days: 0,
      firstReviewAt: null,
      reviewDays: [],
      now,
    });
    expect(none.state).toBe("no_target");
    expect(none.requiredPerDay).toBeNull();
  });

  test("readiness is weighted by domain weight midpoints", () => {
    const catalog = buildCatalog(FIXTURE);
    const states = new Map<string, ConceptState>();
    expect(readinessScore(catalog, states, 0.9, now)).toBe(0);
    for (const c of FIXTURE.concepts.filter((c) => c.domainId === "architecture-services")) {
      states.set(c.id, { ...base(4), conceptId: c.id });
    }
    const archOnly = readinessScore(catalog, states, 0.9, now);
    expect(archOnly).toBe(Math.round((100 * 37.5) / 97.5));
    for (const c of FIXTURE.concepts) {
      states.set(c.id, { ...base(4), conceptId: c.id });
    }
    expect(readinessScore(catalog, states, 0.9, now)).toBe(100);
    const allStage2 = new Map(FIXTURE.concepts.map((c) => [c.id, { ...base(2), conceptId: c.id }]));
    expect(readinessScore(catalog, allStage2, 0.9, now)).toBeLessThan(40);
  });

  test("domain allocation follows weights and never exceeds availability", () => {
    const catalog = buildCatalog(FIXTURE);
    const available = new Map([
      ["cloud-concepts", 10],
      ["architecture-services", 10],
      ["management-governance", 10],
    ] as const);
    const alloc = allocateByWeight(catalog, 18, new Map(available));
    expect([...alloc.values()].reduce((a, b) => a + b, 0)).toBe(18);
    expect(alloc.get("architecture-services")).toBeGreaterThan(alloc.get("cloud-concepts") ?? 0);
    const capped = allocateByWeight(
      catalog,
      18,
      new Map([
        ["cloud-concepts", 4],
        ["architecture-services", 4],
        ["management-governance", 4],
      ] as const),
    );
    expect([...capped.values()]).toEqual([4, 4, 4]);
  });
});

describe("local deterministic card engine", () => {
  const catalog = buildCatalog(FIXTURE);
  const spec = (format: StudyCard["format"], nonce = 0, conceptId = "app-service") => ({
    cardId: `card-${format}-${nonce}`,
    conceptId,
    format,
    stage: 1 as const,
    isProveIt: false,
    isConfusionDrill: false,
    nonce,
    focusConceptIds: [],
    misconceptions: [],
    locale: "en" as const,
  });

  test("generates playable cards for all 5 formats", () => {
    for (const format of [
      "mental_model",
      "contrast_drill",
      "exam_mcq",
      "yes_no_triplet",
      "adversarial_trap",
    ] as const) {
      const { card, answerKey } = generateLocalCard(catalog, spec(format));
      expect(card.format).toBe(format);
      expect(answerKey.format).toBe(format);
      expect(card.source).toBe("local");
      expect(card.prompt.length).toBeGreaterThan(10);
      if (card.format === "contrast_drill" && answerKey.format === "contrast_drill") {
        expect(card.items.length).toBeGreaterThanOrEqual(4);
        expect(card.choices.map((c) => c.conceptId)).toContain("app-service");
        const ids = new Set(card.choices.map((c) => c.conceptId));
        expect(Object.values(answerKey.mapping).every((id) => ids.has(id))).toBe(true);
        expect(card.items.some((i) => /app service/i.test(i.text))).toBe(false);
      }
      if (card.format === "exam_mcq" && answerKey.format === "exam_mcq") {
        expect(card.options.length).toBe(4);
        expect(answerKey.correctOptionIds.length).toBe(1);
      }
      if (card.format === "yes_no_triplet" && answerKey.format === "yes_no_triplet") {
        expect(card.statements.length).toBe(3);
        expect(answerKey.answers.includes(true)).toBe(true);
        expect(answerKey.answers.includes(false)).toBe(true);
      }
      if (card.format === "adversarial_trap" && answerKey.format === "adversarial_trap") {
        expect(card.flawedClaim).toContain("App Service");
        expect(answerKey.confusedWithConceptId).toBe("functions");
      }
      if (card.format === "mental_model") {
        expect(card.expectedKeyPoints.length).toBe(3);
      }
    }
  });

  test("is deterministic per nonce but varies phrasing across nonces", () => {
    const a = generateLocalCard(catalog, spec("exam_mcq", 0));
    const b = generateLocalCard(catalog, spec("exam_mcq", 0));
    const c = generateLocalCard(catalog, spec("exam_mcq", 1));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.card.format === "exam_mcq" && c.card.format === "exam_mcq").toBe(true);
    if (a.card.format === "exam_mcq" && c.card.format === "exam_mcq") {
      expect(a.card.scenario).not.toBe(c.card.scenario);
    }
    const multi = generateLocalCard(catalog, spec("exam_mcq", 2));
    expect(multi.card.format === "exam_mcq" && multi.card.multiSelect).toBe(true);
  });

  test("objective grading: MCQ, contrast drill and yes/no with zero partial credit", () => {
    const mcq = generateLocalCard(catalog, spec("exam_mcq", 0));
    if (mcq.answerKey.format !== "exam_mcq") {
      throw new Error("bad key");
    }
    expect(
      gradeObjective(catalog, mcq.card, mcq.answerKey, correctAnswer(mcq.card, mcq.answerKey))
        .correct,
    ).toBe(true);
    const wrongMcq = gradeObjective(
      catalog,
      mcq.card,
      mcq.answerKey,
      wrongAnswer(mcq.card, mcq.answerKey),
    );
    expect(wrongMcq.correct).toBe(false);
    expect(wrongMcq.confusedWithConceptId).not.toBeNull();

    const yn = generateLocalCard(catalog, spec("yes_no_triplet", 3));
    if (yn.answerKey.format !== "yes_no_triplet") {
      throw new Error("bad key");
    }
    const [a, b, c] = yn.answerKey.answers;
    const twoOfThree = gradeObjective(catalog, yn.card, yn.answerKey, {
      format: "yes_no_triplet",
      answers: [a, b, !c],
    });
    expect(twoOfThree.correct).toBe(false);
    expect(twoOfThree.score).toBe(0);
    const perfect = gradeObjective(catalog, yn.card, yn.answerKey, {
      format: "yes_no_triplet",
      answers: [a, b, c],
    });
    expect(perfect.score).toBe(1);

    const drill = generateLocalCard(catalog, spec("contrast_drill", 0));
    if (drill.answerKey.format !== "contrast_drill") {
      throw new Error("bad key");
    }
    const wrongDrill = gradeObjective(
      catalog,
      drill.card,
      drill.answerKey,
      wrongAnswer(drill.card, drill.answerKey),
    );
    expect(wrongDrill.correct).toBe(false);
    expect(wrongDrill.misconceptionTag).toMatch(/^confused-with:/);
  });

  test("each answer explains itself once the card is graded", () => {
    const mcq = generateLocalCard(catalog, spec("exam_mcq", 0));
    if (mcq.card.format !== "exam_mcq" || mcq.answerKey.format !== "exam_mcq") {
      throw new Error("bad card");
    }
    const single = explainObjective(catalog, mcq.card, mcq.answerKey);
    if (single?.format !== "exam_mcq") {
      throw new Error("bad breakdown");
    }
    expect(single.options.map((o) => o.id)).toEqual(mcq.card.options.map((o) => o.id));
    expect(single.options.filter((o) => o.correct).map((o) => o.id)).toEqual(
      mcq.answerKey.correctOptionIds,
    );
    expect(single.explanation).toBeNull();
    for (const option of single.options) {
      const text = mcq.card.options.find((o) => o.id === option.id)?.text ?? "";
      expect(option.why).toBeTruthy();
      expect(option.why?.startsWith(`${text}:`)).toBe(false);
    }

    const multi = generateLocalCard(catalog, spec("exam_mcq", 2));
    if (multi.answerKey.format !== "exam_mcq") {
      throw new Error("bad key");
    }
    const several = explainObjective(catalog, multi.card, multi.answerKey);
    if (several?.format !== "exam_mcq") {
      throw new Error("bad breakdown");
    }
    expect(several.explanation).toBe(multi.answerKey.explanation);
    expect(several.options.filter((o) => o.correct).every((o) => o.why === null)).toBe(true);
    expect(
      several.options.filter((o) => !o.correct).every((o) => o.why?.startsWith("This describes ")),
    ).toBe(true);

    const yn = generateLocalCard(catalog, spec("yes_no_triplet", 3));
    if (yn.answerKey.format !== "yes_no_triplet") {
      throw new Error("bad key");
    }
    const triplet = explainObjective(catalog, yn.card, yn.answerKey);
    if (triplet?.format !== "yes_no_triplet") {
      throw new Error("bad breakdown");
    }
    expect(triplet.statements.map((s) => s.answer)).toEqual([...yn.answerKey.answers]);
    expect(triplet.statements.every((s) => (s.why === null) === s.answer)).toBe(true);

    const drill = generateLocalCard(catalog, spec("contrast_drill", 0));
    if (drill.answerKey.format !== "contrast_drill") {
      throw new Error("bad key");
    }
    expect(explainObjective(catalog, drill.card, drill.answerKey)).toEqual({
      format: "contrast_drill",
      mapping: drill.answerKey.mapping,
      explanation: drill.answerKey.explanation,
    });
  });

  test("free-text grading covers key points and asks one Socratic follow-up when partial", () => {
    const mm = generateLocalCard(catalog, spec("mental_model", 0));
    if (mm.answerKey.format !== "mental_model") {
      throw new Error("bad key");
    }
    const concept = catalog.byId.get("app-service") as SyllabusConcept;
    const full = gradeLocalFreeText(catalog, concept, mm.answerKey, fullText(mm.answerKey), true);
    expect(full.score).toBeGreaterThanOrEqual(0.85);
    expect(full.followUpPrompt).toBeNull();
    const partialText = mm.answerKey.keyPoints
      .slice(0, 2)
      .map((p) => p.text)
      .join(" ");
    const partial = gradeLocalFreeText(catalog, concept, mm.answerKey, partialText, true);
    expect(partial.score).toBeGreaterThanOrEqual(0.4);
    expect(partial.score).toBeLessThan(0.85);
    expect(partial.followUpPrompt).toContain("App Service");
    const empty = gradeLocalFreeText(catalog, concept, mm.answerKey, "no idea", true);
    expect(empty.score).toBe(0);
    expect(empty.followUpPrompt).toBeNull();
  });

  test("Gemini engine produces grounded cards and falls back locally on failure", async () => {
    const ok = new GeminiAiEngine(catalog, async () =>
      JSON.stringify({
        prompt: "Explain App Service like a cloud architect.",
        expectedKeyPoints: ["Fully managed web hosting", "Deployment slots", "App Service plans"],
        explanation: "App Service is a managed PaaS host.",
      }),
    );
    const card = await ok.generateCard(spec("mental_model"));
    expect(card.card.source).toBe("gemini");
    expect(ok.isGeminiConfigured()).toBe(true);
    const broken = new GeminiAiEngine(catalog, async () => {
      throw new Error("quota exceeded");
    });
    const fallback = await broken.generateCard(spec("yes_no_triplet"));
    expect(fallback.card.source).toBe("local");
    const invalid = new GeminiAiEngine(catalog, async () => JSON.stringify({ nope: true }));
    expect((await invalid.generateCard(spec("contrast_drill"))).card.source).toBe("local");
    const grader = new GeminiAiEngine(catalog, async () =>
      JSON.stringify({
        score: 0.6,
        feedback: "Half way there.",
        missingPoints: ["Deployment slots"],
        followUpPrompt: "How would you test a release without downtime?",
      }),
    );
    if (card.answerKey.format !== "mental_model" || card.card.format !== "mental_model") {
      throw new Error("bad key");
    }
    const graded = await grader.gradeFreeText({
      concept: catalog.byId.get("app-service") as SyllabusConcept,
      card: card.card,
      answerKey: card.answerKey,
      text: "It hosts web apps.",
      locale: "en",
    });
    expect(graded.score).toBe(0.6);
    expect(graded.followUpPrompt).toBe("How would you test a release without downtime?");
  });
});

describe("HTTP API", () => {
  test("health, settings GET and PATCH", async () => {
    const h = harness();
    const health = await h.call<HealthResponse>("GET", "/api/health");
    expect(health.status).toBe(200);
    expect(health.body.dbOk).toBe(true);
    expect(health.body.geminiConfigured).toBe(false);
    const s = await h.call<AppSettings>("GET", "/api/settings");
    expect(s.body.dailyNewConcepts).toBe(3);
    expect(s.body.dailyReviewLimit).toBe(20);
    expect(s.body.desiredRetention).toBe(0.9);
    expect(s.body.locale).toBe("en");
    expect(s.body.geminiConfigured).toBe(false);
    expect(s.body.geminiModel).toBe("gemini-2.5-flash");
    expect(new Date(s.body.examDate ?? 0).getTime()).toBe(T0.getTime() + 180 * DAY_MS);
    const patched = await h.call<AppSettings>("PATCH", "/api/settings", {
      dailyNewConcepts: 5,
      locale: "fr",
      examDate: "2027-01-15",
      desiredRetention: 0.85,
    });
    expect(patched.status).toBe(200);
    expect(patched.body.dailyNewConcepts).toBe(5);
    expect(patched.body.locale).toBe("fr");
    expect(patched.body.desiredRetention).toBe(0.85);
    expect(patched.body.examDate).toBe("2027-01-15T00:00:00.000Z");
    expect((await h.call("PATCH", "/api/settings", { desiredRetention: 2 })).status).toBe(400);
    expect((await h.call("PATCH", "/api/settings", { geminiConfigured: true })).status).toBe(400);
    const cleared = await h.call<AppSettings>("PATCH", "/api/settings", { examDate: null });
    expect(cleared.body.examDate).toBeNull();
    expect((await h.call("GET", "/api/nope")).status).toBe(404);
  });

  test("PIN auth blocks /api/* until login, health stays open", async () => {
    const h = harness({ pin: "4321" });
    expect((await h.call("GET", "/api/dashboard")).status).toBe(401);
    expect((await h.call("GET", "/api/health")).status).toBe(200);
    const status = await h.call<{ pinRequired: boolean; authenticated: boolean }>(
      "GET",
      "/api/auth/status",
    );
    expect(status.body).toEqual({ pinRequired: true, authenticated: false });
    expect((await h.call("POST", "/api/auth/login", { pin: "0000" })).status).toBe(401);
    const login = await h.call("POST", "/api/auth/login", { pin: "4321" });
    expect(login.status).toBe(200);
    const setCookie = login.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    const cookie = setCookie.split(";")[0] ?? "";
    expect(cookie.startsWith("az900_session=")).toBe(true);
    expect((await h.call("GET", "/api/dashboard", undefined, cookie)).status).toBe(200);
    expect((await h.call("GET", "/api/dashboard", undefined, `${cookie}x`)).status).toBe(401);
    const after = await h.call<{ authenticated: boolean }>(
      "GET",
      "/api/auth/status",
      undefined,
      cookie,
    );
    expect(after.body.authenticated).toBe(true);
    const logout = await h.call("POST", "/api/auth/logout", undefined, cookie);
    expect(logout.headers.get("set-cookie") ?? "").toContain("Max-Age=0");
    h.clock.now = new Date(T0.getTime() + 31 * DAY_MS);
    expect((await h.call("GET", "/api/dashboard", undefined, cookie)).status).toBe(401);
  });

  test("PIN login is rate limited", async () => {
    const h = harness({ pin: "4321" });
    for (let i = 0; i < 5; i += 1) {
      expect((await h.call("POST", "/api/auth/login", { pin: "bad" })).status).toBe(401);
    }
    expect((await h.call("POST", "/api/auth/login", { pin: "4321" })).status).toBe(429);
  });

  test("no PIN means the API is open", async () => {
    const h = harness();
    expect((await h.call("GET", "/api/dashboard")).status).toBe(200);
    const status = await h.call<{ pinRequired: boolean; authenticated: boolean }>(
      "GET",
      "/api/auth/status",
    );
    expect(status.body).toEqual({ pinRequired: false, authenticated: true });
  });

  test("calibration start → submit seeds stages 1–3 and marks calibrated", async () => {
    const h = harness();
    const start = await h.call<CalibrationStartResponse>("POST", "/api/calibration/start");
    expect(start.status).toBe(200);
    const probes = start.body.probes;
    expect(probes.length).toBe(12);
    for (const domain of FIXTURE.domains) {
      expect(probes.filter((p) => p.domainId === domain.id).length).toBe(4);
    }
    expect(new Set(probes.map((p) => p.card.format))).toEqual(
      new Set(["exam_mcq", "yes_no_triplet"]),
    );
    const keys = h.db
      .query<{ answer_keys_json: string }, { id: string }>(
        "SELECT answer_keys_json FROM calibration_sessions WHERE id = $id",
      )
      .get({ id: start.body.sessionId });
    const keyMap = JSON.parse(keys?.answer_keys_json ?? "{}") as Record<string, AnswerKey>;
    const plan = probes.map((p, i) => {
      const key = keyMap[p.id] as AnswerKey;
      const mode = i % 3;
      const answer = mode === 2 ? wrongAnswer(p.card, key) : correctAnswer(p.card, key);
      const confidence = mode === 0 ? "solid" : mode === 1 ? "unsure" : "solid";
      return { probe: p, mode, answer, confidence };
    });
    const submit = await h.call<CalibrationSummary>("POST", "/api/calibration/submit", {
      sessionId: start.body.sessionId,
      answers: plan.map((p) => ({
        probeId: p.probe.id,
        answer: p.answer,
        confidence: p.confidence,
        elapsedMs: 4000,
      })),
    });
    expect(submit.status).toBe(200);
    const summary = submit.body;
    expect(summary.totalProbes).toBe(12);
    expect(summary.correctCount).toBe(8);
    expect(summary.domainScores.reduce((s, d) => s + d.total, 0)).toBe(12);
    for (const p of plan) {
      const expected = p.mode === 0 ? 3 : p.mode === 1 ? 2 : 1;
      expect(summary.seededStages[p.probe.conceptId]).toBe(expected);
      expect(stateOf(h.db, p.probe.conceptId).stage).toBe(expected);
    }
    expect(summary.overconfidentConceptIds.sort()).toEqual(
      plan
        .filter((p) => p.mode === 2)
        .map((p) => p.probe.conceptId)
        .sort(),
    );
    const dash = await h.call<DashboardData>("GET", "/api/dashboard");
    expect(dash.body.calibrated).toBe(true);
    const again = await h.call("POST", "/api/calibration/submit", {
      sessionId: start.body.sessionId,
      answers: [],
    });
    expect(again.status).toBe(409);
    expect(
      (await h.call("POST", "/api/calibration/submit", { sessionId: "x", answers: [] })).status,
    ).toBe(404);
  });

  test("study next → submit → followup → prove-it", async () => {
    const h = harness();
    const first = await h.call<NextCardResponse>("GET", "/api/study/next");
    expect(first.status).toBe(200);
    expect(first.body.newCount).toBe(3);
    expect(first.body.dueCount).toBe(0);
    const card = first.body.card as StudyCard;
    expect(card.format).toBe("mental_model");
    expect(card.stage).toBe(1);
    const repeat = await h.call<NextCardResponse>("GET", "/api/study/next");
    expect(repeat.body.card?.id).toBe(card.id);
    const graded = await h.call<GradeResult>("POST", "/api/study/submit", {
      cardId: card.id,
      answer: correctAnswer(card, keyOf(h.db, card.id)),
      confidence: "solid",
      elapsedMs: 12000,
    });
    expect(graded.status).toBe(200);
    expect(graded.body.correct).toBe(true);
    expect(graded.body.needsFollowUp).toBe(false);
    expect(graded.body.previousStage).toBe(1);
    expect(graded.body.newStage).toBe(2);
    expect(new Date(graded.body.nextDueAt).getTime()).toBeGreaterThan(T0.getTime());
    expect(graded.body.conceptLearnUrl).toContain("learn.microsoft.com");
    expect(
      (
        await h.call("POST", "/api/study/submit", {
          cardId: card.id,
          answer: correctAnswer(card, keyOf(h.db, card.id)),
          confidence: "solid",
          elapsedMs: 1,
        })
      ).status,
    ).toBe(409);

    const second = await h.call<NextCardResponse>("GET", "/api/study/next");
    const c2 = second.body.card as StudyCard;
    expect(c2.conceptId).not.toBe(card.conceptId);
    const key2 = keyOf(h.db, c2.id);
    if (key2.format !== "mental_model") {
      throw new Error("expected mental model");
    }
    const partial = await h.call<GradeResult>("POST", "/api/study/submit", {
      cardId: c2.id,
      answer: {
        format: "mental_model",
        text: key2.keyPoints
          .slice(0, 2)
          .map((p) => p.text)
          .join(" "),
      },
      confidence: "solid",
      elapsedMs: 9000,
    });
    expect(partial.body.needsFollowUp).toBe(true);
    expect(partial.body.followUpPrompt).toBeTruthy();
    expect(partial.body.newStage).toBe(partial.body.previousStage);
    expect(getConceptState(h.db, c2.conceptId)).toBeNull();
    const repaired = await h.call<GradeResult>("POST", "/api/study/followup", {
      cardId: c2.id,
      text: `${key2.keyPoints[2]?.text ?? ""} ${key2.keywords.join(" ")}`,
    });
    expect(repaired.status).toBe(200);
    expect(repaired.body.needsFollowUp).toBe(false);
    expect(repaired.body.correct).toBe(true);
    expect(repaired.body.newStage).toBe(1);
    expect(stateOf(h.db, c2.conceptId).lastConfidence).toBe("solid");
    expect(
      (await h.call("POST", "/api/study/followup", { cardId: c2.id, text: "again" })).status,
    ).toBe(409);

    const proveTarget = "rbac";
    const prove = await h.call<StudyCard>("POST", "/api/study/prove-it", {
      conceptId: proveTarget,
    });
    expect(prove.status).toBe(200);
    expect(prove.body.format).toBe("adversarial_trap");
    expect(prove.body.isProveIt).toBe(true);
    expect(prove.body.stage).toBe(4);
    const proven = await h.call<GradeResult>("POST", "/api/study/submit", {
      cardId: prove.body.id,
      answer: correctAnswer(prove.body, keyOf(h.db, prove.body.id)),
      confidence: "solid",
      elapsedMs: 20000,
    });
    expect(proven.body.correct).toBe(true);
    expect(proven.body.newStage).toBe(3);
    expect(proven.body.intervalDays).toBeGreaterThanOrEqual(10);
    expect(stateOf(h.db, proveTarget).stage).toBe(3);
    expect(
      (await h.call("POST", "/api/study/prove-it", { conceptId: "does-not-exist" })).status,
    ).toBe(404);
    expect(
      (
        await h.call("POST", "/api/study/submit", {
          cardId: "x",
          answer: { format: "exam_mcq", selectedOptionIds: [] },
          confidence: "bogus",
          elapsedMs: 1,
        })
      ).status,
    ).toBe(400);
  });

  test("solid + wrong demotes through the API and the governor caps new concepts", async () => {
    const h = harness();
    await h.call("PATCH", "/api/settings", { dailyNewConcepts: 2 });
    seedState(h.db, "functions", 3, new Date(T0.getTime() - 20 * DAY_MS));
    const due = await h.call<NextCardResponse>("GET", "/api/study/next");
    expect(due.body.dueCount).toBe(1);
    const dueCard = due.body.card as StudyCard;
    expect(dueCard.conceptId).toBe("functions");
    expect(["exam_mcq", "yes_no_triplet"]).toContain(dueCard.format);
    const demoted = await h.call<GradeResult>("POST", "/api/study/submit", {
      cardId: dueCard.id,
      answer: wrongAnswer(dueCard, keyOf(h.db, dueCard.id)),
      confidence: "solid",
      elapsedMs: 5000,
    });
    expect(demoted.body.correct).toBe(false);
    expect(demoted.body.previousStage).toBe(3);
    expect(demoted.body.newStage).toBe(2);
    expect(new Date(demoted.body.nextDueAt).getTime() - T0.getTime()).toBe(10 * MINUTE_MS);
    for (let i = 0; i < 2; i += 1) {
      const next = await h.call<NextCardResponse>("GET", "/api/study/next");
      const c = next.body.card as StudyCard;
      await h.call("POST", "/api/study/submit", {
        cardId: c.id,
        answer: correctAnswer(c, keyOf(h.db, c.id)),
        confidence: "guess",
        elapsedMs: 1000,
      });
    }
    const capped = await h.call<NextCardResponse>("GET", "/api/study/next");
    expect(capped.body.newCount).toBe(0);
    expect(capped.body.card).toBeNull();
    h.clock.now = new Date(T0.getTime() + 11 * MINUTE_MS);
    const queue = await h.call<NextCardResponse>("GET", "/api/study/next");
    expect(queue.body.dueCount).toBe(3);
    const relapse = await h.call<NextCardResponse>("GET", "/api/study/next?conceptId=functions");
    expect(relapse.body.card?.conceptId).toBe("functions");
    expect(relapse.body.card?.format).toBe("contrast_drill");
  });

  test("confusions are recorded, listed and drilled with ?mode=confusion", async () => {
    const h = harness();
    expect(
      (await h.call<NextCardResponse>("GET", "/api/study/next?mode=confusion")).body.card,
    ).toBeNull();
    seedState(h.db, "app-service", 2, new Date(T0.getTime() - 20 * DAY_MS));
    const next = await h.call<NextCardResponse>("GET", "/api/study/next?conceptId=app-service");
    const card = next.body.card as StudyCard;
    expect(card.format).toBe("contrast_drill");
    const graded = await h.call<GradeResult>("POST", "/api/study/submit", {
      cardId: card.id,
      answer: wrongAnswer(card, keyOf(h.db, card.id)),
      confidence: "solid",
      elapsedMs: 3000,
    });
    expect(graded.body.correct).toBe(false);
    const partner = graded.body.confusedWithConceptId;
    expect(partner).not.toBeNull();
    expect(graded.body.misconceptionTag).toBe(`confused-with:${partner}`);
    const matrix = await h.call<ConfusionMatrixResponse>("GET", "/api/confusions");
    expect(matrix.body.edges).toHaveLength(1);
    expect(matrix.body.edges[0]).toMatchObject({
      conceptId: "app-service",
      confusedWithConceptId: partner,
      count: 1,
      resolved: false,
    });
    expect(matrix.body.concepts.map((c) => c.id).sort()).toEqual(
      ["app-service", partner as string].sort(),
    );
    const dash = await h.call<DashboardData>("GET", "/api/dashboard");
    expect(
      dash.body.concepts.find((c) => c.conceptId === "app-service")?.confusedWithConceptIds,
    ).toEqual([partner as string]);
    const drill = await h.call<NextCardResponse>("GET", "/api/study/next?mode=confusion");
    const drillCard = drill.body.card as StudyCard;
    expect(drillCard.isConfusionDrill).toBe(true);
    expect(drillCard.format).toBe("contrast_drill");
    if (drillCard.format === "contrast_drill") {
      expect(drillCard.choices.map((c) => c.conceptId).sort()).toEqual(
        ["app-service", partner as string].sort(),
      );
    }
    const stageBefore = stateOf(h.db, "app-service").stage;
    const fixed = await h.call<GradeResult>("POST", "/api/study/submit", {
      cardId: drillCard.id,
      answer: correctAnswer(drillCard, keyOf(h.db, drillCard.id)),
      confidence: "solid",
      elapsedMs: 3000,
    });
    expect(fixed.body.correct).toBe(true);
    expect(fixed.body.newStage).toBe(stageBefore);
    expect(listConfusions(h.db, true)).toHaveLength(0);
    const resolved = await h.call<ConfusionMatrixResponse>("GET", "/api/confusions");
    expect(resolved.body.edges[0]?.resolved).toBe(true);
  });

  test("dashboard reports weighted readiness, domains and pacing", async () => {
    const h = harness();
    const empty = await h.call<DashboardData>("GET", "/api/dashboard");
    expect(empty.body.readinessScore).toBe(0);
    expect(empty.body.concepts).toHaveLength(12);
    expect(empty.body.domains.map((d) => d.conceptCount)).toEqual([4, 4, 4]);
    expect(empty.body.pacing.conceptsTotal).toBe(12);
    expect(empty.body.pacing.daysRemaining).toBe(180);
    await h.call("PATCH", "/api/settings", {
      examDate: new Date(T0.getTime() + 10 * DAY_MS).toISOString(),
    });
    const behind = await h.call<DashboardData>("GET", "/api/dashboard");
    expect(behind.body.pacing.state).toBe("behind");
    expect(behind.body.pacing.requiredPerDay).toBe(1.2);
    for (const c of FIXTURE.concepts.filter((c) => c.domainId === "architecture-services")) {
      seedState(h.db, c.id, 4, T0);
    }
    const arch = await h.call<DashboardData>("GET", "/api/dashboard");
    expect(arch.body.readinessScore).toBe(38);
    const archDomain = arch.body.domains.find((d) => d.domainId === "architecture-services");
    expect(archDomain?.masteryRatio).toBe(1);
    expect(archDomain?.stageCounts[4]).toBe(4);
    expect(arch.body.pacing.conceptsMastered).toBe(4);
    const noTarget = await h.call<AppSettings>("PATCH", "/api/settings", { examDate: null });
    expect(noTarget.body.examDate).toBeNull();
    const none = await h.call<DashboardData>("GET", "/api/dashboard");
    expect(none.body.pacing.state).toBe("no_target");
  });

  test("mock exam start → submit → history with scaled score and no Yes/No partial credit", async () => {
    const h = harness();
    const start = await h.call<MockExamStartResponse>("POST", "/api/mock/start");
    expect(start.status).toBe(200);
    expect(start.body.durationMinutes).toBe(45);
    expect(start.body.questions).toHaveLength(12);
    const formats = new Set(start.body.questions.map((q) => q.card.format));
    expect(formats).toEqual(new Set(["exam_mcq", "yes_no_triplet"]));
    const keysRow = h.db
      .query<{ answer_keys_json: string }, { id: string }>(
        "SELECT answer_keys_json FROM mock_exams WHERE id = $id",
      )
      .get({ id: start.body.examId });
    const keys = JSON.parse(keysRow?.answer_keys_json ?? "{}") as Record<string, AnswerKey>;
    const perfect = await h.call<MockExamResult>("POST", "/api/mock/submit", {
      examId: start.body.examId,
      answers: start.body.questions.map((q) => ({
        questionId: q.id,
        answer: correctAnswer(q.card, keys[q.id] as AnswerKey),
        flagged: false,
      })),
    });
    expect(perfect.status).toBe(200);
    expect(perfect.body.scaledScore).toBe(1000);
    expect(perfect.body.passed).toBe(true);
    expect(perfect.body.correctCount).toBe(12);
    expect(
      (await h.call("POST", "/api/mock/submit", { examId: start.body.examId, answers: [] })).status,
    ).toBe(409);

    h.clock.now = new Date(T0.getTime() + 60 * MINUTE_MS);
    const second = await h.call<MockExamStartResponse>("POST", "/api/mock/start");
    const keys2 = JSON.parse(
      h.db
        .query<{ answer_keys_json: string }, { id: string }>(
          "SELECT answer_keys_json FROM mock_exams WHERE id = $id",
        )
        .get({ id: second.body.examId })?.answer_keys_json ?? "{}",
    ) as Record<string, AnswerKey>;
    const yesNoQuestion = second.body.questions.find((q) => q.card.format === "yes_no_triplet");
    const answers = second.body.questions.map((q) => {
      const key = keys2[q.id] as AnswerKey;
      if (q.id === yesNoQuestion?.id && key.format === "yes_no_triplet") {
        const [a, b, c] = key.answers;
        return {
          questionId: q.id,
          answer: { format: "yes_no_triplet", answers: [a, b, !c] },
          flagged: true,
        };
      }
      return { questionId: q.id, answer: correctAnswer(q.card, key), flagged: false };
    });
    const oneOff = await h.call<MockExamResult>("POST", "/api/mock/submit", {
      examId: second.body.examId,
      answers,
    });
    expect(oneOff.body.correctCount).toBe(11);
    expect(oneOff.body.scaledScore).toBe(Math.round(100 + (900 * 11) / 12));
    expect(oneOff.body.questions.find((q) => q.questionId === yesNoQuestion?.id)?.correct).toBe(
      false,
    );

    h.clock.now = new Date(T0.getTime() + 120 * MINUTE_MS);
    const third = await h.call<MockExamStartResponse>("POST", "/api/mock/start");
    const failed = await h.call<MockExamResult>("POST", "/api/mock/submit", {
      examId: third.body.examId,
      answers: [],
    });
    expect(failed.body.scaledScore).toBe(100);
    expect(failed.body.passed).toBe(false);

    const history = await h.call<MockExamResult[]>("GET", "/api/mock/history");
    expect(history.body.map((r) => r.examId)).toEqual([
      third.body.examId,
      second.body.examId,
      start.body.examId,
    ]);
  });

  test("prefetch buffer pre-generates up to 5 cards without duplicates", async () => {
    const h = harness({ prefetch: true });
    await h.call("PATCH", "/api/settings", { dailyNewConcepts: 10 });
    await h.ctx.prefetch.idle();
    const first = await h.call<NextCardResponse>("GET", "/api/study/next");
    await h.ctx.prefetch.idle();
    expect(countBuffered(h.db)).toBe(4);
    const perConcept = h.db
      .query<{ n: number }, []>(
        "SELECT MAX(c) AS n FROM (SELECT COUNT(*) AS c FROM active_cards WHERE status IN ('buffered','served') GROUP BY concept_id)",
      )
      .get();
    expect(perConcept?.n).toBe(1);
    const card = first.body.card as StudyCard;
    await h.call("POST", "/api/study/submit", {
      cardId: card.id,
      answer: correctAnswer(card, keyOf(h.db, card.id)),
      confidence: "solid",
      elapsedMs: 1000,
    });
    await h.ctx.prefetch.idle();
    const buffered = h.db
      .query<{ id: string }, []>("SELECT id FROM active_cards WHERE status = 'buffered' LIMIT 1")
      .get();
    const next = await h.call<NextCardResponse>("GET", "/api/study/next");
    expect(next.body.card?.id).toBe(buffered?.id as string);
    await h.ctx.prefetch.idle();
    expect(countBuffered(h.db)).toBeLessThanOrEqual(5);
  });
});

describe("config", () => {
  test("applies defaults and treats empty secrets as absent", () => {
    const cfg = loadConfig({ GEMINI_API_KEY: "  ", APP_PIN: "" });
    expect(cfg.port).toBe(3000);
    expect(cfg.geminiModel).toBe("gemini-2.5-flash");
    expect(cfg.geminiApiKey).toBeNull();
    expect(cfg.appPin).toBeNull();
    expect(cfg.dataDir.endsWith("data")).toBe(true);
    expect(cfg.syllabusPath.endsWith("syllabus.json")).toBe(true);
    expect(() => loadConfig({ PORT: "abc" })).toThrow();
  });
});
