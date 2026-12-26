export interface TemplateNode { path: string; content?: string }

export const TEMPLATES: Record<string, TemplateNode[]> = {
  blank: [{ path: "main.js", content: "// Start typing. Everyone in this room sees changes live.\n" }],
  javascript: [
    {
      path: "src/main.js",
      content: `// Run this file with the Run button (⌘/Ctrl + Enter).
// The runner executes one JavaScript file in an isolated sandbox.

function formatGreeting(name) {
  return \`Hello, \${name}!\`;
}

const team = ["Ada", "Linus", "Grace"];
for (const name of team) {
  console.log(formatGreeting(name));
}

const squares = team.map((_, i) => (i + 1) ** 2);
console.log("Sum of squares:", squares.reduce((a, b) => a + b, 0));
`,
    },
    {
      path: "src/utils.js",
      content: `// Helpers you can copy into main.js. Each run executes a single file.
export function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
`,
    },
    {
      path: "README.md",
      content: `# Shared workspace

- Invite a teammate from **Share**.
- Everyone's cursor shows in their own color.
- Save a named version from **History** before big changes.
`,
    },
  ],
  python: [
    {
      path: "main.py",
      content: `# Run this file with the Run button (⌘/Ctrl + Enter).
# Python runs in your browser (Pyodide) inside the same sandbox as JavaScript.

from collections import Counter


def word_counts(text):
    return Counter(text.lower().split())


counts = word_counts("the quick brown fox jumps over the lazy dog the end")
for word, n in counts.most_common(3):
    print(f"{word}: {n}")

print("Squares:", [i * i for i in range(1, 6)])
`,
    },
    { path: "README.md", content: "# Python room\n\nEach run executes one .py file with the Python standard library. There is no network access.\n" },
  ],
  interview: [
    {
      path: "solution.js",
      content: `/**
 * Implement solve(nums, target) for the problem in the Interview panel.
 * Run (⌘/Ctrl + Enter) shows console output; Run tests (⌘/Ctrl + Shift + Enter)
 * calls solve with each test case's arguments.
 */
function solve(nums, target) {
  // your code here
}

console.log(solve([2, 7, 11, 15], 9));
`,
    },
    { path: "notes.md", content: "# Notes\n\nThink out loud here.\n" },
  ],
};
