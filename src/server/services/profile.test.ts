import { describe, expect, it } from "vitest";
import { pickUsual, type UsualOrderInput } from "./profile";

function makeOrder(
  restaurant_id: string,
  placedIso: string,
  items: UsualOrderInput["items"],
  status: UsualOrderInput["status"] = "DELIVERED",
): UsualOrderInput {
  return {
    restaurant_id,
    status,
    placed_at: new Date(placedIso),
    items,
  };
}

describe("pickUsual", () => {
  it("returns null when there are no orders", () => {
    expect(pickUsual([])).toBeNull();
  });

  it("ignores cancelled orders", () => {
    const orders = [
      makeOrder("R001", "2026-12-20T12:00:00Z", [{ dish_id: "D1", name: "Dosa", qty: 2, price: 150 }], "CANCELLED"),
    ];
    expect(pickUsual(orders)).toBeNull();
  });

  it("picks the most-ordered restaurant and top 2 dishes by total quantity", () => {
    const orders = [
      makeOrder("R001", "2026-12-18T12:00:00Z", [
        { dish_id: "D1", name: "Idli", qty: 1, price: 80 },
        { dish_id: "D2", name: "Dosa", qty: 3, price: 160 },
        { dish_id: "D3", name: "Vada", qty: 2, price: 90 },
      ]),
      makeOrder("R001", "2026-12-20T12:00:00Z", [
        { dish_id: "D1", name: "Idli", qty: 4, price: 80 },
      ]),
      makeOrder("R002", "2026-12-25T12:00:00Z", [
        { dish_id: "D9", name: "Biryani", qty: 5, price: 300 },
      ]),
    ];

    expect(pickUsual(orders)).toEqual({
      restaurant_id: "R001",
      order_count: 2,
      top_dishes: [
        { dish_id: "D1", name: "Idli", price: 80 },
        { dish_id: "D2", name: "Dosa", price: 160 },
      ],
    });
  });

  it("breaks order-count ties using the most recent order", () => {
    const orders = [
      makeOrder("R001", "2026-12-10T12:00:00Z", [{ dish_id: "D1", name: "Idli", qty: 1, price: 80 }]),
      makeOrder("R002", "2026-12-22T12:00:00Z", [{ dish_id: "D2", name: "Biryani", qty: 1, price: 250 }]),
    ];

    expect(pickUsual(orders)?.restaurant_id).toBe("R002");
  });
});
