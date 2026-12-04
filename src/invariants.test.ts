import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, resolve } from "node:path";

type Lang = "js" | "css" | "sh";

const ROOT = resolve(import.meta.dir, "..");

const LANG_BY_EXT: Record<string, Lang> = {
  ".ts": "js",
  ".tsx": "js",
  ".js": "js",
  ".jsx": "js",
  ".mjs": "js",
  ".cjs": "js",
  ".css": "css",
  ".sh": "sh",
};

const DIRECTIVES = [
  "biome-ignore",
  "@ts-expect-error",
  "@ts-ignore",
  "eslint-disable",
  "shellcheck disable",
];

const ALLOWED_MARKDOWN = new Set(["CLAUDE.md", "README.md", ".claude/skills/verify/SKILL.md"]);

const SERVER_ONLY_IMPORTS = [
  { test: (s: string) => s.startsWith("bun:"), label: "bun:*" },
  {
    test: (s: string) => s === "@google/genai" || s.startsWith("@google/genai/"),
    label: "@google/genai",
  },
  { test: (s: string) => s === "hono" || s.startsWith("hono/"), label: "hono" },
  { test: (s: string) => /^(?:\.\.\/)+src\//.test(s), label: "src/ serveur" },
];

const SECRET_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "clé Google API", re: /AIza[0-9A-Za-z_-]{35}/ },
  { name: "clé OpenAI/Anthropic", re: /sk-(?:ant-)?[A-Za-z0-9_-]{20,}/ },
  { name: "token GitHub", re: /gh[pousr]_[A-Za-z0-9]{36,}/ },
  { name: "token GitHub fin", re: /github_pat_[A-Za-z0-9_]{40,}/ },
  { name: "token Slack", re: /xox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: "clé AWS", re: /AKIA[0-9A-Z]{16}/ },
  { name: "clé privée", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
];

const SECRET_SCAN_SKIP = new Set(["bun.lock", "web/bun.lock"]);

function git(args: string[]): { ok: boolean; out: string } {
  const proc = Bun.spawnSync(["git", "-c", "core.quotepath=off", ...args], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  return { ok: proc.exitCode === 0, out: proc.stdout.toString() };
}

function repoFiles(): string[] {
  const { out } = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  return [...new Set(out.split("\0").filter(Boolean))].filter((f) => existsSync(resolve(ROOT, f)));
}

function untrackedFiles(): string[] {
  const { out } = git(["ls-files", "-z", "--others", "--exclude-standard"]);
  return out.split("\0").filter(Boolean);
}

function hasHead(): boolean {
  return git(["rev-parse", "--verify", "--quiet", "HEAD"]).ok;
}

function addedLines(): Map<string, Set<number> | "all"> {
  const result = new Map<string, Set<number> | "all">();
  if (!hasHead()) {
    for (const f of repoFiles()) {
      result.set(f, "all");
    }
    return result;
  }
  for (const f of untrackedFiles()) {
    result.set(f, "all");
  }
  const { out } = git([
    "diff",
    "HEAD",
    "--unified=0",
    "--no-color",
    "--no-ext-diff",
    "--no-renames",
    "--no-prefix",
  ]);
  let current: Set<number> | null = null;
  let nextLine = 0;
  for (const line of out.split("\n")) {
    if (line.startsWith("+++ ")) {
      const path = line.slice(4);
      if (path === "/dev/null") {
        current = null;
      } else {
        current = new Set<number>();
        result.set(path, current);
      }
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk?.[1]) {
      nextLine = Number(hunk[1]);
      continue;
    }
    if (current && line.startsWith("+")) {
      current.add(nextLine);
      nextLine += 1;
    }
  }
  return result;
}

const REGEX_KEYWORDS = new Set([
  "return",
  "typeof",
  "case",
  "do",
  "else",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "instanceof",
  "yield",
  "await",
]);

function slashStartsRegex(src: string, i: number): boolean {
  let j = i - 1;
  while (j >= 0 && /\s/.test(src[j] ?? "")) {
    j -= 1;
  }
  if (j < 0) {
    return true;
  }
  const prev = src[j] ?? "";
  if (j === i - 1 && prev === "<") {
    return false;
  }
  if (/[A-Za-z0-9_$]/.test(prev)) {
    let k = j;
    while (k >= 0 && /[A-Za-z0-9_$]/.test(src[k] ?? "")) {
      k -= 1;
    }
    return REGEX_KEYWORDS.has(src.slice(k + 1, j + 1));
  }
  return !(prev === ")" || prev === "]" || prev === "}");
}

export function findComments(src: string, lang: Lang): Map<number, string> {
  const found = new Map<number, string>();
  const record = (line: number, text: string) => {
    if (!found.has(line)) {
      found.set(line, text.trim());
    }
  };
  if (lang === "sh") {
    return findShellComments(src);
  }
  const templateStack: number[] = [];
  let braceDepth = 0;
  let line = 1;
  let i = 0;
  let inTemplate = false;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (inTemplate) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "\n") {
        line += 1;
      } else if (ch === "`") {
        inTemplate = false;
      } else if (ch === "$" && next === "{") {
        templateStack.push(braceDepth);
        braceDepth += 1;
        inTemplate = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === "\n") {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i += 1;
      while (i < n && src[i] !== ch && src[i] !== "\n") {
        i += src[i] === "\\" ? 2 : 1;
      }
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      const text = src.slice(i, stop);
      const spanned = text.split("\n").length - 1;
      for (let l = line; l <= line + spanned; l += 1) {
        record(l, text);
      }
      line += spanned;
      i = stop;
      continue;
    }
    if (lang === "js") {
      if (ch === "`") {
        inTemplate = true;
        i += 1;
        continue;
      }
      if (ch === "{") {
        braceDepth += 1;
      } else if (ch === "}") {
        braceDepth -= 1;
        if (templateStack.length > 0 && templateStack[templateStack.length - 1] === braceDepth) {
          templateStack.pop();
          inTemplate = true;
          i += 1;
          continue;
        }
      } else if (ch === "/" && next === "/") {
        const end = src.indexOf("\n", i);
        record(line, src.slice(i, end === -1 ? n : end));
        i = end === -1 ? n : end;
        continue;
      } else if (ch === "/" && slashStartsRegex(src, i)) {
        i += 1;
        let inClass = false;
        while (i < n && src[i] !== "\n") {
          const c = src[i];
          if (c === "\\") {
            i += 2;
            continue;
          }
          if (c === "[") {
            inClass = true;
          } else if (c === "]") {
            inClass = false;
          } else if (c === "/" && !inClass) {
            break;
          }
          i += 1;
        }
        i += 1;
        continue;
      } else if (ch === "\\") {
        i += 2;
        continue;
      }
    }
    i += 1;
  }
  return found;
}

