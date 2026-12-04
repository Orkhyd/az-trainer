import { unavailable } from "./unavailable.ts";

export type Schema = Record<string, unknown>;

export const Type = {
  STRING: "STRING",
  NUMBER: "NUMBER",
  INTEGER: "INTEGER",
  BOOLEAN: "BOOLEAN",
  ARRAY: "ARRAY",
  OBJECT: "OBJECT",
} as const;

export class GoogleGenAI {
  constructor(..._args: unknown[]) {
    unavailable("@google/genai GoogleGenAI");
  }
}
