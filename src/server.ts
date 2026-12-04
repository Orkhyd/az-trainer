import { existsSync, mkdirSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import type { Hono } from "hono";
import type { SyllabusData } from "../shared/types.ts";
import { createApp } from "./app.ts";
import { buildCatalog } from "./catalog.ts";
import { type AppConfig, loadConfig } from "./config.ts";
import { openDatabase } from "./db.ts";
import { createAiEngine } from "./gemini.ts";
import { readSettings } from "./repo.ts";
import { loadSyllabus } from "./syllabus.ts";

export function loadSyllabusFile(path: string): SyllabusData {
  if (!existsSync(path)) {
    throw new Error(
      `Syllabus not found at ${path}. Provide data/syllabus.json or set SYLLABUS_PATH.`,
    );
  }
  return loadSyllabus(path);
}

export function mountStatic(app: Hono, distDir: string): void {
  const root = resolve(distDir);
  const index = join(root, "index.html");
  app.get("*", async (c) => {
    if (c.req.path.startsWith("/api/")) {
      return c.json({ error: "Not found" }, 404);
    }
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(c.req.path);
    } catch {
      return c.text("Bad request", 400);
    }
    const target = resolve(root, `.${decodedPath}`);
    if (target.startsWith(root + sep)) {
      const file = Bun.file(target);
      if (await file.exists()) {
        const immutable = c.req.path.startsWith("/assets/");
        return new Response(file, {
          headers: immutable ? { "cache-control": "public, max-age=31536000, immutable" } : {},
        });
      }
    }
    if (existsSync(index)) {
      return new Response(Bun.file(index), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
      });
    }
    return c.text("Frontend not built. Run bun run build.", 404);
  });
}

export function startServer(config: AppConfig = loadConfig()) {
  const syllabus = loadSyllabusFile(config.syllabusPath);
  mkdirSync(config.dataDir, { recursive: true });
  const db = openDatabase(join(config.dataDir, "az900.db"));
  const ai = createAiEngine(
    buildCatalog(syllabus),
    config.geminiApiKey,
    () => readSettings(db).geminiModel,
  );
  const app = createApp({ db, syllabus, ai, config });
  if (config.nodeEnv === "production") {
    mountStatic(app, resolve(import.meta.dir, "..", "web", "dist"));
  }
  const server = Bun.serve({ port: config.port, fetch: app.fetch });
  console.log(
    `AZ-900 trainer listening on http://localhost:${server.port} (${ai.isGeminiConfigured() ? "Gemini" : "local fallback"})`,
  );
  return server;
}

if (import.meta.main) {
  try {
    startServer();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
