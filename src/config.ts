import { resolve } from "node:path";
import { z } from "zod";

export interface AppConfig {
  port: number;
  dataDir: string;
  syllabusPath: string;
  geminiApiKey: string | null;
  geminiModel: string;
  appPin: string | null;
  sessionSecret: string | null;
  nodeEnv: "development" | "production" | "test";
}

const optionalText = z
  .string()
  .optional()
  .transform((v) => {
    const t = v?.trim() ?? "";
    return t.length > 0 ? t : null;
  });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATA_DIR: z.string().trim().min(1).default("./data"),
  SYLLABUS_PATH: z.string().trim().min(1).default("./data/syllabus.json"),
  GEMINI_API_KEY: optionalText,
  GEMINI_MODEL: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v.trim() : "gemini-2.5-flash")),
  APP_PIN: optionalText,
  SESSION_SECRET: optionalText,
  NODE_ENV: z
    .string()
    .optional()
    .transform((v) => (v === "production" || v === "test" ? v : "development")),
});

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const e = parsed.data;
  return {
    port: e.PORT,
    dataDir: resolve(e.DATA_DIR),
    syllabusPath: resolve(e.SYLLABUS_PATH),
    geminiApiKey: e.GEMINI_API_KEY,
    geminiModel: e.GEMINI_MODEL,
    appPin: e.APP_PIN,
    sessionSecret: e.SESSION_SECRET,
    nodeEnv: e.NODE_ENV,
  };
}
