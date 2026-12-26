// Self-host Monaco (AMD build) and the Pyodide runtime so neither needs a CDN.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

function findPackage(...parts) {
  let dir = process.cwd();
  for (let i = 0; i < 5; i++) {
    const candidate = join(dir, "node_modules", ...parts);
    if (existsSync(candidate)) return candidate;
    dir = resolve(dir, "..");
  }
  return null;
}

const monaco = findPackage("monaco-editor", "min", "vs");
if (monaco) {
  const dest = join(process.cwd(), "public", "monaco", "vs");
  mkdirSync(dest, { recursive: true });
  cpSync(monaco, dest, { recursive: true });
  console.log("Copied Monaco to public/monaco/vs");
} else console.warn("monaco-editor/min/vs not found");

// Only the core runtime and standard library; no extra packages are fetched at run time.
const pyodide = findPackage("pyodide");
if (pyodide) {
  const dest = join(process.cwd(), "public", "pyodide");
  mkdirSync(dest, { recursive: true });
  for (const f of ["pyodide.js", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) {
    cpSync(join(pyodide, f), join(dest, f));
  }
  console.log("Copied Pyodide to public/pyodide");
} else console.warn("pyodide not found");
