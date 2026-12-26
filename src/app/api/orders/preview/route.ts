import { withCtx } from "@/server/auth/request";
import { ok } from "@/server/http";
import { previewOrder } from "@/server/services/orders";

export const POST = withCtx(async (_req, ctx) => {
  const preview = await previewOrder(ctx);
  return ok(preview);
});
