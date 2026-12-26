import { and, eq } from "drizzle-orm";
import {
  cartTotal,
  checkDish,
  checkQuantity,
  dishBadges,
  etaMinutes,
  type CartLine,
  type Dish,
  type Restaurant,
} from "@/lib/policy";
import type { Ctx } from "@/server/context";
import { db, withTransaction, type DbExecutor } from "@/server/db";
import {
  cartItems,
  carts,
  dishes as dishesTable,
  restaurants as restaurantsTable,
} from "@/server/db/schema";
import { ServiceError } from "@/server/http";
import type { AddToCartInput, CartView, UpdateCartItemInput } from "@/server/schemas";

export interface LoadedCart {
  restaurant: (Restaurant & { name: string; cuisine: string }) | null;
  lines: CartLine[];
}

export async function loadCartForUser(
  userId: string,
  executor: DbExecutor = db,
): Promise<LoadedCart> {
  const [cart] = await executor
    .select({ restaurant_id: carts.restaurant_id })
    .from(carts)
    .where(eq(carts.user_id, userId))
    .limit(1);

  if (!cart || !cart.restaurant_id) {
    return { restaurant: null, lines: [] };
  }

  const [restaurant] = await executor
    .select({
      id: restaurantsTable.id,
      name: restaurantsTable.name,
      city: restaurantsTable.city,
      cuisine: restaurantsTable.cuisine,
      lat: restaurantsTable.lat,
      lng: restaurantsTable.lng,
      is_open: restaurantsTable.is_open,
    })
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, cart.restaurant_id))
    .limit(1);

  const rows = await executor
    .select({
      quantity: cartItems.quantity,
      id: dishesTable.id,
      restaurant_id: dishesTable.restaurant_id,
      name: dishesTable.name,
      veg_type: dishesTable.veg_type,
      jain_friendly: dishesTable.jain_friendly,
      spice_level: dishesTable.spice_level,
      allergens: dishesTable.allergens,
      price: dishesTable.price,
      prep_minutes: dishesTable.prep_minutes,
    })
    .from(cartItems)
    .innerJoin(dishesTable, eq(dishesTable.id, cartItems.dish_id))
    .where(eq(cartItems.user_id, userId));

  const lines: CartLine[] = rows.map((row) => ({
    quantity: row.quantity,
    dish: {
      id: row.id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      veg_type: row.veg_type,
      jain_friendly: row.jain_friendly,
      spice_level: row.spice_level,
      allergens: row.allergens,
      price: row.price,
      prep_minutes: row.prep_minutes,
    },
  }));

  return { restaurant: restaurant ?? null, lines };
}

export function formatCartView(ctx: Ctx, loaded: LoadedCart): CartView {
  if (!loaded.restaurant || loaded.lines.length === 0) {
    return {
      restaurant: null,
      items: [],
      subtotal: 0,
      eta_minutes: null,
      over_budget: false,
    };
  }

  const subtotal = cartTotal(loaded.lines);
  const maxPrep = Math.max(...loaded.lines.map((l) => l.dish.prep_minutes));
  const eta = etaMinutes(maxPrep, ctx.profile, loaded.restaurant);

  return {
    restaurant: {
      id: loaded.restaurant.id,
      name: loaded.restaurant.name,
      city: loaded.restaurant.city,
      cuisine: loaded.restaurant.cuisine,
      is_open: loaded.restaurant.is_open,
    },
    items: loaded.lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      veg_type: l.dish.veg_type,
      jain_friendly: l.dish.jain_friendly,
      spice_level: l.dish.spice_level,
      allergens: l.dish.allergens,
      price: l.dish.price,
      prep_minutes: l.dish.prep_minutes,
      quantity: l.quantity,
      line_total: l.dish.price * l.quantity,
      badges: dishBadges(ctx.profile, l.dish, loaded.restaurant!),
    })),
    subtotal,
    eta_minutes: eta,
    over_budget: subtotal > ctx.profile.budget,
  };
}

export async function viewCart(ctx: Ctx): Promise<CartView> {
  const loaded = await loadCartForUser(ctx.userId);
  return formatCartView(ctx, loaded);
}

async function fetchDishAndRestaurant(
  dishId: string,
): Promise<{ dish: Dish; restaurant: Restaurant & { name: string } }> {
  const [row] = await db
    .select({
      dish_id: dishesTable.id,
      restaurant_id: dishesTable.restaurant_id,
      dish_name: dishesTable.name,
      veg_type: dishesTable.veg_type,
      jain_friendly: dishesTable.jain_friendly,
      spice_level: dishesTable.spice_level,
      allergens: dishesTable.allergens,
      price: dishesTable.price,
      prep_minutes: dishesTable.prep_minutes,
      rest_id: restaurantsTable.id,
      rest_name: restaurantsTable.name,
      city: restaurantsTable.city,
      lat: restaurantsTable.lat,
      lng: restaurantsTable.lng,
      is_open: restaurantsTable.is_open,
    })
    .from(dishesTable)
    .innerJoin(restaurantsTable, eq(restaurantsTable.id, dishesTable.restaurant_id))
    .where(eq(dishesTable.id, dishId))
    .limit(1);

  if (!row) {
    throw new ServiceError("NOT_FOUND", `Dish "${dishId}" was not found.`);
  }

  return {
    dish: {
      id: row.dish_id,
      restaurant_id: row.restaurant_id,
      name: row.dish_name,
      veg_type: row.veg_type,
      jain_friendly: row.jain_friendly,
      spice_level: row.spice_level,
      allergens: row.allergens,
      price: row.price,
      prep_minutes: row.prep_minutes,
    },
    restaurant: {
      id: row.rest_id,
      name: row.rest_name,
      city: row.city,
      lat: row.lat,
      lng: row.lng,
      is_open: row.is_open,
    },
  };
}

