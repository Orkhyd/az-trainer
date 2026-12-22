import type {
  AdversarialTrapCard,
  AnswerBreakdown,
  CardAnswer,
  CardFormat,
  ContrastDrillCard,
  ExamMcqCard,
  MasteryStage,
  MentalModelCard,
  StudyCard,
  SyllabusConcept,
  YesNoStatement,
  YesNoTripletCard,
} from "../shared/types.ts";
import { type Catalog, relatedConcepts } from "./catalog.ts";
import { FOLLOW_UP_MIN_SCORE, PASS_SCORE } from "./scheduler.ts";
import {
  cueWords,
  mentionsName,
  overlap,
  replaceNames,
  sentence,
  similarity,
  stripTrailingPeriod,
  termSet,
  terms,
  words,
} from "./text.ts";
import { createRng, optionLetter, pickOne, type Rng, round, shuffle } from "./util.ts";

export interface KeyPoint {
  text: string;
  terms: string[];
  need: number;
}

export type AnswerKey =
  | { format: "mental_model"; keyPoints: KeyPoint[]; keywords: string[]; explanation: string }
  | { format: "contrast_drill"; mapping: Record<string, string>; explanation: string }
  | {
      format: "exam_mcq";
      correctOptionIds: string[];
      optionConceptIds: Record<string, string | null>;
      explanation: string;
    }
  | {
      format: "yes_no_triplet";
      answers: [boolean, boolean, boolean];
      statementConceptIds: Array<string | null>;
      explanation: string;
    }
  | {
      format: "adversarial_trap";
      keyPoints: KeyPoint[];
      keywords: string[];
      confusedWithConceptId: string | null;
      explanation: string;
    };

export type FreeTextKey = Extract<AnswerKey, { format: "mental_model" | "adversarial_trap" }>;
export type ObjectiveKey = Exclude<AnswerKey, FreeTextKey>;

export interface CardSpec {
  cardId: string;
  conceptId: string;
  format: CardFormat;
  stage: MasteryStage;
  isProveIt: boolean;
  isConfusionDrill: boolean;
  nonce: number;
  focusConceptIds: string[];
  misconceptions: string[];
  locale: "fr" | "en";
}

export interface GeneratedCard {
  card: StudyCard;
  answerKey: AnswerKey;
}

export const BLANK = "____";

function factsOf(concept: SyllabusConcept): string[] {
  const facts = concept.facts.filter((f) => f.trim().length > 0);
  return facts.length > 0 ? facts : [concept.summary];
}

export function distinctFacts(owner: SyllabusConcept, target: SyllabusConcept): string[] {
  const targetText = factsOf(target).join(" ");
  return [...factsOf(owner)].sort((a, b) => similarity(a, targetText) - similarity(b, targetText));
}

export function claimAbout(fact: string, owner: SyllabusConcept, target: SyllabusConcept): string {
  const swapped = owner.id === target.id ? fact : replaceNames(fact, [owner.title], target.title);
  if (mentionsName(swapped, target.title)) {
    return sentence(swapped);
  }
  return `${target.title}: ${stripTrailingPeriod(swapped)}.`;
}

export function maskFact(fact: string, concepts: readonly SyllabusConcept[]): string {
  return sentence(
    replaceNames(
      fact,
      concepts.map((c) => c.title),
      BLANK,
    ),
  );
}

export function explanationFor(concept: SyllabusConcept, rng: Rng): string {
  const trap = pickOne(concept.traps, rng);
  const base = `${concept.title}: ${sentence(concept.summary)}`;
  return trap ? `${base} Watch out: ${sentence(trap)}` : base;
}

function keyPointFrom(text: string, concept: SyllabusConcept): KeyPoint {
  const titleTerms = new Set(terms(concept.title));
  const all = terms(text);
  const specific = all.filter((t) => !titleTerms.has(t));
  const chosen = specific.length > 0 ? specific : all;
  return { text, terms: chosen, need: Math.max(1, Math.min(3, Math.ceil(chosen.length * 0.5))) };
}

