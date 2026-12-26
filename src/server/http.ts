import { NextResponse } from "next/server";
import { z } from "zod";
import type { ErrorCode } from "@/lib/policy";

export class ServiceError extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;
  readonly status: number;

  constructor(code: ErrorCode, message: string, details?: unknown, status?: number) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    this.details = details;
    this.status = status ?? statusForCode(code);
  }
}

export function statusForCode(code: ErrorCode): number {
  switch (code) {
    case "UNAUTHORIZED":
      return 401;
    case "NOT_FOUND":
      return 404;
    case "VALIDATION_ERROR":
      return 400;
    default:
      return 409;
  }
}

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(code: ErrorCode, message: string, status?: number, details?: unknown) {
  const error: { code: ErrorCode; message: string; details?: unknown } = {
    code,
    message,
  };
  if (details !== undefined) {
    error.details = details;
  }
  return NextResponse.json({ ok: false, error }, { status: status ?? statusForCode(code) });
}

export async function parseBody<T extends z.ZodType>(
  req: Request,
  schema: T,
): Promise<{ data: z.infer<T> } | { error: NextResponse }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { error: fail("VALIDATION_ERROR", "Request body must be valid JSON.", 400) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      error: fail(
        "VALIDATION_ERROR",
        "Invalid request body.",
        400,
        parsed.error.issues,
      ),
    };
  }
  return { data: parsed.data };
}

export function handleRouteError(err: unknown) {
  if (err instanceof ServiceError) {
    return fail(err.code, err.message, err.status, err.details);
  }
  console.error("[api] unexpected error:", err);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Unexpected server error." } },
    { status: 500 },
  );
}
