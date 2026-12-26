import { utimesSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const WEB = process.env.WEB_URL ?? "http://localhost:3200";
const API = (process.env.API_URL ?? "http://localhost:4100") + "/api/v1";
const headers = { origin: WEB };
type Monaco = typeof import("monaco-editor");

async function signUp(request: APIRequestContext, name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const res = await request.post(`${API}/auth/register`, { data: { email, password: "correct-horse-battery", displayName: name }, headers });
  expect(res.status()).toBe(201);
}

const editorText = (page: Page) =>
  page.evaluate(() => (window as unknown as { monaco?: Monaco }).monaco?.editor.getEditors()[0]?.getModel()?.getValue() ?? "").catch(() => "");

async function typeAtEnd(page: Page, text: string) {
  await page.evaluate(() => {
    const ed = (window as unknown as { monaco: Monaco }).monaco.editor.getEditors()[0]!;
    const m = ed.getModel()!;
    ed.setPosition(m.getPositionAt(m.getValueLength()));
    ed.focus();
  });
  await page.keyboard.type(text, { delay: 10 });
}

async function replaceAll(page: Page, text: string) {
  await page.evaluate((t) => {
    const ed = (window as unknown as { monaco: Monaco }).monaco.editor.getEditors()[0]!;
    const m = ed.getModel()!;
    ed.executeEdits("test", [{ range: m.getFullModelRange(), text: t }]);
  }, text);
}

async function sharedRoom(owner: Page, guests: Page[], template = "javascript") {
  const { room } = await (await owner.request.post(`${API}/rooms`, { data: { name: "Team", visibility: "private", template }, headers })).json();
  for (const g of guests) {
    const { token } = await (await owner.request.post(`${API}/rooms/${room.id}/invites`, { data: { role: "editor", expiresInHours: 1, maxRedemptions: 1 }, headers })).json();
    const r = await g.request.post(`${API}/invites/redeem`, { data: { token }, headers });
    expect(r.ok()).toBe(true);
  }
  return room.id as string;
}

test("a visitor tries the live demo without an account", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("hero-demo").first().click();
  await page.waitForURL("**/demo");
  // Visitors are told about playback recording before they pick a scenario.
  await expect(page.getByTestId("demo-recording-notice")).toContainText("recorded for playback");
  await page.getByTestId("demo-collab").click();
  await page.waitForURL("**/room/**");
  await expect(page.getByTestId("demo-badge")).toContainText("Demo");
  // The scripted teammate shows up and starts typing.
  await expect.poll(() => editorText(page), { timeout: 30_000 }).toContain("byLength");
  await expect(page.getByTestId("chat-log")).toContainText(/Maya/, { timeout: 20_000 });

  // Reset gives a fresh room.
  const before = page.url();
  await page.getByTestId("demo-reset").click();
  await page.getByRole("button", { name: /Reset demo/i }).click();
  await expect.poll(() => page.url()).not.toBe(before);
  await expect(page.getByTestId("demo-badge")).toBeVisible();
});

test("a candidate in the interview demo starts on the problem and runs the tests", async ({ page }) => {
  await page.goto("/demo");
  await page.getByTestId("demo-interview").click();
  await page.waitForURL("**/room/**");
  // The problem statement opens first, not the chat.
  await expect(page.getByText("Time left")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("You're the candidate", { exact: false })).toBeVisible();
  await expect.poll(() => editorText(page)).toContain("function solve");
  // The main button runs the tests during an interview.
  await expect(page.getByTestId("run-button")).toHaveText(/Run tests/);
  await replaceAll(page, "function solve(nums, target) {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    const j = seen.get(target - nums[i]);\n    if (j !== undefined) return [j, i];\n    seen.set(nums[i], i);\n  }\n}\n");
  await page.getByTestId("run-button").click();
  await expect(page.getByText("5/5 passed").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("run-output")).toContainText("Negatives");
});

