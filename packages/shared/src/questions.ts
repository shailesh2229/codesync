import type { TestCase } from "./runs.ts";

export type Difficulty = "easy" | "medium" | "hard";

export interface Question {
  id: string;
  title: string;
  difficulty: Difficulty;
  minutes: number;
  topics: string[];
  functionName: string;
  /** Parameter names, used to build starter code. */
  params: string[];
  prompt: string;
  testCases: TestCase[];
}

const t = (id: string, name: string, input: unknown[], expected: unknown, hidden = false): TestCase => ({
  id, name, input: JSON.stringify(input), expected: JSON.stringify(expected), ...(hidden ? { hidden } : {}),
});

/** Built-in interview questions. Inputs are JSON argument lists for `solve`. */
export const QUESTIONS: Question[] = [
  {
    id: "two-sum", title: "Two sum", difficulty: "easy", minutes: 20, topics: ["arrays", "hash maps"],
    functionName: "solve", params: ["nums", "target"],
    prompt: `Given an array of integers \`nums\` and an integer \`target\`, return the indices of the two numbers that add up to \`target\`.

- Each input has exactly one solution.
- You may not use the same element twice.
- Return the indices in increasing order.

**Example:** \`solve([2, 7, 11, 15], 9)\` returns \`[0, 1]\`.`,
    testCases: [
      t("t1", "Example", [[2, 7, 11, 15], 9], [0, 1]),
      t("t2", "Middle pair", [[3, 2, 4], 6], [1, 2]),
      t("t3", "Zeros", [[0, 4, 3, 0], 0], [0, 3]),
      t("t4", "Duplicates", [[3, 3], 6], [0, 1], true),
      t("t5", "Negatives", [[-1, -2, -3, -4, -5], -8], [2, 4], true),
    ],
  },
  {
    id: "valid-parentheses", title: "Valid parentheses", difficulty: "easy", minutes: 15, topics: ["stacks", "strings"],
    functionName: "solve", params: ["s"],
    prompt: `Given a string \`s\` containing only \`()[]{}\`, return \`true\` if every bracket is closed by the same type of bracket in the correct order.

**Example:** \`solve("()[]{}")\` returns \`true\`; \`solve("(]")\` returns \`false\`.`,
    testCases: [
      t("t1", "Simple pair", ["()"], true),
      t("t2", "Three kinds", ["()[]{}"], true),
      t("t3", "Mismatched", ["(]"], false),
      t("t4", "Interleaved", ["([)]"], false, true),
      t("t5", "Nested", ["{[]}"], true, true),
      t("t6", "Empty string", [""], true, true),
      t("t7", "Unclosed", ["(("], false, true),
    ],
  },
  {
    id: "stock-profit", title: "Best time to buy and sell", difficulty: "easy", minutes: 20, topics: ["arrays", "greedy"],
    functionName: "solve", params: ["prices"],
    prompt: `\`prices[i]\` is a stock's price on day \`i\`. Buy on one day and sell on a later day. Return the maximum profit, or \`0\` if no profit is possible.

**Example:** \`solve([7, 1, 5, 3, 6, 4])\` returns \`5\` (buy at 1, sell at 6).`,
    testCases: [
      t("t1", "Example", [[7, 1, 5, 3, 6, 4]], 5),
      t("t2", "Falling prices", [[7, 6, 4, 3, 1]], 0),
      t("t3", "Short", [[2, 4, 1]], 2, true),
      t("t4", "Single day", [[1]], 0, true),
      t("t5", "Late low", [[3, 3, 5, 0, 0, 3, 1, 4]], 4, true),
    ],
  },
  {
    id: "merge-intervals", title: "Merge intervals", difficulty: "medium", minutes: 30, topics: ["sorting", "intervals"],
    functionName: "solve", params: ["intervals"],
    prompt: `Given a list of \`[start, end]\` intervals, merge all overlapping intervals and return them sorted by start. Intervals that touch (\`[1, 4]\` and \`[4, 5]\`) overlap.

**Example:** \`solve([[1, 3], [2, 6], [8, 10], [15, 18]])\` returns \`[[1, 6], [8, 10], [15, 18]]\`.`,
    testCases: [
      t("t1", "Example", [[[1, 3], [2, 6], [8, 10], [15, 18]]], [[1, 6], [8, 10], [15, 18]]),
      t("t2", "Touching", [[[1, 4], [4, 5]]], [[1, 5]]),
      t("t3", "Unsorted", [[[1, 4], [0, 4]]], [[0, 4]], true),
      t("t4", "Contained", [[[1, 4], [2, 3]]], [[1, 4]], true),
      t("t5", "Single", [[[5, 7]]], [[5, 7]], true),
    ],
  },
  {
    id: "longest-substring", title: "Longest substring without repeats", difficulty: "medium", minutes: 30, topics: ["strings", "sliding window"],
    functionName: "solve", params: ["s"],
    prompt: `Return the length of the longest substring of \`s\` that has no repeated characters.

**Example:** \`solve("abcabcbb")\` returns \`3\` ("abc").`,
    testCases: [
      t("t1", "Example", ["abcabcbb"], 3),
      t("t2", "One letter", ["bbbbb"], 1),
      t("t3", "Inside", ["pwwkew"], 3),
      t("t4", "Empty", [""], 0, true),
      t("t5", "Restart", ["dvdf"], 3, true),
      t("t6", "Mirror", ["abba"], 2, true),
    ],
  },
  {
    id: "product-except-self", title: "Product of array except self", difficulty: "medium", minutes: 30, topics: ["arrays", "prefix sums"],
    functionName: "solve", params: ["nums"],
    prompt: `Return an array where element \`i\` is the product of every element of \`nums\` except \`nums[i]\`. Solve it in O(n) without division.

**Example:** \`solve([1, 2, 3, 4])\` returns \`[24, 12, 8, 6]\`.`,
    testCases: [
      t("t1", "Example", [[1, 2, 3, 4]], [24, 12, 8, 6]),
      t("t2", "With a zero", [[-1, 1, 0, -3, 3]], [0, 0, 9, 0, 0]),
      t("t3", "Two numbers", [[2, 3]], [3, 2], true),
      t("t4", "Two zeros", [[0, 0]], [0, 0], true),
    ],
  },
  {
    id: "trapping-rain-water", title: "Trapping rain water", difficulty: "hard", minutes: 45, topics: ["two pointers", "arrays"],
    functionName: "solve", params: ["heights"],
    prompt: `\`heights\` describes an elevation map where each bar has width 1. Return how many units of rain water it traps.

**Example:** \`solve([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1])\` returns \`6\`.`,
    testCases: [
      t("t1", "Example", [[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], 6),
      t("t2", "Basin", [[4, 2, 0, 3, 2, 5]], 9),
      t("t3", "Empty", [[]], 0, true),
      t("t4", "Descending edge", [[5, 4, 1, 2]], 1, true),
      t("t5", "Cup", [[2, 0, 2]], 2, true),
    ],
  },
  {
    id: "edit-distance", title: "Edit distance", difficulty: "hard", minutes: 45, topics: ["dynamic programming", "strings"],
    functionName: "solve", params: ["a", "b"],
    prompt: `Return the minimum number of single-character insertions, deletions or replacements needed to turn string \`a\` into string \`b\`.

**Example:** \`solve("horse", "ros")\` returns \`3\`.`,
    testCases: [
      t("t1", "Example", ["horse", "ros"], 3),
      t("t2", "Longer", ["intention", "execution"], 5),
      t("t3", "Both empty", ["", ""], 0, true),
      t("t4", "Delete all", ["abc", ""], 3, true),
      t("t5", "Classic", ["kitten", "sitting"], 3, true),
    ],
  },
];

export function findQuestion(id: string | null | undefined): Question | undefined {
  return id ? QUESTIONS.find((q) => q.id === id) : undefined;
}

/** Starter code for a question in a runnable language. */
export function starterCode(q: Pick<Question, "functionName" | "params" | "title">, language: "javascript" | "python"): string {
  if (language === "python") {
    return `# ${q.title}\n# Run tests to call ${q.functionName}() with each test case's arguments.\n\ndef ${q.functionName}(${q.params.join(", ")}):\n    pass\n`;
  }
  return `// ${q.title}\n// Run tests to call ${q.functionName}() with each test case's arguments.\n\nfunction ${q.functionName}(${q.params.join(", ")}) {\n  // your code here\n}\n`;
}
