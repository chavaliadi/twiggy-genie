import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { checkDish, type OrderStatus } from "@/lib/policy";
import type { Ctx } from "@/server/context";
import { db } from "@/server/db";
import {
  dishes as dishesTable,
  orders as ordersTable,
  restaurants as restaurantsTable,
  type OrderItemSnapshot,
} from "@/server/db/schema";
import type { ProfileWithUsualOutput } from "@/server/schemas";

export interface UsualOrderInput {
  restaurant_id: string;
  status: OrderStatus;
  placed_at: Date;
  items: OrderItemSnapshot[];
}

export interface PickedUsual {
  restaurant_id: string;
  order_count: number;
  top_dishes: Array<{ dish_id: string; name: string; price: number }>;
}

/** Pure selector: most-ordered non-cancelled restaurant (ties -> most recent) and its top 2 dishes by qty. */
export function pickUsual(orders: UsualOrderInput[]): PickedUsual | null {
  const byRestaurant = new Map<
    string,
    {
      count: number;
      latestAt: number;
      dishes: Map<string, { dish_id: string; name: string; price: number; qty: number }>;
    }
  >();

  for (const order of orders) {
    if (order.status === "CANCELLED") continue;
    const placedMs = order.placed_at.getTime();
    let bucket = byRestaurant.get(order.restaurant_id);
    if (!bucket) {
      bucket = { count: 0, latestAt: placedMs, dishes: new Map() };
      byRestaurant.set(order.restaurant_id, bucket);
    }
    bucket.count += 1;
    if (placedMs > bucket.latestAt) bucket.latestAt = placedMs;

    for (const item of order.items) {
      const existing = bucket.dishes.get(item.dish_id);
      if (existing) {
        existing.qty += item.qty;
        if (placedMs >= bucket.latestAt) {
          existing.name = item.name;
          existing.price = item.price;
        }
      } else {
        bucket.dishes.set(item.dish_id, {
          dish_id: item.dish_id,
          name: item.name,
          price: item.price,
          qty: item.qty,
        });
      }
    }
  }

  if (byRestaurant.size === 0) return null;

  const [winnerId, winner] = [...byRestaurant.entries()].sort((a, b) => {
    if (b[1].count !== a[1].count) return b[1].count - a[1].count;
    return b[1].latestAt - a[1].latestAt;
  })[0];

  const topDishes = [...winner.dishes.values()]
    .sort((a, b) => {
      if (b.qty !== a.qty) return b.qty - a.qty;
      return a.name.localeCompare(b.name);
    })
    .slice(0, 2)
    .map(({ dish_id, name, price }) => ({ dish_id, name, price }));

  return {
    restaurant_id: winnerId,
    order_count: winner.count,
    top_dishes: topDishes,
  };
}

export async function getProfile(ctx: Ctx): Promise<ProfileWithUsualOutput> {
  const base = {
    diet: ctx.profile.diet,
    allergens: ctx.profile.allergens,
    budget: ctx.profile.budget,
    city: ctx.profile.city,
    address: ctx.profile.address,
  };

  const rows = await db
    .select({
      restaurant_id: ordersTable.restaurant_id,
      status: ordersTable.status,
      placed_at: ordersTable.placed_at,
      items: ordersTable.items,
    })
    .from(ordersTable)
    .where(and(eq(ordersTable.user_id, ctx.userId), ne(ordersTable.status, "CANCELLED")))
    .orderBy(desc(ordersTable.placed_at));

  const picked = pickUsual(rows);
  if (!picked) {
    return { ...base, usual: null };
  }

  const [restaurant] = await db
    .select({
      id: restaurantsTable.id,
      name: restaurantsTable.name,
      city: restaurantsTable.city,
      lat: restaurantsTable.lat,
      lng: restaurantsTable.lng,
      is_open: restaurantsTable.is_open,
    })
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, picked.restaurant_id))
    .limit(1);

  const dishIds = picked.top_dishes.map((d) => d.dish_id);
  const dishRows =
    dishIds.length > 0
      ? await db
          .select({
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
          .from(dishesTable)
          .where(inArray(dishesTable.id, dishIds))
      : [];
  const dishMap = new Map(dishRows.map((d) => [d.id, d]));

  return {
    ...base,
    usual: {
      restaurant_id: picked.restaurant_id,
      restaurant_name: restaurant?.name ?? picked.restaurant_id,
      order_count: picked.order_count,
      top_dishes: picked.top_dishes.map((item) => {
        const dish = dishMap.get(item.dish_id);
        if (!restaurant || !dish) {
          return {
            ...item,
            allowed: false,
            blocked_reason: "This dish is no longer available.",
          };
        }
        const violations = checkDish(ctx.profile, dish, restaurant);
        return {
          dish_id: dish.id,
          name: dish.name,
          price: dish.price,
          allowed: violations.length === 0,
          ...(violations.length > 0 ? { blocked_reason: violations[0].message } : {}),
        };
      }),
    },
  };
}
