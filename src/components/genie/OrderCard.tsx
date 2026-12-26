"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { TrackOrderOutput } from "@/server/schemas";

const STEPS = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

const STEP_LABELS: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
};

export function OrderCard({ refreshKey }: { refreshKey: number }) {
  const [order, setOrder] = useState<TrackOrderOutput | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadLatest = useCallback(async () => {
    try {
      const res = await fetch("/api/orders", { cache: "no-store" });
      const json = await res.json();
      if (json.ok && Array.isArray(json.data?.orders)) {
        setOrder((json.data.orders[0] as TrackOrderOutput | undefined) ?? null);
      }
    } catch {
      // Keep last known status on transient poll failure.
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/orders", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (active && json.ok && Array.isArray(json.data?.orders)) {
          setOrder((json.data.orders[0] as TrackOrderOutput | undefined) ?? null);
        }
      })
      .catch(() => {
        // Keep last known status on transient fetch failure.
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const isActive =
    order !== null && order.status !== "DELIVERED" && order.status !== "CANCELLED";

  useEffect(() => {
    if (!isActive) return;
    const id = setInterval(() => {
      void loadLatest();
    }, 5000);
    return () => clearInterval(id);
  }, [isActive, loadLatest]);

  async function onCancel() {
    if (!order) return;
    setCancelling(true);
    try {
      await fetch(`/api/orders/${order.order_id}/cancel`, { method: "POST" });
      await loadLatest();
    } finally {
      setCancelling(false);
    }
  }

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-900">Latest order</h2>
        <Link href="/orders" className="text-xs font-medium text-zinc-600 hover:underline">
          View all
        </Link>
      </div>

      {!order ? (
        <p className="text-xs text-zinc-500">No orders placed yet.</p>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-semibold text-zinc-800">{order.order_id}</span>
            <span className="font-semibold text-zinc-900">₹{order.total}</span>
          </div>

          {order.status === "CANCELLED" ? (
            <div className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700">
              Cancelled
            </div>
          ) : (
            <>
              <ol className="space-y-1.5">
                {STEPS.map((step, idx) => {
                  const currentIdx = STEPS.indexOf(order.status as (typeof STEPS)[number]);
                  const done = currentIdx >= idx;
                  return (
                    <li key={step} className="flex items-center gap-2 text-xs">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          done ? "bg-emerald-600" : "bg-zinc-200"
                        }`}
                      />
                      <span className={done ? "font-medium text-zinc-900" : "text-zinc-400"}>
                        {STEP_LABELS[step]}
                      </span>
                    </li>
                  );
                })}
              </ol>
              {order.status !== "DELIVERED" && (
                <p className="text-xs text-zinc-600">
                  About {order.eta_remaining_minutes} min remaining
                </p>
              )}
            </>
          )}

          {(order.status === "PLACED" || order.status === "ACCEPTED") && (
            <button
              type="button"
              onClick={onCancel}
              disabled={cancelling}
              className="w-full rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              {cancelling ? "Cancelling..." : "Cancel order"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
