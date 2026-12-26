"use client";

import { useEffect, useState } from "react";
import { formatStatusSummary, OrderStepper } from "./OrderStepper";

interface LiveOrderTrackerProps {
  orderId: string;
  initialStatus: string;
  initialEta: number;
  onStatusChange?: () => void;
}

function isTerminal(status: string): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}

export function LiveOrderTracker({
  orderId,
  initialStatus,
  initialEta,
  onStatusChange,
}: LiveOrderTrackerProps) {
  const [status, setStatus] = useState(initialStatus);
  const [etaRemaining, setEtaRemaining] = useState(initialEta);

  useEffect(() => {
    if (isTerminal(initialStatus)) return;

    let active = true;
    let source: EventSource | null = null;

    const connect = () => {
      if (!active) return;
      source?.close();
      source = new EventSource(`/api/orders/${encodeURIComponent(orderId)}/stream`);

      source.addEventListener("status", (event) => {
        if (!active) return;
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as {
            status?: string;
            eta_remaining_minutes?: number;
          };
          if (typeof data.status === "string") {
            setStatus(data.status);
            if (typeof data.eta_remaining_minutes === "number") {
              setEtaRemaining(data.eta_remaining_minutes);
            }
            onStatusChange?.();
            if (isTerminal(data.status)) {
              source?.close();
              source = null;
            }
          }
        } catch {
          // Ignore malformed SSE payload.
        }
      });

      source.addEventListener("reconnect", () => {
        source?.close();
        source = null;
        if (active) connect();
      });
    };

    connect();

    return () => {
      active = false;
      source?.close();
    };
  }, [orderId, initialStatus, onStatusChange]);

  return (
    <div className="mt-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-medium">{formatStatusSummary(status, etaRemaining)}</span>
        <span className="font-mono text-[10px] text-zinc-500">live</span>
      </div>
      <OrderStepper status={status} compact />
    </div>
  );
}
