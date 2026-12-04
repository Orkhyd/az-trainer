import { GoogleGenAI, type Schema, Type } from "@google/genai";
import { z } from "zod";
import type {
  AdversarialTrapCard,
  ContrastDrillCard,
  ExamMcqCard,
  MentalModelCard,
  StudyCard,
  SyllabusConcept,
  YesNoTripletCard,
} from "../shared/types.ts";
import {
  type CardSpec,
  type FreeTextGrade,
  type FreeTextKey,
  type GeneratedCard,
  generateLocalCard,
  gradeLocalFollowUp,
  gradeLocalFreeText,
  type KeyPoint,
  localFollowUpPrompt,
  measureCoverage,
} from "./cards.ts";
import { type Catalog, relatedConcepts } from "./catalog.ts";
import { FOLLOW_UP_MIN_SCORE, PASS_SCORE } from "./scheduler.ts";
import { terms } from "./text.ts";
import { clamp, optionLetter, round } from "./util.ts";

export interface FreeTextGradeRequest {
  concept: SyllabusConcept;
  card: MentalModelCard | AdversarialTrapCard;
  answerKey: FreeTextKey;
  text: string;
  locale: "fr" | "en";
}

export interface FollowUpGradeRequest extends FreeTextGradeRequest {
  followUpPrompt: string;
  followUpText: string;
  previousScore: number;
}

export interface AiEngine {
  generateCard(spec: CardSpec): Promise<GeneratedCard>;
  gradeFreeText(req: FreeTextGradeRequest): Promise<FreeTextGrade>;
  gradeFollowUp(req: FollowUpGradeRequest): Promise<FreeTextGrade>;
  isGeminiConfigured(): boolean;
}

export class LocalAiEngine implements AiEngine {
  constructor(private readonly catalog: Catalog) {}

  async generateCard(spec: CardSpec): Promise<GeneratedCard> {
    return generateLocalCard(this.catalog, spec);
  }

  async gradeFreeText(req: FreeTextGradeRequest): Promise<FreeTextGrade> {
    return gradeLocalFreeText(this.catalog, req.concept, req.answerKey, req.text, true);
  }

  async gradeFollowUp(req: FollowUpGradeRequest): Promise<FreeTextGrade> {
    return gradeLocalFollowUp(this.catalog, req.concept, req.answerKey, req.text, req.followUpText);
  }

  isGeminiConfigured(): boolean {
    return false;
  }
}

export type GenerateJson = (prompt: string, schema: Schema) => Promise<string>;

export function googleGenerateJson(apiKey: string, getModel: () => string, timeoutMs = 25_000) {
  const client = new GoogleGenAI({ apiKey });
  return async (prompt: string, schema: Schema): Promise<string> => {
    const res = await client.models.generateContent({
      model: getModel(),
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: schema,
        temperature: 0.9,
        abortSignal: AbortSignal.timeout(timeoutMs),
      },
    });
    const text = res.text;
    if (!text) {
      throw new Error("Empty Gemini response");
    }
    return text;
  };
}

const str: Schema = { type: Type.STRING };
const strArray: Schema = { type: Type.ARRAY, items: str };

function object(properties: Record<string, Schema>, required = Object.keys(properties)): Schema {
  return { type: Type.OBJECT, properties, required };
}

const CARD_SCHEMAS: Record<CardSpec["format"], Schema> = {
  mental_model: object({ prompt: str, expectedKeyPoints: strArray, explanation: str }),
  contrast_drill: object({
    prompt: str,
    items: {
      type: Type.ARRAY,
      items: object({ text: str, conceptId: str }),
    },
    explanation: str,
  }),
  exam_mcq: object({
    scenario: str,
    prompt: str,
    options: {
      type: Type.ARRAY,
      items: object({ text: str, correct: { type: Type.BOOLEAN }, conceptId: str }),
    },
    explanation: str,
  }),
  yes_no_triplet: object({
    scenario: str,
    prompt: str,
    statements: {
      type: Type.ARRAY,
      items: object({ text: str, answer: { type: Type.BOOLEAN }, conceptId: str }),
    },
    explanation: str,
  }),
  adversarial_trap: object({
    prompt: str,
    flawedClaim: str,
    expectedKeyPoints: strArray,
    confusedWithConceptId: str,
    explanation: str,
  }),
};