export async function addToCart(ctx: Ctx, input: AddToCartInput): Promise<CartView> {
  if (input.quantity === 0) {
    throw new ServiceError("VALIDATION_ERROR", "Quantity must be at least 1.");
  }

  const { dish, restaurant } = await fetchDishAndRestaurant(input.dish_id);

  const dishViolations = checkDish(ctx.profile, dish, restaurant);
  if (dishViolations.length > 0) {
    throw new ServiceError(dishViolations[0].code, dishViolations[0].message, dishViolations);
  }

  await withTransaction(async (tx) => {
    const loaded = await loadCartForUser(ctx.userId, tx);
    const hasDifferentRestaurant =
      loaded.restaurant !== null &&
      loaded.lines.length > 0 &&
      loaded.restaurant.id !== restaurant.id;

    if (hasDifferentRestaurant && !input.replace_cart) {
      throw new ServiceError(
        "CART_RESTAURANT_MISMATCH",
        `Your cart already has items from ${loaded.restaurant!.name}. Pass replace_cart: true to switch to ${restaurant.name}.`,
      );
    }

    const replacing = hasDifferentRestaurant && Boolean(input.replace_cart);
    const existingQty = replacing
      ? 0
      : (loaded.lines.find((l) => l.dish.id === dish.id)?.quantity ?? 0);
    const otherItemsCount = replacing
      ? 0
      : loaded.lines
          .filter((l) => l.dish.id !== dish.id)
          .reduce((sum, l) => sum + l.quantity, 0);

    const nextQty = existingQty + input.quantity;
    const qtyViolations = checkQuantity(nextQty, otherItemsCount);
    if (qtyViolations.length > 0) {
      throw new ServiceError(qtyViolations[0].code, qtyViolations[0].message, qtyViolations);
    }

    if (replacing) {
      await tx.delete(cartItems).where(eq(cartItems.user_id, ctx.userId));
    }

    await tx
      .insert(carts)
      .values({ user_id: ctx.userId, restaurant_id: restaurant.id, updated_at: new Date() })
      .onConflictDoUpdate({
        target: carts.user_id,
        set: { restaurant_id: restaurant.id, updated_at: new Date() },
      });

    await tx
      .insert(cartItems)
      .values({ user_id: ctx.userId, dish_id: dish.id, quantity: nextQty })
      .onConflictDoUpdate({
        target: [cartItems.user_id, cartItems.dish_id],
        set: { quantity: nextQty },
      });
  });

  return viewCart(ctx);
}

export async function updateCartItem(
  ctx: Ctx,
  input: UpdateCartItemInput,
): Promise<CartView> {
  await withTransaction(async (tx) => {
    const loaded = await loadCartForUser(ctx.userId, tx);
    const existing = loaded.lines.find((l) => l.dish.id === input.dish_id);
    if (!existing) {
      throw new ServiceError("NOT_FOUND", `Dish "${input.dish_id}" is not in your cart.`);
    }

    if (input.quantity === 0) {
      await tx
        .delete(cartItems)
        .where(
          and(eq(cartItems.user_id, ctx.userId), eq(cartItems.dish_id, input.dish_id)),
        );
      if (loaded.lines.length === 1) {
        await tx
          .update(carts)
          .set({ restaurant_id: null, updated_at: new Date() })
          .where(eq(carts.user_id, ctx.userId));
      } else {
        await tx
          .update(carts)
          .set({ updated_at: new Date() })
          .where(eq(carts.user_id, ctx.userId));
      }
      return;
    }

    if (loaded.restaurant) {
      const dishViolations = checkDish(ctx.profile, existing.dish, loaded.restaurant);
      if (dishViolations.length > 0) {
        throw new ServiceError(
          dishViolations[0].code,
          dishViolations[0].message,
          dishViolations,
        );
      }
    }

    const otherItemsCount = loaded.lines
      .filter((l) => l.dish.id !== input.dish_id)
      .reduce((sum, l) => sum + l.quantity, 0);
    const qtyViolations = checkQuantity(input.quantity, otherItemsCount);
    if (qtyViolations.length > 0) {
      throw new ServiceError(qtyViolations[0].code, qtyViolations[0].message, qtyViolations);
    }

    await tx
      .update(cartItems)
      .set({ quantity: input.quantity })
      .where(and(eq(cartItems.user_id, ctx.userId), eq(cartItems.dish_id, input.dish_id)));
    await tx
      .update(carts)
      .set({ updated_at: new Date() })
      .where(eq(carts.user_id, ctx.userId));
  });

  return viewCart(ctx);
}

export async function clearCart(ctx: Ctx): Promise<CartView> {
  await withTransaction(async (tx) => {
    await tx.delete(cartItems).where(eq(cartItems.user_id, ctx.userId));
    await tx
      .insert(carts)
      .values({ user_id: ctx.userId, restaurant_id: null, updated_at: new Date() })
      .onConflictDoUpdate({
        target: carts.user_id,
        set: { restaurant_id: null, updated_at: new Date() },
      });
  });

  return viewCart(ctx);
}
