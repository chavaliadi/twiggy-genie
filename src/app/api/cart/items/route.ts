import { withCtx } from "@/server/auth/request";
import { ok, parseBody } from "@/server/http";
import { AddToCartInputSchema } from "@/server/schemas";
import { addToCart } from "@/server/services/cart";

export const POST = withCtx(async (req, ctx) => {
  const parsed = await parseBody(req, AddToCartInputSchema);
  if ("error" in parsed) return parsed.error;
  const cart = await addToCart(ctx, parsed.data);
  return ok(cart);
});
