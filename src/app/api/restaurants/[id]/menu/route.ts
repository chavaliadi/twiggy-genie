import { withCtx } from "@/server/auth/request";
import { ok } from "@/server/http";
import { getMenu } from "@/server/services/catalog";

export const GET = withCtx<{ params: Promise<{ id: string }> }>(
  async (_req, ctx, routeContext) => {
    const { id } = await routeContext.params;
    const menu = await getMenu(ctx, id);
    return ok(menu);
  },
);
