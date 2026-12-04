import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DOMAIN_IDS, type SyllabusData } from "../shared/types.ts";
import {
  DEFAULT_SYLLABUS_PATH,
  getConceptMap,
  getConceptsByDomain,
  getLookalikes,
  LEARN_URL_PREFIX,
  loadSyllabus,
  parseSyllabus,
  SyllabusValidationError,
} from "./syllabus.ts";

const syllabus = loadSyllabus();

const EXPECTED_WEIGHTS = {
  "cloud-concepts": { title: "Describe Cloud Concepts", weightMin: 25, weightMax: 30 },
  "architecture-services": {
    title: "Describe Azure Architecture and Services",
    weightMin: 35,
    weightMax: 40,
  },
  "management-governance": {
    title: "Describe Azure Management and Governance",
    weightMin: 30,
    weightMax: 35,
  },
} as const;

function rawClone(): SyllabusData {
  return JSON.parse(readFileSync(DEFAULT_SYLLABUS_PATH, "utf8")) as SyllabusData;
}

function firstConcept(data: SyllabusData) {
  const concept = data.concepts[0];
  if (!concept) {
    throw new Error("syllabus has no concepts");
  }
  return concept;
}

describe("data/syllabus.json", () => {
  test("identifies the AZ-900 exam and version", () => {
    expect(syllabus.examCode).toBe("AZ-900");
    expect(syllabus.version).toBe("2026.1");
  });

  test("contains between 88 and 96 atomic concepts", () => {
    expect(syllabus.concepts.length).toBeGreaterThanOrEqual(85);
    expect(syllabus.concepts.length).toBeGreaterThanOrEqual(88);
    expect(syllabus.concepts.length).toBeLessThanOrEqual(96);
  });

  test("declares the three official domains with exact weights", () => {
    expect(syllabus.domains.map((d) => d.id).sort()).toEqual([...DOMAIN_IDS].sort());
    for (const domain of syllabus.domains) {
      const expected = EXPECTED_WEIGHTS[domain.id];
      expect({
        title: domain.title,
        weightMin: domain.weightMin,
        weightMax: domain.weightMax,
      }).toEqual(expected);
    }
  });

  test("every domain has concepts and every objective is covered", () => {
    for (const domain of syllabus.domains) {
      const concepts = getConceptsByDomain(syllabus, domain.id);
      expect(concepts.length).toBeGreaterThanOrEqual(15);
      const covered = new Set(concepts.map((c) => c.objective));
      expect([...covered].sort()).toEqual([...domain.objectives].sort());
    }
  });

  test("has no duplicate concept ids", () => {
    const ids = syllabus.concepts.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("has no broken or self-referencing lookalikeIds", () => {
    const ids = new Set(syllabus.concepts.map((c) => c.id));
    const broken: string[] = [];
    for (const concept of syllabus.concepts) {
      for (const lookalikeId of concept.lookalikeIds) {
        if (lookalikeId === concept.id || !ids.has(lookalikeId)) {
          broken.push(`${concept.id} -> ${lookalikeId}`);
        }
      }
      expect(new Set(concept.lookalikeIds).size).toBe(concept.lookalikeIds.length);
    }
    expect(broken).toEqual([]);
  });

  test("every concept has enough facts, traps, lookalikes and keywords", () => {
    const weak = syllabus.concepts.filter(
      (c) =>
        c.facts.length < 3 ||
        c.facts.length > 5 ||
        c.traps.length < 2 ||
        c.traps.length > 3 ||
        c.lookalikeIds.length < 2 ||
        c.lookalikeIds.length > 4 ||
        c.keywords.length < 4 ||
        c.keywords.length > 8,
    );
    expect(weak.map((c) => c.id)).toEqual([]);
  });

  test("every learnUrl points to learn.microsoft.com over HTTPS", () => {
    const bad = syllabus.concepts.filter(
      (c) => !c.learnUrl.startsWith(LEARN_URL_PREFIX) || !URL.canParse(c.learnUrl),
    );
    expect(bad.map((c) => c.id)).toEqual([]);
  });

  test("keywords are unique within each concept", () => {
    for (const concept of syllabus.concepts) {
      const lowered = concept.keywords.map((k) => k.toLowerCase());
      expect(new Set(lowered).size).toBe(lowered.length);
    }
  });

  test("Microsoft Entra ID mentions its former Azure AD name", () => {
    const entra = getConceptMap(syllabus).get("entra-id");
    expect(entra).toBeDefined();
    const text = [...(entra?.facts ?? []), ...(entra?.traps ?? [])].join(" ");
    expect(text).toContain("formerly known as Azure Active Directory");
  });
});

describe("syllabus helpers", () => {
  test("getConceptMap indexes every concept by id", () => {
    const map = getConceptMap(syllabus);
    expect(map.size).toBe(syllabus.concepts.length);
    expect(map.get("resource-locks")?.domainId).toBe("management-governance");
    expect(getConceptMap(syllabus)).toBe(map);
  });

  test("getConceptsByDomain partitions all concepts", () => {
    const total = DOMAIN_IDS.reduce((sum, id) => sum + getConceptsByDomain(syllabus, id).length, 0);
    expect(total).toBe(syllabus.concepts.length);
    expect(
      getConceptsByDomain(syllabus, "cloud-concepts").every((c) => c.domainId === "cloud-concepts"),
    ).toBe(true);
  });

  test("getLookalikes resolves lookalike concepts in order", () => {
    const policy = getConceptMap(syllabus).get("azure-policy");
    expect(policy).toBeDefined();
    const lookalikes = getLookalikes(syllabus, "azure-policy");
    expect(lookalikes.map((c) => c.id)).toEqual(policy?.lookalikeIds ?? []);
    expect(lookalikes.map((c) => c.id)).toContain("rbac");
  });

  test("getLookalikes rejects unknown concept ids", () => {
    expect(() => getLookalikes(syllabus, "does-not-exist")).toThrow("Unknown concept id");
  });
});

describe("parseSyllabus validation", () => {
  test("accepts the raw file content", () => {
    expect(parseSyllabus(rawClone()).concepts.length).toBe(syllabus.concepts.length);
  });

  test("rejects a broken lookalikeId", () => {
    const data = rawClone();
    firstConcept(data).lookalikeIds[0] = "ghost-concept";
    expect(() => parseSyllabus(data)).toThrow(SyllabusValidationError);
    expect(() => parseSyllabus(data)).toThrow("unknown lookalike");
  });

  test("rejects a self-referencing lookalikeId", () => {
    const data = rawClone();
    const concept = firstConcept(data);
    concept.lookalikeIds[0] = concept.id;
    expect(() => parseSyllabus(data)).toThrow("lists itself");
  });

  test("rejects duplicate concept ids", () => {
    const data = rawClone();
    data.concepts.push({ ...firstConcept(data) });
    expect(() => parseSyllabus(data)).toThrow("duplicate concept id");
  });

  test("rejects an unknown domainId", () => {
    const data = rawClone();
    Object.assign(firstConcept(data), { domainId: "unknown-domain" });
    expect(() => parseSyllabus(data)).toThrow(SyllabusValidationError);
  });

  test("rejects a concept whose domain is missing", () => {
    const data = rawClone();
    data.domains = data.domains.filter((d) => d.id !== firstConcept(data).domainId);
    expect(() => parseSyllabus(data)).toThrow("unknown domain");
  });

  test("rejects a non learn.microsoft.com URL", () => {
    const data = rawClone();
    firstConcept(data).learnUrl = "https://example.com/az-900";
    expect(() => parseSyllabus(data)).toThrow(SyllabusValidationError);
  });

  test("rejects too few facts", () => {
    const data = rawClone();
    firstConcept(data).facts = ["only one"];
    expect(() => parseSyllabus(data)).toThrow(SyllabusValidationError);
  });

  test("rejects an objective not declared by its domain", () => {
    const data = rawClone();
    firstConcept(data).objective = "Describe something unofficial";
    expect(() => parseSyllabus(data)).toThrow("objective is not listed");
  });

  test("rejects invalid JSON files", () => {
    expect(() => loadSyllabus(`${import.meta.dir}/../package.json`)).toThrow(
      SyllabusValidationError,
    );
  });
});
