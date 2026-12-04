const STOP_WORDS = new Set(
  [
    "the",
    "and",
    "for",
    "are",
    "but",
    "not",
    "you",
    "your",
    "with",
    "that",
    "this",
    "these",
    "those",
    "from",
    "into",
    "onto",
    "they",
    "them",
    "their",
    "there",
    "then",
    "than",
    "have",
    "has",
    "had",
    "was",
    "were",
    "been",
    "being",
    "will",
    "would",
    "can",
    "could",
    "should",
    "may",
    "might",
    "must",
    "does",
    "did",
    "doing",
    "its",
    "it's",
    "about",
    "also",
    "only",
    "such",
    "each",
    "any",
    "all",
    "some",
    "more",
    "most",
    "other",
    "which",
    "what",
    "when",
    "where",
    "who",
    "whom",
    "why",
    "how",
    "use",
    "used",
    "using",
    "uses",
    "lets",
    "let",
    "via",
    "per",
    "like",
    "very",
    "just",
    "both",
    "within",
    "without",
    "over",
    "under",
    "between",
    "because",
    "while",
    "azure",
    "microsoft",
    "service",
    "services",
    "les",
    "des",
    "une",
    "est",
    "pour",
    "dans",
    "avec",
    "qui",
    "que",
    "sur",
    "par",
    "pas",
  ].map((w) => w.toLowerCase()),
);

export function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.length > 5 && w.endsWith("ing")) {
    w = w.slice(0, -3);
  } else if (w.length > 4 && w.endsWith("ies")) {
    w = `${w.slice(0, -3)}y`;
  } else if (w.length > 4 && w.endsWith("ed")) {
    w = w.slice(0, -2);
  } else if (w.length > 4 && w.endsWith("es")) {
    w = w.slice(0, -2);
  } else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) {
    w = w.slice(0, -1);
  }
  return w;
}

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
}

export function significantWords(text: string): string[] {
  return words(text).filter((w) => (w.length >= 3 || /\d/.test(w)) && !STOP_WORDS.has(w));
}

export function terms(text: string): string[] {
  return [...new Set(significantWords(text).map(stem))];
}

export function termSet(text: string): Set<string> {
  return new Set(terms(text));
}

export function overlap(a: readonly string[], b: ReadonlySet<string>): number {
  let hits = 0;
  for (const t of a) {
    if (b.has(t)) {
      hits += 1;
    }
  }
  return hits;
}

export function similarity(a: string, b: string): number {
  const ta = terms(a);
  const tb = termSet(b);
  if (ta.length === 0 || tb.size === 0) {
    return 0;
  }
  return overlap(ta, tb) / Math.min(ta.length, tb.size);
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function nameVariants(title: string): string[] {
  const variants = new Set<string>([title]);
  const withoutParen = title.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  variants.add(withoutParen);
  for (const prefix of ["Azure ", "Microsoft "]) {
    for (const v of [...variants]) {
      if (v.startsWith(prefix) && v.length > prefix.length + 2) {
        variants.add(v.slice(prefix.length));
      }
    }
  }
  const paren = /\(([^)]+)\)/.exec(title);
  if (paren?.[1] && paren[1].length >= 2) {
    variants.add(paren[1]);
  }
  return [...variants].filter((v) => v.length >= 2).sort((a, b) => b.length - a.length);
}

export function replaceNames(text: string, titles: readonly string[], replacement: string): string {
  let out = text;
  for (const title of titles) {
    for (const variant of nameVariants(title)) {
      out = out.replace(new RegExp(`\\b${escapeRegExp(variant)}\\b`, "gi"), replacement);
    }
  }
  return out;
}

export function mentionsName(text: string, title: string): boolean {
  const lower = text.toLowerCase();
  return nameVariants(title).some((v) => lower.includes(v.toLowerCase()));
}

export function lowerFirst(text: string): string {
  return text.length > 0 ? `${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
}

export function upperFirst(text: string): string {
  return text.length > 0 ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text;
}

export function stripTrailingPeriod(text: string): string {
  return text.trim().replace(/[.!\s]+$/, "");
}

export function sentence(text: string): string {
  const t = upperFirst(stripTrailingPeriod(text));
  return t.length > 0 ? `${t}.` : t;
}

export function cueWords(text: string, count: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of significantWords(text)) {
    if (w.length >= 4 && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
    if (out.length >= count) {
      break;
    }
  }
  return out;
}