function base(spec: CardSpec) {
  return {
    id: spec.cardId,
    conceptId: spec.conceptId,
    stage: spec.stage,
    isProveIt: spec.isProveIt,
    isConfusionDrill: spec.isConfusionDrill,
    source: "local" as const,
  };
}

function buildMentalModel(
  catalog: Catalog,
  concept: SyllabusConcept,
  spec: CardSpec,
  rng: Rng,
): GeneratedCard {
  const facts = shuffle(factsOf(concept), rng).slice(0, 3);
  const partner = relatedConcepts(catalog, concept, 1, spec.focusConceptIds)[0];
  const n = facts.length;
  const prompts = [
    `In your own words, explain ${concept.title}: what it is and when you would choose it. Cover at least ${n} key characteristics.`,
    `A colleague asks: "What is ${concept.title}, and why should we care?" Answer in 2–4 sentences with ${n} concrete characteristics.`,
    `Build the mental model: describe ${concept.title} as if teaching it to a new team member. Mention ${n} defining traits.`,
    partner
      ? `Explain ${concept.title} and state what makes it different from ${partner.title}. Include ${n} key characteristics.`
      : `Summarize ${concept.title} in your own words with ${n} key characteristics.`,
  ];
  const card: MentalModelCard = {
    ...base(spec),
    format: "mental_model",
    prompt: prompts[spec.nonce % prompts.length] ?? prompts[0] ?? "",
    expectedKeyPoints: facts.map((f) => sentence(f)),
  };
  return {
    card,
    answerKey: {
      format: "mental_model",
      keyPoints: facts.map((f) => keyPointFrom(f, concept)),
      keywords: concept.keywords,
      explanation: explanationFor(concept, rng),
    },
  };
}

function buildContrastDrill(
  catalog: Catalog,
  concept: SyllabusConcept,
  spec: CardSpec,
  rng: Rng,
): GeneratedCard {
  const partnerCount = spec.isConfusionDrill ? 1 : rng() < 0.5 ? 1 : 2;
  const partners = relatedConcepts(catalog, concept, partnerCount, spec.focusConceptIds);
  const involved = [concept, ...partners];
  const targetFacts = shuffle(factsOf(concept), rng).slice(0, partners.length === 1 ? 3 : 2);
  const raw: Array<{ text: string; conceptId: string }> = targetFacts.map((f) => ({
    text: f,
    conceptId: concept.id,
  }));
  for (const p of partners) {
    const take = partners.length === 1 ? 2 : 1;
    for (const f of distinctFacts(p, concept).slice(0, take)) {
      raw.push({ text: f, conceptId: p.id });
    }
  }
  const items = shuffle(raw, rng).map((r, i) => ({
    id: `i${i + 1}`,
    text: maskFact(r.text, involved),
    conceptId: r.conceptId,
  }));
  const prompts = [
    "Assign each statement to the concept it describes. The concept name is hidden as ____.",
    "Contrast drill: sort these statements between the look-alike concepts below.",
    `Which statements describe ${concept.title} and which describe its look-alike${partners.length > 1 ? "s" : ""}?`,
  ];
  const card: ContrastDrillCard = {
    ...base(spec),
    format: "contrast_drill",
    prompt: prompts[spec.nonce % prompts.length] ?? prompts[0] ?? "",
    items: items.map((i) => ({ id: i.id, text: i.text })),
    choices: shuffle(involved, rng).map((c) => ({ conceptId: c.id, label: c.title })),
  };
  return {
    card,
    answerKey: {
      format: "contrast_drill",
      mapping: Object.fromEntries(items.map((i) => [i.id, i.conceptId])),
      explanation: involved.map((c) => `${c.title}: ${sentence(c.summary)}`).join(" "),
    },
  };
}

