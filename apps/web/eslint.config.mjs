import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored runtime assets copied by scripts/copy-assets.mjs.
    "public/monaco/**",
    "public/pyodide/**",
  ]),
  {
    // These two rules exist for the React Compiler, which this app does not enable.
    // Our flagged effects sync with outside systems (sockets, Yjs, location.hash)
    // or load data on mount, so they stay visible as warnings rather than errors.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
    },
  },
]);

export default eslintConfig;
