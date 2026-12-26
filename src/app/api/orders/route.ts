import { withCtx } from "@/server/auth/request";
import { ok, parseBody } from "@/server/http";
import { PlaceOrderInputSchema } from "@/server/schemas";
import { listOrders, placeOrder } from "@/server/services/orders";

export const GET = withCtx(async (_req, ctx) => {
  const rows = await listOrders(ctx);
  return ok({ orders: rows });
});

export const POST = withCtx(async (req, ctx) => {
  const parsed = await parseBody(req, PlaceOrderInputSchema);
  if ("error" in parsed) return parsed.error;
  const order = await placeOrder(ctx, parsed.data);
  return ok(order, 201);
});