function buildExamMcq(
  catalog: Catalog,
  concept: SyllabusConcept,
  spec: CardSpec,
  rng: Rng,
): GeneratedCard {
  const explanation = explanationFor(concept, rng);
  if (spec.nonce % 3 === 2) {
    const partners = relatedConcepts(catalog, concept, 2, spec.focusConceptIds);
    const trueFacts = shuffle(factsOf(concept), rng).slice(0, 2);
    const entries: Array<{ text: string; conceptId: string; correct: boolean }> = trueFacts.map(
      (f) => ({ text: claimAbout(f, concept, concept), conceptId: concept.id, correct: true }),
    );
    for (const p of partners) {
      const f = distinctFacts(p, concept)[0];
      if (f) {
        entries.push({ text: claimAbout(f, p, concept), conceptId: p.id, correct: false });
      }
    }
    const options = shuffle(entries, rng).map((e, i) => ({ ...e, id: optionLetter(i) }));
    const card: ExamMcqCard = {
      ...base(spec),
      format: "exam_mcq",
      scenario: `You are reviewing study notes about ${concept.title} before a design meeting.`,
      prompt: `Which statements about ${concept.title} are true? Select all that apply.`,
      options: options.map((o) => ({ id: o.id, text: o.text })),
      multiSelect: true,
    };
    return {
      card,
      answerKey: {
        format: "exam_mcq",
        correctOptionIds: options.filter((o) => o.correct).map((o) => o.id),
        optionConceptIds: Object.fromEntries(options.map((o) => [o.id, o.conceptId])),
        explanation,
      },
    };
  }
  const distractors = relatedConcepts(catalog, concept, 3, spec.focusConceptIds);
  const involved = [concept, ...distractors];
  const facts = shuffle(factsOf(concept), rng).slice(0, 2);
  const described = facts.map((f) => maskFact(f, involved)).join(" ");
  const scenarios = [
    `Your company is evaluating Azure. The requirement reads: "${described}"`,
    `During an architecture review, a colleague describes a capability: "${described}"`,
    `A manager summarizes what they need: "${described}"`,
  ];
  const options = shuffle(involved, rng).map((c, i) => ({ id: optionLetter(i), concept: c }));
  const card: ExamMcqCard = {
    ...base(spec),
    format: "exam_mcq",
    scenario: scenarios[spec.nonce % scenarios.length] ?? scenarios[0] ?? "",
    prompt: "Which concept or service is being described (shown as ____)?",
    options: options.map((o) => ({ id: o.id, text: o.concept.title })),
    multiSelect: false,
  };
  return {
    card,
    answerKey: {
      format: "exam_mcq",
      correctOptionIds: options.filter((o) => o.concept.id === concept.id).map((o) => o.id),
      optionConceptIds: Object.fromEntries(options.map((o) => [o.id, o.concept.id])),
      explanation,
    },
  };
}

const YES_NO_PATTERNS: Array<[boolean, boolean, boolean]> = [
  [true, true, false],
  [true, false, true],
  [false, true, true],
  [true, false, false],
  [false, true, false],
  [false, false, true],
];

