import { getCtx } from "@/server/auth/request";
import { fail, handleRouteError } from "@/server/http";
import { trackOrder } from "@/server/services/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const POLL_MS = 3000;
const MAX_STREAM_MS = 55_000;

function formatEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function isTerminal(status: string): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}

export async function GET(
  req: Request,
  routeContext: { params: Promise<{ id: string }> },
) {
  const ctx = await getCtx(req);
  if (!ctx) {
    return fail("UNAUTHORIZED", "Valid session or bearer token is required.", 401);
  }

  const { id } = await routeContext.params;
  let initial;
  try {
    initial = await trackOrder(ctx, id);
  } catch (err) {
    return handleRouteError(err);
  }

  const encoder = new TextEncoder();
  const startedAt = Date.now();
  let lastStatus = initial.status;
  let timer: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(formatEvent(event, data)));
      };

      const close = () => {
        if (closed) return;
        closed = true;
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        try {
          controller.close();
        } catch {
          // Already closed by client disconnect.
        }
      };

      req.signal.addEventListener("abort", close, { once: true });

      send("status", {
        order_id: initial.order_id,
        status: initial.status,
        eta_remaining_minutes: initial.eta_remaining_minutes,
      });

      if (isTerminal(initial.status)) {
        close();
        return;
      }

      timer = setInterval(() => {
        if (closed) return;
        if (Date.now() - startedAt >= MAX_STREAM_MS) {
          send("reconnect", {});
          close();
          return;
        }

        void trackOrder(ctx, id)
          .then((current) => {
            if (closed) return;
            if (current.status !== lastStatus) {
              lastStatus = current.status;
              send("status", {
                order_id: current.order_id,
                status: current.status,
                eta_remaining_minutes: current.eta_remaining_minutes,
              });
            }
            if (isTerminal(current.status)) {
              close();
            }
          })
          .catch(() => {
            // Keep stream open on transient DB hiccups; next tick or reconnect retries.
          });
      }, POLL_MS);
    },
    cancel() {
      closed = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
