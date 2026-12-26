import { withCtx } from "@/server/auth/request";
import { ok } from "@/server/http";
import { clearCart, viewCart } from "@/server/services/cart";

export const GET = withCtx(async (_req, ctx) => {
  const cart = await viewCart(ctx);
  return ok(cart);
});

export const DELETE = withCtx(async (_req, ctx) => {
  const cart = await clearCart(ctx);
  return ok(cart);
});
