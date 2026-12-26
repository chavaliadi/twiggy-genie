import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  CONFIRMATION_TTL_MS,
  HIGH_VALUE_THRESHOLD,
  canCancel,
  cartHash,
  cartTotal,
  checkCart,
  etaMinutes,
  statusAt,
  statusTimeline,
  validateConfirmation,
} from "@/lib/policy";
import type { Ctx } from "@/server/context";
import { db, withTransaction } from "@/server/db";
import {
  cartItems,
  carts,
  orderPreviews,
  orders,
  type OrderItemSnapshot,
} from "@/server/db/schema";
import { ServiceError } from "@/server/http";
import type {
  CancelOrderOutput,
  PlaceOrderInput,
  PlaceOrderOutput,
  PreviewOrderOutput,
  TrackOrderOutput,
} from "@/server/schemas";
import { formatCartView, loadCartForUser } from "./cart";

function getSimSpeed(): number {
  const parsed = Number(process.env.SIM_SPEED ?? "1");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function generateConfirmationId(): string {
  return `CNF-${randomBytes(12).toString("hex")}`;
}

function generateOrderId(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const bytes = randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `ORD-${suffix}`;
}

export async function previewOrder(ctx: Ctx): Promise<PreviewOrderOutput> {
  const loaded = await loadCartForUser(ctx.userId);
  const violations = checkCart(ctx.profile, loaded.lines, loaded.restaurant);
  if (violations.length > 0) {
    throw new ServiceError(violations[0].code, violations[0].message, violations);
  }

  const total = cartTotal(loaded.lines);
  const maxPrep = Math.max(...loaded.lines.map((l) => l.dish.prep_minutes));
  const eta = etaMinutes(maxPrep, ctx.profile, loaded.restaurant!);
  const confirmationId = generateConfirmationId();
  const requiresHighValueAck = total > HIGH_VALUE_THRESHOLD;
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  await db.insert(orderPreviews).values({
    confirmation_id: confirmationId,
    user_id: ctx.userId,
    cart_hash: cartHash(loaded.lines),
    total,
    requires_high_value_ack: requiresHighValueAck,
    expires_at: expiresAt,
    used_at: null,
  });

  const view = formatCartView(ctx, loaded);
  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    items: view.items,
    total,
    eta_minutes: eta,
    address: ctx.profile.address,
    over_budget: total > ctx.profile.budget,
    requires_high_value_ack: requiresHighValueAck,
  };
}

export async function placeOrder(
  ctx: Ctx,
  input: PlaceOrderInput,
): Promise<PlaceOrderOutput> {
  const now = new Date();

  return withTransaction(async (tx) => {
    const preview = input.confirmation_id
      ? ((
          await tx
            .select({
              confirmation_id: orderPreviews.confirmation_id,
              user_id: orderPreviews.user_id,
              cart_hash: orderPreviews.cart_hash,
              total: orderPreviews.total,
              requires_high_value_ack: orderPreviews.requires_high_value_ack,
              expires_at: orderPreviews.expires_at,
              used_at: orderPreviews.used_at,
            })
            .from(orderPreviews)
            .where(
              and(
                eq(orderPreviews.confirmation_id, input.confirmation_id),
                eq(orderPreviews.user_id, ctx.userId),
              ),
            )
            .limit(1)
        )[0] ?? null)
      : null;

    const loaded = await loadCartForUser(ctx.userId, tx);
    const currentHash = cartHash(loaded.lines);

    const confirmViolations = validateConfirmation({
      preview,
      userId: ctx.userId,
      currentCartHash: currentHash,
      acknowledgeHighValue: input.acknowledge_high_value,
      now,
    });
    if (confirmViolations.length > 0) {
      throw new ServiceError(
        confirmViolations[0].code,
        confirmViolations[0].message,
        confirmViolations,
      );
    }

    // Defense in depth: re-check all cart, diet, allergen, open, and city rules.
    const cartViolations = checkCart(ctx.profile, loaded.lines, loaded.restaurant);
    if (cartViolations.length > 0) {
      throw new ServiceError(
        cartViolations[0].code,
        cartViolations[0].message,
        cartViolations,
      );
    }

    // Atomic single-use claim prevents double-spend under concurrent requests.
    const [claimed] = await tx
      .update(orderPreviews)
      .set({ used_at: now })
      .where(
        and(
          eq(orderPreviews.confirmation_id, input.confirmation_id!),
          eq(orderPreviews.user_id, ctx.userId),
          isNull(orderPreviews.used_at),
        ),
      )
      .returning({ confirmation_id: orderPreviews.confirmation_id });

    if (!claimed) {
      throw new ServiceError(
        "CONFIRMATION_USED",
        "This confirmation was already used. Preview again to place a new order.",
      );
    }

    const total = cartTotal(loaded.lines);
    const maxPrep = Math.max(...loaded.lines.map((l) => l.dish.prep_minutes));
    const eta = etaMinutes(maxPrep, ctx.profile, loaded.restaurant!);
    const orderId = generateOrderId();
    const itemsSnapshot: OrderItemSnapshot[] = loaded.lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      qty: l.quantity,
      price: l.dish.price,
    }));

    await tx.insert(orders).values({
      id: orderId,
      user_id: ctx.userId,
      restaurant_id: loaded.restaurant!.id,
      items: itemsSnapshot,
      total,
      address: ctx.profile.address,
      status: "PLACED",
      placed_at: now,
      eta_minutes: eta,
      cancelled_at: null,
    });

    await tx.delete(cartItems).where(eq(cartItems.user_id, ctx.userId));
    await tx
      .update(carts)
      .set({ restaurant_id: null, updated_at: now })
      .where(eq(carts.user_id, ctx.userId));

    return {
      order_id: orderId,
      status: "PLACED" as const,
      eta_minutes: eta,
      total,
    };
  });
}

