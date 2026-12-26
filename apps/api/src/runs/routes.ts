import { Router } from "express";
import { runCreateSchema } from "@codesync/shared";
import { z } from "zod";
import { asyncHandler, parse } from "../lib/http.js";
import { requireUser } from "../auth/sessions.js";
import type { RunService } from "./service.js";

export function runsRouter(runs: RunService) {
  const r = Router();
  r.post("/runs", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const input = parse(runCreateSchema.extend({ socketId: z.string().max(64).optional() }), req.body);
    res.status(201).json({ run: await runs.create(me, input) });
  }));
  r.get("/runs/:id", asyncHandler(async (req, res) => {
    res.json({ run: await runs.get(requireUser(req), req.params.id as string) });
  }));
  r.delete("/runs/:id", asyncHandler(async (req, res) => {
    res.json({ run: await runs.cancel(requireUser(req), req.params.id as string) });
  }));
  r.get("/rooms/:id/runs", asyncHandler(async (req, res) => {
    res.json({ runs: await runs.list(requireUser(req), req.params.id as string) });
  }));
  return r;
}
