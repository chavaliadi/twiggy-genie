import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { getServerCtx } from "@/server/auth/request";
import { listOrders } from "@/server/services/orders";

export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const ctx = await getServerCtx();
  if (!ctx) redirect("/login");

  const orders = await listOrders(ctx);

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-6 py-10">
      <header className="mb-8 flex items-center justify-between border-b border-zinc-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
          <p className="text-sm text-zinc-600">Your order history and live status.</p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/" className="text-sm font-medium text-zinc-700 hover:underline">
            Genie
          </Link>
          <Link href="/profile" className="text-sm font-medium text-zinc-700 hover:underline">
            Profile
          </Link>
          <LogoutButton />
        </div>
      </header>

      {orders.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 p-6 text-sm text-zinc-600">
          No orders yet.{" "}
          <Link href="/" className="font-medium text-zinc-900 underline">
            Order with Genie
          </Link>
          .
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <article
              key={order.order_id}
              className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold text-zinc-900">
                  {order.order_id}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    order.status === "CANCELLED"
                      ? "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200"
                      : order.status === "DELIVERED"
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200"
                        : "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200"
                  }`}
                >
                  {order.status}
                </span>
              </div>
              <ul className="mt-2 space-y-0.5 text-xs text-zinc-700">
                {order.items.map((item) => (
                  <li key={item.dish_id} className="flex justify-between">
                    <span>
                      {item.name} × {item.qty}
                    </span>
                    <span>₹{item.price * item.qty}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex items-center justify-between border-t border-zinc-100 pt-2 text-xs text-zinc-600">
                <span>{order.address}</span>
                <span className="font-semibold text-zinc-900">₹{order.total}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