const GRADE_SCHEMA: Schema = object(
  {
    score: { type: Type.NUMBER },
    feedback: str,
    missingPoints: strArray,
    misconceptionTag: { type: Type.STRING, nullable: true },
    confusedWithConceptId: { type: Type.STRING, nullable: true },
    followUpPrompt: { type: Type.STRING, nullable: true },
  },
  ["score", "feedback", "missingPoints"],
);

const nonEmpty = z.string().trim().min(1);

const mentalModelOut = z.object({
  prompt: nonEmpty,
  expectedKeyPoints: z.array(nonEmpty).min(2).max(5),
  explanation: nonEmpty,
});
const contrastOut = z.object({
  prompt: nonEmpty,
  items: z
    .array(z.object({ text: nonEmpty, conceptId: nonEmpty }))
    .min(4)
    .max(8),
  explanation: nonEmpty,
});
const mcqOut = z.object({
  scenario: nonEmpty,
  prompt: nonEmpty,
  options: z
    .array(z.object({ text: nonEmpty, correct: z.boolean(), conceptId: z.string() }))
    .min(3)
    .max(6),
  explanation: nonEmpty,
});
const yesNoOut = z.object({
  scenario: nonEmpty,
  prompt: nonEmpty,
  statements: z
    .array(z.object({ text: nonEmpty, answer: z.boolean(), conceptId: z.string() }))
    .length(3),
  explanation: nonEmpty,
});
const adversarialOut = z.object({
  prompt: nonEmpty,
  flawedClaim: nonEmpty,
  expectedKeyPoints: z.array(nonEmpty).min(1).max(4),
  confusedWithConceptId: z.string(),
  explanation: nonEmpty,
});
const gradeOut = z.object({
  score: z.number(),
  feedback: nonEmpty,
  missingPoints: z.array(z.string()),
  misconceptionTag: z.string().nullable().optional(),
  confusedWithConceptId: z.string().nullable().optional(),
  followUpPrompt: z.string().nullable().optional(),
});

const FORMAT_INSTRUCTIONS: Record<CardSpec["format"], string> = {
  mental_model:
    "Stage 1 mental model card: an open question asking the learner to explain the concept in their own words. expectedKeyPoints = 3 short, checkable key points taken from FACTS.",
  contrast_drill:
    "Stage 2 contrast drill: 4 to 6 short statements, each describing exactly one of the ALLOWED concepts (conceptId must be one of ALLOWED). Never name the concept inside a statement; write ____ instead. At least 2 statements for the TARGET and at least 1 for each other allowed concept.",
  exam_mcq:
    "Stage 3 AZ-900 style multiple choice question: a realistic business scenario and 4 options, exactly one correct (correct=true). Distractors must be plausible look-alikes; set conceptId of each option to the concept it refers to, or an empty string.",
  yes_no_triplet:
    "Stage 3 AZ-900 Yes/No triplet: a short scenario and exactly 3 statements about the TARGET, mixing true and false. False statements must come from look-alike confusion or traps; set conceptId to the concept the statement is really true of (TARGET id for true statements).",
  adversarial_trap:
    "Stage 4 adversarial trap: write one confident but subtly WRONG claim about the TARGET (flawedClaim), typically by attributing a look-alike's property or by using a trap. expectedKeyPoints = what a correct rebuttal must contain. confusedWithConceptId = the look-alike id the flaw borrows from, or an empty string.",
};