function buildYesNo(
  catalog: Catalog,
  concept: SyllabusConcept,
  spec: CardSpec,
  rng: Rng,
): GeneratedCard {
  const partners = relatedConcepts(catalog, concept, 3, spec.focusConceptIds);
  const truePool = shuffle(factsOf(concept), rng);
  const falsePool: Array<{ text: string; owner: SyllabusConcept }> = [];
  const perPartner = partners.map((p) => distinctFacts(p, concept));
  for (let round_ = 0; round_ < 3; round_ += 1) {
    perPartner.forEach((facts, idx) => {
      const f = facts[round_];
      const owner = partners[idx];
      if (f && owner) {
        falsePool.push({ text: f, owner });
      }
    });
  }
  const pattern = [
    ...(YES_NO_PATTERNS[Math.floor(rng() * YES_NO_PATTERNS.length)] ?? [true, false, true]),
  ];
  const statements: Array<{ text: string; answer: boolean; conceptId: string }> = [];
  for (const wanted of pattern) {
    let answer = wanted;
    if (answer && truePool.length === 0) {
      answer = false;
    }
    if (!answer && falsePool.length === 0) {
      answer = true;
    }
    if (answer) {
      const f = truePool.shift() ?? factsOf(concept)[0] ?? concept.summary;
      statements.push({ text: claimAbout(f, concept, concept), answer, conceptId: concept.id });
    } else {
      const entry = falsePool.shift();
      if (entry) {
        statements.push({
          text: claimAbout(entry.text, entry.owner, concept),
          answer,
          conceptId: entry.owner.id,
        });
      }
    }
  }
  const [s1, s2, s3] = statements.map((s, i) => ({ id: `s${i + 1}`, text: s.text }));
  if (!s1 || !s2 || !s3) {
    throw new Error(`Not enough material for a yes/no triplet on ${concept.id}`);
  }
  const triple: [YesNoStatement, YesNoStatement, YesNoStatement] = [s1, s2, s3];
  const card: YesNoTripletCard = {
    ...base(spec),
    format: "yes_no_triplet",
    scenario: `For each of the following statements about ${concept.title}, select Yes if the statement is true. Otherwise, select No.`,
    prompt: "Evaluate each statement. Each correct selection is required: no partial credit.",
    statements: triple,
  };
  return {
    card,
    answerKey: {
      format: "yes_no_triplet",
      answers: [
        statements[0]?.answer ?? false,
        statements[1]?.answer ?? false,
        statements[2]?.answer ?? false,
      ],
      statementConceptIds: statements.map((s) => s.conceptId),
      explanation: explanationFor(concept, rng),
    },
  };
}

function buildAdversarial(
  catalog: Catalog,
  concept: SyllabusConcept,
  spec: CardSpec,
  rng: Rng,
): GeneratedCard {
  const partner = relatedConcepts(catalog, concept, 1, spec.focusConceptIds)[0];
  const partnerFact = partner
    ? (pickOne(distinctFacts(partner, concept).slice(0, 2), rng) ?? factsOf(partner)[0])
    : undefined;
  const truthFact =
    [...factsOf(concept)].sort(
      (a, b) => similarity(b, partnerFact ?? "") - similarity(a, partnerFact ?? ""),
    )[0] ?? concept.summary;
  const flawedClaim =
    partner && partnerFact
      ? claimAbout(partnerFact, partner, concept)
      : `${concept.title} is interchangeable with every other Azure service in its category.`;
  const keyPoints: KeyPoint[] = [];
  if (partner) {
    const titleTerms = new Set(terms(concept.title));
    const partnerTerms = [
      ...new Set([...terms(partner.title), ...partner.keywords.flatMap((k) => terms(k))]),
    ].filter((t) => !titleTerms.has(t));
    keyPoints.push({
      text: `The claim actually describes ${partner.title}, not ${concept.title}.`,
      terms: partnerTerms.length > 0 ? partnerTerms : terms(partner.title),
      need: 1,
    });
  }
  keyPoints.push(keyPointFrom(truthFact, concept));
  const prompts = [
    "Prove it: this claim contains a subtle but exam-critical flaw. Identify what is wrong and correct it.",
    "Adversarial check: a study partner insists the claim below is true. Explain precisely why it is wrong and state the correct fact.",
    "Spot the trap: find the error in the following claim, name what it really describes, and fix it.",
  ];
  const card: AdversarialTrapCard = {
    ...base(spec),
    format: "adversarial_trap",
    prompt: prompts[spec.nonce % prompts.length] ?? prompts[0] ?? "",
    flawedClaim,
  };
  const explanation = partner
    ? `This statement is true of ${partner.title}, not ${concept.title}. ${concept.title}: ${sentence(truthFact)}`
    : explanationFor(concept, rng);
  return {
    card,
    answerKey: {
      format: "adversarial_trap",
      keyPoints,
      keywords: concept.keywords,
      confusedWithConceptId: partner?.id ?? null,
      explanation,
    },
  };
}

