import { withCtx } from "@/server/auth/request";
import { ok } from "@/server/http";
import { trackOrder } from "@/server/services/orders";

export const GET = withCtx<{ params: Promise<{ id: string }> }>(
  async (_req, ctx, routeContext) => {
    const { id } = await routeContext.params;
    const order = await trackOrder(ctx, id);
    return ok(order);
  },
);