function conceptBrief(c: SyllabusConcept): string {
  return JSON.stringify({
    id: c.id,
    title: c.title,
    objective: c.objective,
    summary: c.summary,
    facts: c.facts,
    traps: c.traps,
    keywords: c.keywords,
  });
}

function keyPointFromText(text: string, concept: SyllabusConcept): KeyPoint {
  const titleTerms = new Set(terms(concept.title));
  const all = terms(text);
  const specific = all.filter((t) => !titleTerms.has(t));
  const chosen = specific.length > 0 ? specific : all;
  return { text, terms: chosen, need: Math.max(1, Math.min(3, Math.ceil(chosen.length * 0.5))) };
}

export class GeminiAiEngine implements AiEngine {
  private readonly local: LocalAiEngine;
  private warned = false;

  constructor(
    private readonly catalog: Catalog,
    private readonly generateJson: GenerateJson,
  ) {
    this.local = new LocalAiEngine(catalog);
  }

  isGeminiConfigured(): boolean {
    return true;
  }

  private fallbackNotice(error: unknown): void {
    if (!this.warned) {
      this.warned = true;
      console.warn(
        `Gemini unavailable, using local fallback: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async generateCard(spec: CardSpec): Promise<GeneratedCard> {
    try {
      return await this.generateWithGemini(spec);
    } catch (error) {
      this.fallbackNotice(error);
      return this.local.generateCard(spec);
    }
  }

  async gradeFreeText(req: FreeTextGradeRequest): Promise<FreeTextGrade> {
    try {
      return await this.gradeWithGemini(req, null);
    } catch (error) {
      this.fallbackNotice(error);
      return this.local.gradeFreeText(req);
    }
  }

  async gradeFollowUp(req: FollowUpGradeRequest): Promise<FreeTextGrade> {
    try {
      return await this.gradeWithGemini(req, req);
    } catch (error) {
      this.fallbackNotice(error);
      return this.local.gradeFollowUp(req);
    }
  }

  private buildCardPrompt(spec: CardSpec, concept: SyllabusConcept, allowed: SyllabusConcept[]) {
    const lookalikes = allowed.filter((c) => c.id !== concept.id);
    return [
      "You write Microsoft AZ-900 (Azure Fundamentals) practice material.",
      "Ground every statement strictly in the FACTS and TRAPS provided. Never invent features, prices or limits.",
      "Paraphrase: never copy a fact verbatim, vary the scenario and wording every time.",
      `Write in ${spec.locale === "fr" ? "French" : "English"}. Keep Azure product names in English.`,
      `Variation seed: ${spec.cardId}-${spec.nonce}.`,
      FORMAT_INSTRUCTIONS[spec.format],
      spec.isProveIt
        ? "This is a Prove It challenge for a learner claiming mastery: make it demanding."
        : "",
      spec.isConfusionDrill
        ? "This is a confusion drill: focus on the exact boundary between TARGET and the look-alike."
        : "",
      `TARGET: ${conceptBrief(concept)}`,
      `LOOK-ALIKES: [${lookalikes.map(conceptBrief).join(",")}]`,
      `ALLOWED concept ids: ${JSON.stringify(allowed.map((c) => c.id))}`,
      spec.misconceptions.length > 0
        ? `Learner's recent misconceptions: ${JSON.stringify(spec.misconceptions)}`
        : "",
      spec.focusConceptIds.length > 0
        ? `Learner confused TARGET with: ${JSON.stringify(spec.focusConceptIds)}`
        : "",
      "explanation = 1-3 sentences explaining the correct answer, grounded in FACTS.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  private async generateWithGemini(spec: CardSpec): Promise<GeneratedCard> {
    const concept = this.catalog.byId.get(spec.conceptId);
    if (!concept) {
      throw new Error(`Unknown concept ${spec.conceptId}`);
    }
    const partnerCount = spec.format === "contrast_drill" && spec.isConfusionDrill ? 1 : 3;
    const allowed = [
      concept,
      ...relatedConcepts(this.catalog, concept, partnerCount, spec.focusConceptIds),
    ];
    const allowedIds = new Set(allowed.map((c) => c.id));
    const raw = JSON.parse(
      await this.generateJson(
        this.buildCardPrompt(spec, concept, allowed),
        CARD_SCHEMAS[spec.format],
      ),
    ) as unknown;
    const common = {
      id: spec.cardId,
      conceptId: spec.conceptId,
      stage: spec.stage,
      isProveIt: spec.isProveIt,
      isConfusionDrill: spec.isConfusionDrill,
      source: "gemini" as const,
    };
    const conceptOrNull = (id: string) => (allowedIds.has(id) ? id : null);
    switch (spec.format) {
      case "mental_model": {
        const out = mentalModelOut.parse(raw);
        const card: MentalModelCard = {
          ...common,
          format: "mental_model",
          prompt: out.prompt,
          expectedKeyPoints: out.expectedKeyPoints,
        };
        return {
          card,
          answerKey: {
            format: "mental_model",
            keyPoints: out.expectedKeyPoints.map((p) => keyPointFromText(p, concept)),
            keywords: concept.keywords,
            explanation: out.explanation,
          },
        };
      }
      case "contrast_drill": {
        const out = contrastOut.parse(raw);
        if (!out.items.every((i) => allowedIds.has(i.conceptId))) {
          throw new Error("Contrast drill references an unknown concept");
        }
        const used = new Set(out.items.map((i) => i.conceptId));
        if (!used.has(concept.id) || used.size < 2) {
          throw new Error("Contrast drill must involve the target and a look-alike");
        }
        const items = out.items.map((i, idx) => ({ ...i, id: `i${idx + 1}` }));
        const card: ContrastDrillCard = {
          ...common,
          format: "contrast_drill",
          prompt: out.prompt,
          items: items.map((i) => ({ id: i.id, text: i.text })),
          choices: allowed
            .filter((c) => used.has(c.id))
            .map((c) => ({ conceptId: c.id, label: c.title })),
        };
        return {
          card,
          answerKey: {
            format: "contrast_drill",
            mapping: Object.fromEntries(items.map((i) => [i.id, i.conceptId])),
            explanation: out.explanation,
          },
        };
      }
      case "exam_mcq": {
        const out = mcqOut.parse(raw);
        const options = out.options.map((o, i) => ({ ...o, id: optionLetter(i) }));
        if (options.filter((o) => o.correct).length !== 1) {
          throw new Error("MCQ must have exactly one correct option");
        }
        const card: ExamMcqCard = {
          ...common,
          format: "exam_mcq",
          scenario: out.scenario,
          prompt: out.prompt,
          options: options.map((o) => ({ id: o.id, text: o.text })),
          multiSelect: false,
        };
        return {
          card,
          answerKey: {
            format: "exam_mcq",
            correctOptionIds: options.filter((o) => o.correct).map((o) => o.id),
            optionConceptIds: Object.fromEntries(
              options.map((o) => [o.id, conceptOrNull(o.conceptId)]),
            ),
            explanation: out.explanation,
          },
        };
      }
      case "yes_no_triplet": {
        const out = yesNoOut.parse(raw);
        const [a, b, c] = out.statements;
        if (!a || !b || !c) {
          throw new Error("Yes/No triplet needs three statements");
        }
        const card: YesNoTripletCard = {
          ...common,
          format: "yes_no_triplet",
          scenario: out.scenario,
          prompt: out.prompt,
          statements: [
            { id: "s1", text: a.text },
            { id: "s2", text: b.text },
            { id: "s3", text: c.text },
          ],
        };
        return {
          card,
          answerKey: {
            format: "yes_no_triplet",
            answers: [a.answer, b.answer, c.answer],
            statementConceptIds: [a, b, c].map((s) => conceptOrNull(s.conceptId)),
            explanation: out.explanation,
          },
        };
      }
      case "adversarial_trap": {
        const out = adversarialOut.parse(raw);
        const partnerId = conceptOrNull(out.confusedWithConceptId);
        const card: AdversarialTrapCard = {
          ...common,
          format: "adversarial_trap",
          prompt: out.prompt,
          flawedClaim: out.flawedClaim,
        };
        return {
          card,
          answerKey: {
            format: "adversarial_trap",
            keyPoints: out.expectedKeyPoints.map((p) => keyPointFromText(p, concept)),
            keywords: concept.keywords,
            confusedWithConceptId: partnerId === concept.id ? null : partnerId,
            explanation: out.explanation,
          },
        };
      }
    }
  }

  private async gradeWithGemini(
    req: FreeTextGradeRequest,
    followUp: FollowUpGradeRequest | null,
  ): Promise<FreeTextGrade> {
    const { concept, card, answerKey } = req;
    const lines = [
      "You grade AZ-900 free-text answers. Be strict but fair; judge meaning, not wording.",
      `Write feedback in ${req.locale === "fr" ? "French" : "English"}.`,
      `CONCEPT: ${conceptBrief(concept)}`,
      `QUESTION: ${card.prompt}`,
      card.format === "adversarial_trap" ? `FLAWED CLAIM TO REBUT: ${card.flawedClaim}` : "",
      `EXPECTED KEY POINTS: ${JSON.stringify(answerKey.keyPoints.map((p) => p.text))}`,
      `REFERENCE EXPLANATION: ${answerKey.explanation}`,
      `LEARNER ANSWER: ${JSON.stringify(req.text)}`,
    ];
    if (followUp) {
      lines.push(
        `SOCRATIC FOLLOW-UP ASKED: ${followUp.followUpPrompt}`,
        `LEARNER FOLLOW-UP ANSWER: ${JSON.stringify(followUp.followUpText)}`,
        "Grade the combined answer. followUpPrompt must be null.",
      );
    } else {
      lines.push(
        `If 0.4 <= score < ${PASS_SCORE}, set followUpPrompt to ONE Socratic question that leads the learner to the missing point without revealing it, and do not reveal missing points in feedback. Otherwise followUpPrompt = null.`,
      );
    }
    lines.push(
      "score in [0,1]. missingPoints = expected key points not covered.",
      "If the answer shows the learner confuses the concept with another, set confusedWithConceptId to that concept id and misconceptionTag to a short kebab-case tag; else null.",
    );
    const out = gradeOut.parse(
      JSON.parse(await this.generateJson(lines.filter(Boolean).join("\n"), GRADE_SCHEMA)),
    );
    const score = round(clamp(out.score, 0, 1), 2);
    const confused =
      out.confusedWithConceptId && this.catalog.byId.has(out.confusedWithConceptId)
        ? out.confusedWithConceptId
        : null;
    const partial = !followUp && score >= FOLLOW_UP_MIN_SCORE && score < PASS_SCORE;
    const coverage = measureCoverage(answerKey, req.text);
    return {
      score,
      feedback: out.feedback,
      missingPoints: out.missingPoints,
      misconceptionTag: out.misconceptionTag ?? (confused ? `confused-with:${confused}` : null),
      confusedWithConceptId: confused === concept.id ? null : confused,
      followUpPrompt: partial
        ? out.followUpPrompt?.trim() || localFollowUpPrompt(concept, coverage.missing)
        : null,
    };
  }
}

export function createAiEngine(
  catalog: Catalog,
  apiKey: string | null,
  getModel: () => string,
): AiEngine {
  if (!apiKey) {
    return new LocalAiEngine(catalog);
  }
  return new GeminiAiEngine(catalog, googleGenerateJson(apiKey, getModel));
}

export function isStudyCardFreeText(
  card: StudyCard,
): card is MentalModelCard | AdversarialTrapCard {
  return card.format === "mental_model" || card.format === "adversarial_trap";
}