export function generateLocalCard(catalog: Catalog, spec: CardSpec): GeneratedCard {
  const concept = catalog.byId.get(spec.conceptId);
  if (!concept) {
    throw new Error(`Unknown concept ${spec.conceptId}`);
  }
  const rng = createRng(`${spec.conceptId}:${spec.format}:${spec.nonce}`);
  switch (spec.format) {
    case "mental_model":
      return buildMentalModel(catalog, concept, spec, rng);
    case "contrast_drill":
      return buildContrastDrill(catalog, concept, spec, rng);
    case "exam_mcq":
      return buildExamMcq(catalog, concept, spec, rng);
    case "yes_no_triplet":
      return buildYesNo(catalog, concept, spec, rng);
    case "adversarial_trap":
      return buildAdversarial(catalog, concept, spec, rng);
  }
}

export interface ObjectiveGrade {
  correct: boolean;
  score: number;
  confusedWithConceptId: string | null;
  misconceptionTag: string | null;
  feedback: string;
}

function yn(v: boolean): string {
  return v ? "Yes" : "No";
}

export function gradeObjective(
  catalog: Catalog,
  card: StudyCard,
  key: ObjectiveKey,
  answer: CardAnswer,
): ObjectiveGrade {
  const conceptId = card.conceptId;
  const title = (id: string | null | undefined) => (id ? (catalog.byId.get(id)?.title ?? id) : "");
  let correct = false;
  let score = 0;
  let confused: string | null = null;
  let detail = "";
  if (key.format === "exam_mcq" && answer.format === "exam_mcq") {
    const selected = new Set(answer.selectedOptionIds);
    const expected = new Set(key.correctOptionIds);
    correct = selected.size === expected.size && [...expected].every((id) => selected.has(id));
    score = correct ? 1 : 0;
    if (!correct) {
      for (const id of selected) {
        const c = key.optionConceptIds[id];
        if (!expected.has(id) && c && c !== conceptId) {
          confused = c;
          break;
        }
      }
      const texts =
        card.format === "exam_mcq"
          ? card.options.filter((o) => expected.has(o.id)).map((o) => o.text)
          : [];
      detail = `Correct answer: ${texts.join(" | ")}.`;
    }
  } else if (key.format === "yes_no_triplet" && answer.format === "yes_no_triplet") {
    correct = key.answers.every((v, i) => answer.answers[i] === v);
    score = correct ? 1 : 0;
    if (!correct) {
      key.answers.forEach((v, i) => {
        if (!confused && !v && answer.answers[i] === true) {
          const c = key.statementConceptIds[i];
          confused = c && c !== conceptId ? c : null;
        }
      });
      detail = `Expected: ${key.answers.map(yn).join(", ")}. Yes/No triplets give no partial credit.`;
    }
  } else if (key.format === "contrast_drill" && answer.format === "contrast_drill") {
    const entries = Object.entries(key.mapping);
    let hits = 0;
    for (const [itemId, truth] of entries) {
      const given = answer.assignments[itemId];
      if (given === truth) {
        hits += 1;
      } else if (!confused) {
        if (truth === conceptId && given && given !== conceptId) {
          confused = given;
        } else if (truth !== conceptId && given === conceptId) {
          confused = truth;
        }
      }
    }
    score = entries.length === 0 ? 0 : round(hits / entries.length, 2);
    correct = hits === entries.length && entries.length > 0;
    if (!correct) {
      detail = `${hits}/${entries.length} statements matched correctly.`;
    }
  } else {
    detail = "Answer format does not match the card.";
  }
  const confusedTitle = title(confused);
  const confusion = confused
    ? ` You mixed up ${title(conceptId)} with ${confusedTitle}: compare them side by side.`
    : "";
  return {
    correct,
    score,
    confusedWithConceptId: confused,
    misconceptionTag: confused ? `confused-with:${confused}` : null,
    feedback: correct
      ? `Correct. ${key.explanation}`
      : `Not quite. ${detail}${confusion} ${key.explanation}`.trim(),
  };
}

