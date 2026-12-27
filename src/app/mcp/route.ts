import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { userFromToken } from "@/server/auth/tokens";
import type { Ctx } from "@/server/context";
import { OperationTimeoutError, withTimeout } from "@/server/timeout";
import { createTwiggyMcpServer } from "@/server/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, mcp-session-id, mcp-protocol-version",
  "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function unauthorized(): Response {
  return withCors(
    new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "WWW-Authenticate": "Bearer",
      },
    }),
  );
}

function temporarilyUnavailable(): Response {
  return withCors(
    new Response(JSON.stringify({ error: "temporarily_unavailable" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

// Bearer only (never cookies) so browsers cannot be CSRF'd into placing orders.
function readBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return match[1].trim() || null;
}

async function handleMcpRequest(req: Request): Promise<Response> {
  const bearer = readBearerToken(req);
  if (!bearer) return unauthorized();

  let ctx: Ctx | null;
  try {
    ctx = await withTimeout(() => userFromToken(bearer), 10_000);
  } catch (error) {
    if (error instanceof OperationTimeoutError) return temporarilyUnavailable();
    throw error;
  }
  if (!ctx) return unauthorized();

  const server = createTwiggyMcpServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const res = await transport.handleRequest(req);
    return withCors(res);
  } catch (err) {
    console.error("[mcp] transport error:", err);
    return withCors(
      new Response(JSON.stringify({ error: "internal_error" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }),
    );
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: Request): Promise<Response> {
  return handleMcpRequest(req);
}

export async function POST(req: Request): Promise<Response> {
  return handleMcpRequest(req);
}

export async function DELETE(req: Request): Promise<Response> {
  return handleMcpRequest(req);
}
