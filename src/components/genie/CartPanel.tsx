"use client";

import { useEffect, useState } from "react";
import type { CartView } from "@/server/schemas";
import { isSafetyBadge } from "./helpers";

export function CartPanel({ refreshKey }: { refreshKey: number }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/cart", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.ok) {
          setCart(json.data as CartView);
          setError(null);
        } else {
          setError(json?.error?.message ?? "Could not load cart.");
        }
      })
      .catch(() => {
        if (active) setError("Could not load cart.");
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-900">Live cart</h2>
        {cart?.eta_minutes != null && (
          <span className="text-xs text-zinc-500">{cart.eta_minutes} min ETA</span>
        )}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {!cart || cart.items.length === 0 ? (
        <p className="text-xs text-zinc-500">
          Your cart is empty. Ask Genie to find something safe to eat.
        </p>
      ) : (
        <div className="space-y-3">
          {cart.restaurant && (
            <div className="text-xs font-medium text-zinc-700">
              {cart.restaurant.name}{" "}
              <span className="font-normal text-zinc-500">· {cart.restaurant.cuisine}</span>
            </div>
          )}

          <ul className="divide-y divide-zinc-100">
            {cart.items.map((item) => (
              <li key={item.dish_id} className="py-2 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-900">
                    {item.name} × {item.quantity}
                  </span>
                  <span className="shrink-0 font-medium text-zinc-800">
                    ₹{item.line_total}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {item.badges.map((badge) => (
                    <span
                      key={badge}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        isSafetyBadge(badge)
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200"
                          : "bg-zinc-100 text-zinc-600"
                      }`}
                    >
                      {badge}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>

          <div className="border-t border-zinc-200 pt-2.5">
            <div className="flex items-center justify-between text-sm font-semibold text-zinc-900">
              <span>Subtotal</span>
              <span>₹{cart.subtotal}</span>
            </div>
            {cart.over_budget && (
              <p className="mt-1.5 rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">
                Over your default budget
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