function trueOf(catalog: Catalog, ownId: string, realId: string | null | undefined): string | null {
  const real = realId && realId !== ownId ? catalog.byId.get(realId) : undefined;
  const own = catalog.byId.get(ownId);
  return real && own ? `This describes ${real.title}, not ${own.title}.` : null;
}

export function explainObjective(
  catalog: Catalog,
  card: StudyCard,
  key: ObjectiveKey,
): AnswerBreakdown | null {
  if (card.format === "exam_mcq" && key.format === "exam_mcq") {
    const expected = new Set(key.correctOptionIds);
    const whyWrong = (option: { id: string; text: string }): string | null => {
      const conceptId = key.optionConceptIds[option.id];
      const concept = conceptId ? catalog.byId.get(conceptId) : undefined;
      if (!concept || concept.id === card.conceptId) {
        return null;
      }
      if (card.multiSelect) {
        return trueOf(catalog, card.conceptId, concept.id);
      }
      const summary = sentence(concept.summary);
      return option.text.trim().toLowerCase() === concept.title.toLowerCase()
        ? summary
        : `${concept.title}: ${summary}`;
    };
    return {
      format: "exam_mcq",
      options: card.options.map((o) => {
        const correct = expected.has(o.id);
        const label = `${o.text.trim()}: `;
        const explanation = key.explanation.startsWith(label)
          ? key.explanation.slice(label.length)
          : key.explanation;
        const whyRight = card.multiSelect ? null : explanation;
        return { id: o.id, correct, why: correct ? whyRight : whyWrong(o) };
      }),
      explanation: card.multiSelect ? key.explanation : null,
    };
  }
  if (card.format === "yes_no_triplet" && key.format === "yes_no_triplet") {
    return {
      format: "yes_no_triplet",
      statements: card.statements.map((s, i) => {
        const answer = key.answers[i] ?? false;
        return {
          id: s.id,
          answer,
          why: answer ? null : trueOf(catalog, card.conceptId, key.statementConceptIds[i]),
        };
      }),
      explanation: key.explanation,
    };
  }
  if (key.format === "contrast_drill") {
    return { format: "contrast_drill", mapping: key.mapping, explanation: key.explanation };
  }
  return null;
}

export interface FreeTextGrade {
  score: number;
  feedback: string;
  missingPoints: string[];
  misconceptionTag: string | null;
  confusedWithConceptId: string | null;
  followUpPrompt: string | null;
}

const REJECTION =
  /\b(not|no|false|wrong|incorrect|actually|instead|rather|isn'?t|doesn'?t|don'?t|cannot|can'?t|mistake|flaw(?:ed)?|error|confus\w*|faux|erreur|pas)\b/i;

export interface CoverageResult {
  score: number;
  covered: KeyPoint[];
  missing: KeyPoint[];
}

export function measureCoverage(key: FreeTextKey, text: string): CoverageResult {
  if (words(text).length < 3) {
    return { score: 0, covered: [], missing: key.keyPoints };
  }
  const answerTerms = termSet(text);
  const covered: KeyPoint[] = [];
  const missing: KeyPoint[] = [];
  let pointSum = 0;
  for (const point of key.keyPoints) {
    const cov = Math.min(1, overlap(point.terms, answerTerms) / Math.max(1, point.need));
    pointSum += cov;
    if (cov >= 1) {
      covered.push(point);
    } else {
      missing.push(point);
    }
  }
  const pointScore = key.keyPoints.length === 0 ? 0 : pointSum / key.keyPoints.length;
  const keywordTerms = key.keywords.map((k) => terms(k)).filter((t) => t.length > 0);
  const keywordHits = keywordTerms.filter((t) => t.every((x) => answerTerms.has(x))).length;
  const keywordScore =
    keywordTerms.length === 0
      ? pointScore
      : Math.min(1, keywordHits / Math.min(2, keywordTerms.length));
  let score = 0.8 * pointScore + 0.2 * keywordScore;
  if (key.format === "adversarial_trap" && !REJECTION.test(text)) {
    score *= 0.85;
  }
  return { score: round(Math.min(1, score), 2), covered, missing };
}

