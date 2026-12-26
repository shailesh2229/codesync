import { Router } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { aiExplainSchema } from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { env } from "../env.js";
import { asyncHandler, forbidden, HttpError, parse } from "../lib/http.js";
import { requireUser } from "../auth/sessions.js";
import { requireAccess } from "../rooms/access.js";

const SYSTEM = `You explain code to developers working together in a shared editor.
Given a selected snippet, write a short explanation in Markdown with these sections:
## What it does
## How it works (step by step, refer to identifiers in backticks)
## Complexity (time and space, with one-line justification)
## Edge cases and risks (bullets)
Be concrete and brief. Do not rewrite the whole snippet; at most show a 1–5 line suggestion if a bug is obvious.`;

export function aiRouter(db: Db) {
  const r = Router();
  let client: Anthropic | null = null;

  r.get("/ai/status", (_req, res) => {
    res.json({ enabled: env.aiEnabled, model: env.aiEnabled ? env.aiModel : null, perHour: env.aiPerHour });
  });

  r.post("/ai/explain", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const input = parse(aiExplainSchema, req.body);
    const access = await requireAccess(db, input.roomId, me.id, "room:read");
    const file = await db.file.findUnique({ where: { id: input.fileId }, select: { roomId: true, name: true } });
    if (!file || file.roomId !== access.roomId) throw forbidden("That file is not in this room");
    if (!env.aiEnabled) throw new HttpError(503, "AI explanations are turned off on this server. Set ANTHROPIC_API_KEY to enable them.", "ai_disabled");

    // AI stays off during interviews unless the host allows it.
    const interview = await db.interview.findFirst({ where: { roomId: access.roomId, status: { in: ["running", "paused"] } } });
    if (interview && !interview.allowAi && access.role !== "owner") throw forbidden("The host has turned off AI help for this interview");

    const used = await db.aiUsage.count({ where: { userId: me.id, createdAt: { gt: new Date(Date.now() - 3600_000) } } });
    if (used >= env.aiPerHour) throw new HttpError(429, `You have used all ${env.aiPerHour} explanations for this hour`, "rate_limited");
    await db.aiUsage.create({ data: { userId: me.id, roomId: access.roomId, chars: input.code.length } });

    client ??= new Anthropic();
    try {
      // Only the selected snippet is sent; never the whole room.
      const message = await client.beta.messages
        .stream({
          model: env.aiModel,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "medium" },
          system: SYSTEM,
          messages: [{ role: "user", content: `File: ${file.name} (${input.language})\n\n\`\`\`${input.language}\n${input.code}\n\`\`\`` }],
        })
        .finalMessage();
      if (message.stop_reason === "refusal") throw new HttpError(422, "The AI declined to explain this snippet.", "ai_refused");
      const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
      res.json({ explanation: text || "No explanation was returned.", model: message.model, remaining: env.aiPerHour - used - 1 });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, "The AI provider is busy. Try again shortly.", "provider_rate_limited");
      if (e instanceof Anthropic.AuthenticationError) throw new HttpError(503, "The AI provider rejected the server's credentials.", "ai_auth");
      if (e instanceof Anthropic.APIError) throw new HttpError(502, `The AI provider returned an error (${e.status ?? "network"}).`, "ai_error");
      throw e;
    }
  }));

  return r;
}
