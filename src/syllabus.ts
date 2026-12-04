import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import {
  DOMAIN_IDS,
  type DomainId,
  type SyllabusConcept,
  type SyllabusData,
} from "../shared/types.ts";

export const DEFAULT_SYLLABUS_PATH = resolve(import.meta.dir, "../data/syllabus.json");

export const LEARN_URL_PREFIX = "https://learn.microsoft.com/";

const KEBAB_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const text = z.string().trim().min(1);

const domainSchema = z.object({
  id: z.enum(DOMAIN_IDS),
  title: text,
  weightMin: z.number().int().min(0).max(100),
  weightMax: z.number().int().min(0).max(100),
  objectives: z.array(text).min(1),
});

const conceptSchema = z.object({
  id: z.string().regex(KEBAB_ID, "id must be kebab-case"),
  domainId: z.enum(DOMAIN_IDS),
  objective: text,
  title: text,
  summary: text,
  facts: z.array(text).min(3).max(5),
  traps: z.array(text).min(2).max(3),
  lookalikeIds: z.array(z.string().regex(KEBAB_ID)).min(2).max(4),
  learnUrl: z
    .url({ protocol: /^https$/, hostname: /^learn\.microsoft\.com$/ })
    .refine(
      (url) => url.startsWith(LEARN_URL_PREFIX),
      `learnUrl must start with ${LEARN_URL_PREFIX}`,
    ),
  keywords: z.array(text).min(5).max(8),
});

const syllabusSchema = z
  .object({
    version: text,
    examCode: z.literal("AZ-900"),
    domains: z.array(domainSchema).min(1),
    concepts: z.array(conceptSchema).min(1),
  })
  .superRefine((data, ctx) => {
    const domainIds = new Set<string>();
    data.domains.forEach((domain, index) => {
      if (domainIds.has(domain.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["domains", index, "id"],
          message: `duplicate domain id "${domain.id}"`,
        });
      }
      domainIds.add(domain.id);
      if (domain.weightMin > domain.weightMax) {
        ctx.addIssue({
          code: "custom",
          path: ["domains", index],
          message: `weightMin ${domain.weightMin} exceeds weightMax ${domain.weightMax}`,
        });
      }
    });

    const conceptIds = new Set<string>();
    data.concepts.forEach((concept, index) => {
      if (conceptIds.has(concept.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["concepts", index, "id"],
          message: `duplicate concept id "${concept.id}"`,
        });
      }
      conceptIds.add(concept.id);
    });

    data.concepts.forEach((concept, index) => {
      const domain = data.domains.find((d) => d.id === concept.domainId);
      if (!domain) {
        ctx.addIssue({
          code: "custom",
          path: ["concepts", index, "domainId"],
          message: `concept "${concept.id}" references unknown domain "${concept.domainId}"`,
        });
      } else if (!domain.objectives.includes(concept.objective)) {
        ctx.addIssue({
          code: "custom",
          path: ["concepts", index, "objective"],
          message: `concept "${concept.id}" objective is not listed in domain "${domain.id}"`,
        });
      }
      const seen = new Set<string>();
      concept.lookalikeIds.forEach((lookalikeId, lookalikeIndex) => {
        const path = ["concepts", index, "lookalikeIds", lookalikeIndex];
        if (lookalikeId === concept.id) {
          ctx.addIssue({
            code: "custom",
            path,
            message: `concept "${concept.id}" lists itself as a lookalike`,
          });
        } else if (!conceptIds.has(lookalikeId)) {
          ctx.addIssue({
            code: "custom",
            path,
            message: `concept "${concept.id}" references unknown lookalike "${lookalikeId}"`,
          });
        }
        if (seen.has(lookalikeId)) {
          ctx.addIssue({
            code: "custom",
            path,
            message: `concept "${concept.id}" lists lookalike "${lookalikeId}" twice`,
          });
        }
        seen.add(lookalikeId);
      });
    });
  });

export class SyllabusValidationError extends Error {
  override readonly name = "SyllabusValidationError";
}

export function parseSyllabus(raw: unknown): SyllabusData {
  const result = syllabusSchema.safeParse(raw);
  if (!result.success) {
    throw new SyllabusValidationError(`Invalid syllabus:\n${z.prettifyError(result.error)}`);
  }
  const data: SyllabusData = result.data;
  return data;
}

export function loadSyllabus(filePath: string = DEFAULT_SYLLABUS_PATH): SyllabusData {
  const content = readFileSync(filePath, "utf8");
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new SyllabusValidationError(`Invalid syllabus JSON in ${filePath}: ${reason}`);
  }
  return parseSyllabus(raw);
}

const conceptMapCache = new WeakMap<SyllabusData, Map<string, SyllabusConcept>>();

export function getConceptMap(syllabus: SyllabusData): Map<string, SyllabusConcept> {
  const cached = conceptMapCache.get(syllabus);
  if (cached) {
    return cached;
  }
  const map = new Map(syllabus.concepts.map((concept) => [concept.id, concept] as const));
  conceptMapCache.set(syllabus, map);
  return map;
}

export function getConceptsByDomain(syllabus: SyllabusData, domainId: DomainId): SyllabusConcept[] {
  return syllabus.concepts.filter((concept) => concept.domainId === domainId);
}

export function getLookalikes(syllabus: SyllabusData, conceptId: string): SyllabusConcept[] {
  const map = getConceptMap(syllabus);
  const concept = map.get(conceptId);
  if (!concept) {
    throw new Error(`Unknown concept id "${conceptId}"`);
  }
  return concept.lookalikeIds.flatMap((id) => {
    const lookalike = map.get(id);
    return lookalike ? [lookalike] : [];
  });
}