export function localFollowUpPrompt(
  concept: SyllabusConcept,
  missing: readonly KeyPoint[],
): string {
  const target = missing[0];
  if (!target) {
    return `You are close. Add one more precise detail about ${concept.title} that an exam question could test.`;
  }
  const cues = cueWords(target.text, 3);
  const cueText = cues.length > 0 ? cues.map((c) => `"${c}"`).join(", ") : "its defining property";
  return `You're on the right track, but one idea is missing. Think about ${cueText}: how does that apply to ${concept.title}? Add it in one or two sentences.`;
}

function detectFreeTextConfusion(
  catalog: Catalog,
  concept: SyllabusConcept,
  key: FreeTextKey,
  text: string,
  coverage: CoverageResult,
): string | null {
  if (key.format === "adversarial_trap") {
    const named =
      key.keyPoints.length > 1 && coverage.covered.includes(key.keyPoints[0] as KeyPoint);
    return !named && coverage.score < FOLLOW_UP_MIN_SCORE ? key.confusedWithConceptId : null;
  }
  if (coverage.score >= FOLLOW_UP_MIN_SCORE) {
    return null;
  }
  const answerTerms = termSet(text);
  const own = overlap(terms(factsOf(concept).join(" ")), answerTerms);
  let best: { id: string; hits: number } | null = null;
  for (const p of relatedConcepts(catalog, concept, 3)) {
    const hits = overlap(terms(factsOf(p).join(" ")), answerTerms);
    if (hits >= 3 && hits > own && (!best || hits > best.hits)) {
      best = { id: p.id, hits };
    }
  }
  return best?.id ?? null;
}

export function gradeLocalFreeText(
  catalog: Catalog,
  concept: SyllabusConcept,
  key: FreeTextKey,
  text: string,
  partialAllowed: boolean,
): FreeTextGrade {
  const coverage = measureCoverage(key, text);
  const confused = detectFreeTextConfusion(catalog, concept, key, text, coverage);
  const total = key.keyPoints.length;
  const partial =
    partialAllowed && coverage.score >= FOLLOW_UP_MIN_SCORE && coverage.score < PASS_SCORE;
  let feedback: string;
  if (coverage.score >= PASS_SCORE) {
    feedback = `Strong answer: you covered ${coverage.covered.length}/${total} key points. ${key.explanation}`;
  } else if (partial) {
    feedback = `Partially there: you covered ${coverage.covered.length}/${total} key points. Answer the follow-up to complete it.`;
  } else {
    const missing = coverage.missing.map((p) => sentence(p.text)).join(" ");
    feedback = `Not yet. Missing: ${missing} ${key.explanation}`.trim();
  }
  if (confused) {
    feedback = `${feedback} It looks like you mixed this up with ${catalog.byId.get(confused)?.title ?? confused}.`;
  }
  return {
    score: coverage.score,
    feedback,
    missingPoints: coverage.missing.map((p) => p.text),
    misconceptionTag: confused
      ? key.format === "adversarial_trap"
        ? `missed-trap:${confused}`
        : `confused-with:${confused}`
      : null,
    confusedWithConceptId: confused,
    followUpPrompt: partial ? localFollowUpPrompt(concept, coverage.missing) : null,
  };
}

export function gradeLocalFollowUp(
  catalog: Catalog,
  concept: SyllabusConcept,
  key: FreeTextKey,
  originalText: string,
  followUpText: string,
): FreeTextGrade {
  const grade = gradeLocalFreeText(
    catalog,
    concept,
    key,
    `${originalText}\n${followUpText}`,
    false,
  );
  return { ...grade, followUpPrompt: null };
}
