import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError, type ZodType } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: unknown) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, "bad_request", details);
export const unauthorized = (msg = "Sign in to continue") => new HttpError(401, msg, "unauthorized");
export const forbidden = (msg = "You do not have permission to do that") => new HttpError(403, msg, "forbidden");
export const notFound = (msg = "Not found") => new HttpError(404, msg, "not_found");
export const conflict = (msg: string, details?: unknown) => new HttpError(409, msg, "conflict", details);

export function asyncHandler<T extends Request = Request>(fn: (req: T, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    fn(req as T, res, next).catch(next);
  };
}

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw zodToHttp(result.error);
  return result.data;
}

export function zodToHttp(err: ZodError): HttpError {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!fields[key]) fields[key] = issue.message;
  }
  const first = err.issues[0]?.message ?? "Invalid request";
  return new HttpError(400, first, "validation", { fields });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    const h = zodToHttp(err);
    res.status(400).json({ error: h.message, code: h.code, details: h.details });
    return;
  }
  // Prisma unique violations surface as conflicts.
  if (typeof err === "object" && err && (err as { code?: string }).code === "P2002") {
    res.status(409).json({ error: "That name is already taken here", code: "conflict" });
    return;
  }
  if (typeof err === "object" && err && (err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ error: "Request is too large", code: "too_large" });
    return;
  }
  console.error("[api] unhandled error:", err instanceof Error ? err.message : err);
  res.status(500).json({ error: "Something went wrong on our side", code: "internal" });
}