test("five people editing at once converge on the same text", async ({ browser }) => {
  // Five browser contexts are heavy on small CI runners and laptops.
  test.setTimeout(180_000);
  const names = ["Ada", "Grace", "Alan", "Edsger", "Barbara"];
  const pages = await Promise.all(names.map(async () => (await browser.newContext()).newPage()));
  await Promise.all(pages.map((p, i) => signUp(p.request, names[i]!)));
  const roomId = await sharedRoom(pages[0]!, pages.slice(1));
  await Promise.all(pages.map((p) => p.goto(`/room/${roomId}`)));
  for (const p of pages) await expect.poll(() => editorText(p), { timeout: 30_000 }).toContain("formatGreeting");

  await Promise.all(pages.map((p, i) => typeAtEnd(p, `\n// line from ${names[i]}`)));
  for (const p of pages) await expect(p.getByTestId("save-status")).toContainText("All changes saved", { timeout: 20_000 });
  await expect
    .poll(async () => new Set(await Promise.all(pages.map(editorText))).size, { timeout: 20_000 })
    .toBe(1);
  const text = await editorText(pages[0]!);
  for (const n of names) expect(text).toContain(`// line from ${n}`);
  await Promise.all(pages.map((p) => p.context().close()));
});

test("code runs in a sandbox with no network or page access", async ({ page }) => {
  await signUp(page.request, "Probe");
  const roomId = await sharedRoom(page, []);
  await page.goto(`/room/${roomId}`);
  await expect.poll(() => editorText(page)).toContain("formatGreeting");
  await replaceAll(
    page,
    [
      `const probe = async (label, fn) => { try { await fn(); console.log(label, "OPEN"); } catch (e) { console.log(label, "BLOCKED"); } };`,
      `await probe("api", () => fetch("${API}/auth/me", { credentials: "include" }));`,
      `await probe("internet", () => fetch("https://example.com"));`,
      `await probe("websocket", () => new Promise((ok, fail) => { const w = new WebSocket("ws://localhost:4100"); w.onopen = ok; w.onerror = fail; }));`,
      `console.log("document", typeof document, "cookie", typeof document === "undefined" ? "none" : document.cookie);`,
      `console.log("storage", typeof localStorage);`,
    ].join("\n"),
  );
  await page.getByTestId("run-button").click();
  const out = page.getByTestId("run-output");
  await expect(out).toContainText("storage", { timeout: 20_000 });
  await expect(out).toContainText("api BLOCKED");
  await expect(out).toContainText("internet BLOCKED");
  await expect(out).toContainText("websocket BLOCKED");
  await expect(out).toContainText("document undefined");
  await expect(out).toContainText("storage undefined");

  // An infinite loop is stopped by the wall clock.
  await replaceAll(page, "while (true) {}");
  await page.getByTestId("run-button").click();
  await expect(out).toContainText(/time limit|timed out/i, { timeout: 20_000 });
});

// Needs the API running under `tsx watch` (npm run dev:api); touching a source file restarts it.
test("editing survives an API restart", async ({ browser }) => {
  test.skip(!!process.env.CI, "needs the API in watch mode");
  // How long the process takes to restart depends on the machine; reconnection is timed separately below.
  test.setTimeout(300_000);
  const ada = await (await browser.newContext()).newPage();
  const grace = await (await browser.newContext()).newPage();
  await signUp(ada.request, "Ada");
  await signUp(grace.request, "Grace");
  const roomId = await sharedRoom(ada, [grace]);
  await Promise.all([ada.goto(`/room/${roomId}`), grace.goto(`/room/${roomId}`)]);
  await expect.poll(() => editorText(grace)).toContain("formatGreeting");

  const entry = resolve(__dirname, "../apps/api/src/index.ts");
  const now = new Date();
  utimesSync(entry, now, now);
  // Keep typing while the server goes away and comes back.
  await expect(ada.getByTestId("save-status")).toContainText(/Reconnecting|Offline|Connecting/, { timeout: 15_000 });
  await typeAtEnd(ada, "\n// typed during restart");
  // Wait for the API process itself to come back...
  await expect
    .poll(async () => (await ada.request.get(`${API}/health`, { timeout: 5_000 }).catch(() => null))?.ok() ?? false, { timeout: 180_000, intervals: [1_000] })
    .toBe(true);
  // ...then the client must reconnect and flush the offline edit promptly.
  await expect(ada.getByTestId("save-status")).toContainText("All changes saved", { timeout: 30_000 });
  await expect.poll(() => editorText(grace), { timeout: 30_000 }).toContain("// typed during restart");
  await typeAtEnd(grace, "\n// after restart");
  await expect.poll(() => editorText(ada)).toContain("// after restart");
});
