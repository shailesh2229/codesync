import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const WEB = process.env.WEB_URL ?? "http://localhost:3200";
const API = (process.env.API_URL ?? "http://localhost:4100") + "/api/v1";
const headers = { origin: WEB };

async function signUp(request: APIRequestContext, name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const res = await request.post(`${API}/auth/register`, { data: { email, password: "correct-horse-battery", displayName: name }, headers });
  expect(res.status()).toBe(201);
}

const editorText = (page: Page) =>
  page.evaluate(() => (window as unknown as { monaco?: typeof import("monaco-editor") }).monaco?.editor.getEditors()[0]?.getModel()?.getValue() ?? "").catch(() => "");

async function typeAtEnd(page: Page, text: string) {
  await page.evaluate(() => {
    const ed = (window as unknown as { monaco: typeof import("monaco-editor") }).monaco.editor.getEditors()[0]!;
    const m = ed.getModel()!;
    const end = m.getPositionAt(m.getValueLength());
    ed.setPosition(end);
    ed.focus();
  });
  await page.keyboard.type(text, { delay: 15 });
}

async function waitSaved(page: Page) {
  await expect(page.getByTestId("save-status")).toContainText("All changes saved");
}

test("two people edit, chat, run and restore together", async ({ browser }) => {
  const ada = await (await browser.newContext()).newPage();
  const grace = await (await browser.newContext()).newPage();

  await signUp(ada.request, "Ada");
  await signUp(grace.request, "Grace");

  const { room } = await (await ada.request.post(`${API}/rooms`, { data: { name: "Pairing", visibility: "private", template: "javascript" }, headers })).json();
  const { token } = await (await ada.request.post(`${API}/rooms/${room.id}/invites`, { data: { role: "editor", expiresInHours: 1, maxRedemptions: 1 }, headers })).json();

  await ada.goto(`/room/${room.id}`);
  await expect(ada.locator(".monaco-editor")).toBeVisible();
  await expect.poll(() => editorText(ada)).toContain("formatGreeting");

  // Grace joins through the invite link.
  await grace.goto(`/join#${token}`);
  await grace.getByRole("button", { name: "Join room" }).click();
  await grace.waitForURL(`**/room/${room.id}`);
  await expect.poll(() => editorText(grace)).toContain("formatGreeting");

  // Edits flow both ways.
  await typeAtEnd(ada, "\n// from Ada");
  await expect.poll(() => editorText(grace)).toContain("// from Ada");
  await typeAtEnd(grace, "\n// from Grace");
  await expect.poll(() => editorText(ada)).toContain("// from Grace");

  // Concurrent typing converges to the same text.
  await Promise.all([typeAtEnd(ada, "\nconst a = 1;"), typeAtEnd(grace, "\nconst g = 2;")]);
  await waitSaved(ada);
  await waitSaved(grace);
  await expect.poll(async () => (await editorText(ada)) === (await editorText(grace))).toBe(true);
  const merged = await editorText(ada);
  expect(merged).toContain("const a = 1;");
  expect(merged).toContain("const g = 2;");

  // Ada sees Grace's cursor with her name.
  await expect(ada.locator(".cs-remote-caret").first()).toBeAttached();

  // Chat.
  await grace.getByTestId("chat-input").fill("Line 4 looks off");
  await grace.keyboard.press("Enter");
  await expect(ada.getByTestId("chat-log")).toContainText("Line 4 looks off");

  // Run: output is shared with the room.
  await ada.getByTestId("run-button").click();
  await expect(ada.getByTestId("run-output")).toContainText("Hello, Ada!");
  await grace.getByRole("button", { name: "Expand output" }).click();
  await expect(grace.getByTestId("run-output")).toContainText("Hello, Ada!");

  // Offline edits reach the other person after reconnecting.
  await grace.context().setOffline(true);
  await typeAtEnd(grace, "\n// written offline");
  await grace.waitForTimeout(500);
  await grace.context().setOffline(false);
  await expect.poll(() => editorText(ada), { timeout: 30_000 }).toContain("// written offline");

  // Save a version, change the file, restore: both editors show the version.
  await waitSaved(ada);
  await ada.getByTestId("side-history").click();
  await ada.getByLabel("Version name").fill("Checkpoint");
  await ada.getByRole("button", { name: "Save", exact: true }).click();
  await expect(ada.getByText("Checkpoint", { exact: true })).toBeVisible();
  const checkpoint = await editorText(ada);
  await typeAtEnd(ada, "\n// after checkpoint");
  await expect.poll(() => editorText(grace)).toContain("// after checkpoint");
  await waitSaved(ada);
  await ada.getByRole("button", { name: "Restore" }).first().click();
  await ada.getByRole("button", { name: "Restore version" }).click();
  await expect.poll(() => editorText(ada)).toBe(checkpoint);
  await expect.poll(() => editorText(grace)).toBe(checkpoint);

  // Editing keeps working after the restore.
  await typeAtEnd(grace, "\n// after restore");
  await expect.poll(() => editorText(ada)).toContain("// after restore");
});

test("a viewer can read but not edit", async ({ browser }) => {
  const owner = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();
  await signUp(owner.request, "Owner");
  await signUp(viewer.request, "Viewer");
  const { room } = await (await owner.request.post(`${API}/rooms`, { data: { name: "Read only", visibility: "private", template: "javascript" }, headers })).json();
  const { token } = await (await owner.request.post(`${API}/rooms/${room.id}/invites`, { data: { role: "viewer", expiresInHours: 1, maxRedemptions: 1 }, headers })).json();
  await viewer.goto(`/join#${token}`);
  await viewer.getByRole("button", { name: "Join room" }).click();
  await viewer.waitForURL(`**/room/${room.id}`);
  await expect.poll(() => editorText(viewer)).toContain("formatGreeting");
  const before = await editorText(viewer);
  await typeAtEnd(viewer, "nope");
  await viewer.waitForTimeout(500);
  expect(await editorText(viewer)).toBe(before);
  await expect(viewer.getByTestId("save-status")).toContainText(/View only|Read only/i);
});
