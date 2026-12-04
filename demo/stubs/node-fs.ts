import { unavailable } from "./unavailable.ts";

export function existsSync(..._args: unknown[]): never {
  return unavailable("node:fs existsSync");
}

export function mkdirSync(..._args: unknown[]): never {
  return unavailable("node:fs mkdirSync");
}

export function readFileSync(..._args: unknown[]): never {
  return unavailable("node:fs readFileSync");
}

export function statSync(..._args: unknown[]): never {
  return unavailable("node:fs statSync");
}