function findShellComments(src: string): Map<number, string> {
  const found = new Map<number, string>();
  const lines = src.split("\n");
  let quote: "'" | '"' | null = null;
  let heredocEnd: string | null = null;
  for (let idx = 0; idx < lines.length; idx += 1) {
    const text = lines[idx] ?? "";
    if (heredocEnd !== null) {
      if (text.replace(/^\t+/, "") === heredocEnd) {
        heredocEnd = null;
      }
      continue;
    }
    for (let i = 0; i < text.length; i += 1) {
      const c = text[i];
      if (quote === "'") {
        if (c === "'") {
          quote = null;
        }
        continue;
      }
      if (c === "\\") {
        i += 1;
        continue;
      }
      if (quote === '"') {
        if (c === '"') {
          quote = null;
        }
        continue;
      }
      if (c === "'" || c === '"') {
        quote = c;
        continue;
      }
      if (c === "#" && (i === 0 || /[\s;&|()]/.test(text[i - 1] ?? ""))) {
        found.set(idx + 1, text.slice(i).trim());
        break;
      }
    }
    const heredoc = quote === null ? /<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(text) : null;
    if (heredoc?.[1]) {
      heredocEnd = heredoc[1];
    }
  }
  return found;
}

function isExempt(line: number, text: string): boolean {
  if (line === 1 && text.startsWith("#!")) {
    return true;
  }
  return DIRECTIVES.some((d) => text.includes(d));
}

function assertEmpty(violations: string[], message: string): void {
  if (violations.length > 0) {
    throw new Error(`${message}\n${violations.map((v) => `  - ${v}`).join("\n")}`);
  }
  expect(violations).toEqual([]);
}

describe("détecteur de commentaires", () => {
  test("repère les commentaires de ligne, de bloc et JSX", () => {
    const src = "const a = 1; // note\n/* bloc */\nconst el = <div>{/* jsx */}</div>;\n";
    expect([...findComments(src, "js").keys()]).toEqual([1, 2, 3]);
  });

  test("ignore // dans les chaînes, templates et regex", () => {
    const src = [
      'const url = "http://localhost:3000";',
      "const t = `https://$" + "{host}//x`;",
      "const re = /^\\/api\\//;",
      "const d = a / b / c;",
      "const close = <a href='x'>y</a>;",
    ].join("\n");
    expect([...findComments(src, "js").keys()]).toEqual([]);
  });

  test("repère # en shell hors chaînes et hors $#", () => {
    const src = '#!/usr/bin/env bash\necho "#nope" $# $' + "{#x}\nx=1 # note\n# seul\n";
    expect([...findComments(src, "sh").keys()]).toEqual([1, 3, 4]);
  });

  test("CSS : seuls les blocs /* */ comptent", () => {
    expect([...findComments('a { b: url("//x"); }\n/* c */\n', "css").keys()]).toEqual([2]);
  });
});

