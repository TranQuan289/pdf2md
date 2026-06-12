import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: [
      "extension-pyodide/lib/**",
      "extension-pyodide/_locales/**",
      "node_modules/**",
      "store-assets/**",
      "coverage/**",
    ],
  },
  js.configs.recommended,
  {
    rules: {
      // The codebase intentionally uses empty catch blocks to swallow
      // best-effort failures (storage, clipboard, messaging).
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" },
      ],
    },
  },
  {
    // Extension contexts: popup, offscreen, background, constants.
    files: ["extension-pyodide/**/*.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.browser, ...globals.webextensions },
    },
  },
  {
    // Build/dev scripts run under Node.
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node },
    },
  },
  {
    // Vitest specs run in a jsdom environment with chrome mocked in.
    files: ["tests/**/*.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.browser, ...globals.node, ...globals.webextensions },
    },
  },
];
