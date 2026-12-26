import type { TestCase } from "@codesync/shared";

/**
 * Appended to the frozen source. Exposes `fnName` (declared or exported) so the
 * sandbox can call it for every test case. Runs as an ES module.
 */
export function harnessSuffix(fnName: string): string {
  return `\n;globalThis.__codesync_fn = (typeof ${fnName} !== "undefined") ? ${fnName} : undefined;\n`;
}

/** Canonical JSON for comparing outputs: object keys sorted, undefined → null. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]));
    }
    return v === undefined ? null : v;
  });
}

export function compareTest(tc: TestCase, actual: string | undefined, error: string | undefined) {
  let passed = false;
  if (!error && actual !== undefined) {
    try {
      passed = canonical(JSON.parse(actual)) === canonical(JSON.parse(tc.expected));
    } catch {
      passed = actual.trim() === tc.expected.trim();
    }
  }
  return { id: tc.id, name: tc.name, passed, actual: actual ?? "", expected: tc.expected, error, hidden: tc.hidden };
}
