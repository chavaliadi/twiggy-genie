import { withCtx } from "@/server/auth/request";
import { ok } from "@/server/http";
import { cancelOrder } from "@/server/services/orders";

export const POST = withCtx<{ params: Promise<{ id: string }> }>(
  async (_req, ctx, routeContext) => {
    const { id } = await routeContext.params;
    const result = await cancelOrder(ctx, id);
    return ok(result);
  },
);