describe("invariants du dépôt", () => {
  test("aucun commentaire ajouté dans le code (vs HEAD)", () => {
    const violations: string[] = [];
    for (const [file, lines] of addedLines()) {
      const lang = LANG_BY_EXT[extname(file)];
      const abs = resolve(ROOT, file);
      if (!lang || !existsSync(abs)) {
        continue;
      }
      const comments = findComments(readFileSync(abs, "utf8"), lang);
      for (const [line, text] of comments) {
        if ((lines === "all" || lines.has(line)) && !isExempt(line, text)) {
          violations.push(`${file}:${line} ${text.slice(0, 80)}`);
        }
      }
    }
    assertEmpty(
      violations,
      "Supprimer le commentaire ; si la règle compte, en faire un invariant.",
    );
  });

  test("aucun import serveur dans web/src", () => {
    const violations: string[] = [];
    const importRe = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
    for (const file of repoFiles()) {
      if (!file.startsWith("web/src/") || !LANG_BY_EXT[extname(file)]) {
        continue;
      }
      const src = readFileSync(resolve(ROOT, file), "utf8");
      for (const match of src.matchAll(importRe)) {
        const spec = match[1] ?? "";
        const hit = SERVER_ONLY_IMPORTS.find((rule) => rule.test(spec));
        if (hit) {
          violations.push(`${file} importe "${spec}" (${hit.label})`);
        }
      }
    }
    assertEmpty(
      violations,
      "Le front ne doit importer que shared/ et ses dépendances navigateur : passer par l'API /api/* au lieu d'importer du code serveur.",
    );
  });

  test("le code de production n'importe jamais demo/", () => {
    const violations: string[] = [];
    const importRe = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
    for (const file of repoFiles()) {
      const prod =
        file.startsWith("src/") || file.startsWith("shared/") || file.startsWith("web/src/");
      if (!prod || !LANG_BY_EXT[extname(file)]) {
        continue;
      }
      const src = readFileSync(resolve(ROOT, file), "utf8");
      for (const match of src.matchAll(importRe)) {
        const spec = match[1] ?? "";
        if (/(?:^|\/)demo\//.test(spec)) {
          violations.push(`${file} importe "${spec}"`);
        }
      }
    }
    assertEmpty(
      violations,
      "Le code de production ne doit pas dépendre de demo/ : déplacer le code partagé dans src/ ou shared/ et laisser demo/ l'importer.",
    );
  });

  test("demo/ n'importe jamais src/server.ts", () => {
    const violations: string[] = [];
    const importRe = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
    for (const file of repoFiles()) {
      if (!file.startsWith("demo/") || !LANG_BY_EXT[extname(file)]) {
        continue;
      }
      const src = readFileSync(resolve(ROOT, file), "utf8");
      for (const match of src.matchAll(importRe)) {
        const spec = match[1] ?? "";
        if (/(?:^|\/)src\/server(?:\.ts)?$/.test(spec)) {
          violations.push(`${file} importe "${spec}"`);
        }
      }
    }
    assertEmpty(
      violations,
      "La démo tourne dans le navigateur : ne pas importer src/server.ts (Bun.serve, node:fs). Importer app.ts, db.ts ou syllabus.ts à la place.",
    );
  });

  test("aucun secret codé en dur", () => {
    const violations: string[] = [];
    for (const file of repoFiles()) {
      if (SECRET_SCAN_SKIP.has(file)) {
        continue;
      }
      const abs = resolve(ROOT, file);
      if (statSync(abs).size > 2_000_000) {
        continue;
      }
      const src = readFileSync(abs, "utf8");
      for (const { name, re } of SECRET_PATTERNS) {
        if (re.test(src)) {
          violations.push(`${file} : ${name}`);
        }
      }
    }
    assertEmpty(
      violations,
      "Retirer le secret du dépôt, le révoquer, et le lire depuis une variable d'environnement (.env ignoré par git).",
    );
  });

  test("aucun markdown non demandé", () => {
    const violations = repoFiles().filter(
      (f) => f.toLowerCase().endsWith(".md") && !ALLOWED_MARKDOWN.has(f),
    );
    assertEmpty(
      violations,
      `Supprimer ce markdown : seuls ${[...ALLOWED_MARKDOWN].join(", ")} sont autorisés. Une règle qui compte devient un invariant.`,
    );
  });

  test("scripts shell des hooks et du déploiement : LF, exécutables, bash -n", () => {
    const violations: string[] = [];
    for (const file of repoFiles()) {
      if (
        !file.endsWith(".sh") ||
        !(file.startsWith(".claude/hooks/") || file.startsWith("deploy/"))
      ) {
        continue;
      }
      const abs = resolve(ROOT, file);
      if (readFileSync(abs, "utf8").includes("\r")) {
        violations.push(`${file} : fins de ligne CRLF (convertir en LF)`);
      }
      if ((statSync(abs).mode & 0o111) === 0) {
        violations.push(`${file} : non exécutable (chmod +x)`);
      }
      const check = Bun.spawnSync(["bash", "-n", abs], { stdout: "pipe", stderr: "pipe" });
      if (check.exitCode !== 0) {
        violations.push(`${file} : bash -n → ${check.stderr.toString().trim()}`);
      }
    }
    assertEmpty(
      violations,
      "Les hooks doivent tourner sous Linux sans shell de login : LF, chmod +x, syntaxe bash valide.",
    );
  });
});
