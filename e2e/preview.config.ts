import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import { PORT } from "./support/env";

interface VercelHeaders {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

// Serves the build with the response headers production sends (vercel.json),
// so a journey the Content-Security-Policy would break there breaks here.
const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as VercelHeaders;
const everywhere = vercel.headers.find((rule) => rule.source === "/(.*)");
if (!everywhere) throw new Error("vercel.json sets no headers for every path");

export default defineConfig({
  build: { outDir: "dist-e2e" },
  preview: {
    port: PORT,
    strictPort: true,
    headers: Object.fromEntries(everywhere.headers.map(({ key, value }) => [key, value])),
  },
});
