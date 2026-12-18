import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { ZodError, z } from "zod";

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = "error", details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, message, "bad_request", details);
export const unauthorized = (message = "Giriş tələb olunur") =>
  new HttpError(401, message, "unauthorized");
export const forbidden = (message = "Bu əməliyyat üçün icazəniz yoxdur") =>
  new HttpError(403, message, "forbidden");
export const notFound = (message = "Tapılmadı") => new HttpError(404, message, "not_found");
export const conflict = (message: string, details?: unknown) =>
  new HttpError(409, message, "conflict", details);
export const unavailable = (message: string) =>
  new HttpError(503, message, "feature_not_configured");

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = flattenZod(result.error);
    // Schemas written for people carry Azerbaijani messages; show the first one.
    const custom = Object.values(details).find((message) => /[əğışçöüƏĞİŞÇÖÜ]/.test(message));
    throw badRequest(custom ?? "Məlumatlar düzgün deyil", details);
  }
  return result.data as z.infer<S>;
}

function flattenZod(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown;

/** Express 5 forwards rejected promises, but this keeps handlers explicit. */
export function handler(fn: Handler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function pageParams(req: Request): { limit: number; offset: number; page: number } {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 25));
  return { page, limit, offset: (page - 1) * limit };
}
