export const sep = "/";

export function resolve(...parts: Array<string | undefined>): string {
  return parts.filter((part): part is string => typeof part === "string").join("/");
}

export function join(...parts: Array<string | undefined>): string {
  return resolve(...parts);
}
