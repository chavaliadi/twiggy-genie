"use client";

import { useCallback, useState } from "react";
import { CartPanel } from "./CartPanel";
import { Chat } from "./Chat";
import { OrderCard } from "./OrderCard";

export function GenieWorkspace() {
  const [cartRefreshKey, setCartRefreshKey] = useState(0);
  const [orderRefreshKey, setOrderRefreshKey] = useState(0);

  const handleCartChange = useCallback(() => {
    setCartRefreshKey((k) => k + 1);
  }, []);

  const handleOrderChange = useCallback(() => {
    setOrderRefreshKey((k) => k + 1);
  }, []);

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <div className="md:col-span-2">
        <Chat onCartChange={handleCartChange} onOrderChange={handleOrderChange} />
      </div>
      <div className="space-y-4">
        <CartPanel refreshKey={cartRefreshKey} />
        <OrderCard refreshKey={orderRefreshKey} />
      </div>
    </div>
  );
}
