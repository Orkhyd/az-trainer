import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const root = resolve(import.meta.dirname, "..");
const stub = (name: string) => resolve(root, "demo/stubs", name);

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function demoHtml(): Plugin {
  let build = false;
  return {
    name: "az900-demo-html",
    configResolved(config) {
      build = config.command === "build";
    },
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const entry = html.replace("/src/main.tsx", "../demo/main.ts");
        if (!build) {
          return entry;
        }
        return entry.replace(
          "<head>",
          `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
        );
      },
    },
  };
}

export default defineConfig({
  base: process.env.DEMO_BASE ?? "/",
  plugins: [react(), tailwindcss(), demoHtml()],
  resolve: {
    alias: {
      "bun:sqlite": resolve(root, "demo/kit/sqlite.ts"),
      "node:crypto": stub("node-crypto.ts"),
      "node:fs": stub("node-fs.ts"),
      "node:path": stub("node-path.ts"),
      "@google/genai": stub("google-genai.ts"),
    },
  },
  server: {
    fs: { allow: [root] },
  },
  build: {
    outDir: "dist-demo",
    emptyOutDir: true,
    target: "es2022",
  },
});