type OrderRow = typeof orders.$inferSelect;

async function syncOrder(ctx: Ctx, row: OrderRow, now = new Date()): Promise<TrackOrderOutput> {
  const simSpeed = getSimSpeed();
  const status = statusAt(row.placed_at, now, simSpeed, row.cancelled_at !== null);

  if (status !== row.status) {
    await db
      .update(orders)
      .set({ status })
      .where(and(eq(orders.id, row.id), eq(orders.user_id, ctx.userId)));
  }

  const elapsedMinutes = ((now.getTime() - row.placed_at.getTime()) / 60000) * simSpeed;
  const etaRemaining =
    status === "DELIVERED" || status === "CANCELLED"
      ? 0
      : Math.max(0, Math.ceil(row.eta_minutes - elapsedMinutes));

  return {
    order_id: row.id,
    restaurant_id: row.restaurant_id,
    status,
    total: row.total,
    address: row.address,
    placed_at: row.placed_at.toISOString(),
    cancelled_at: row.cancelled_at ? row.cancelled_at.toISOString() : null,
    eta_minutes: row.eta_minutes,
    eta_remaining_minutes: etaRemaining,
    timeline: statusTimeline(row.placed_at, simSpeed),
    items: row.items,
  };
}

export async function trackOrder(ctx: Ctx, orderId?: string): Promise<TrackOrderOutput> {
  const [row] = orderId
    ? await db
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.user_id, ctx.userId)))
        .limit(1)
    : await db
        .select()
        .from(orders)
        .where(eq(orders.user_id, ctx.userId))
        .orderBy(desc(orders.placed_at))
        .limit(1);

  if (!row) {
    throw new ServiceError(
      "NOT_FOUND",
      orderId ? `Order "${orderId}" was not found.` : "You have no orders yet.",
    );
  }

  return syncOrder(ctx, row);
}

export async function cancelOrder(ctx: Ctx, orderId: string): Promise<CancelOrderOutput> {
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.user_id, ctx.userId)))
    .limit(1);

  if (!row) {
    throw new ServiceError("NOT_FOUND", `Order "${orderId}" was not found.`);
  }

  const now = new Date();
  const currentStatus = statusAt(
    row.placed_at,
    now,
    getSimSpeed(),
    row.cancelled_at !== null,
  );

  if (!canCancel(currentStatus)) {
    if (currentStatus !== row.status) {
      await db
        .update(orders)
        .set({ status: currentStatus })
        .where(and(eq(orders.id, row.id), eq(orders.user_id, ctx.userId)));
    }
    throw new ServiceError(
      "CANNOT_CANCEL",
      `Order ${row.id} is already ${currentStatus} and can no longer be cancelled.`,
    );
  }

  await db
    .update(orders)
    .set({ status: "CANCELLED", cancelled_at: now })
    .where(and(eq(orders.id, row.id), eq(orders.user_id, ctx.userId)));

  return {
    order_id: row.id,
    status: "CANCELLED",
  };
}

export async function listOrders(ctx: Ctx): Promise<TrackOrderOutput[]> {
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.user_id, ctx.userId))
    .orderBy(desc(orders.placed_at));

  const now = new Date();
  return Promise.all(rows.map((row) => syncOrder(ctx, row, now)));
}
