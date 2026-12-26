import { withCtx } from "@/server/auth/request";
import { ok, parseBody } from "@/server/http";
import { UpdateCartItemBodySchema } from "@/server/schemas";
import { updateCartItem } from "@/server/services/cart";

export const PATCH = withCtx<{ params: Promise<{ dishId: string }> }>(
  async (req, ctx, routeContext) => {
    const { dishId } = await routeContext.params;
    const parsed = await parseBody(req, UpdateCartItemBodySchema);
    if ("error" in parsed) return parsed.error;
    const cart = await updateCartItem(ctx, {
      dish_id: dishId,
      quantity: parsed.data.quantity,
    });
    return ok(cart);
  },
);
