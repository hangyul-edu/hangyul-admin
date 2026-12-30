import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  globalIgnores(["dist", "dist-e2e", "coverage", "playwright-report", "test-results"]),
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat["recommended-latest"],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2021,
      globals: globals.browser,
    },
  },
  {
    // Build tooling runs in Node, not the browser.
    files: [
      "vite.config.ts",
      "vitest.config.ts",
      "playwright.config.ts",
      "src/csp.ts",
      "eslint.config.js",
      "scripts/**/*.mjs",
      "e2e/**/*.ts",
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["eslint.config.js", "public/**/*.js", "scripts/**/*.mjs"],
    extends: [js.configs.recommended],
  },
  {
    // The boot watchdog is a classic script loaded straight by index.html.
    files: ["public/**/*.js"],
    languageOptions: { sourceType: "script", globals: globals.browser },
  },
]);
