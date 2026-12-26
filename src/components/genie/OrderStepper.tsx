"use client";

export const ORDER_STEPS = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export const ORDER_STEP_LABELS: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
};

export function formatStatusSummary(status: string, etaRemainingMinutes: number): string {
  switch (status) {
    case "PLACED":
      return `Placed, ~${etaRemainingMinutes} min`;
    case "ACCEPTED":
      return `Accepted, ~${etaRemainingMinutes} min`;
    case "PREPARING":
      return `Preparing, ~${etaRemainingMinutes} min`;
    case "OUT_FOR_DELIVERY":
      return `Out for delivery 🛵, ~${etaRemainingMinutes} min`;
    case "DELIVERED":
      return "Delivered";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status;
  }
}

export function OrderStepper({
  status,
  compact = false,
}: {
  status: string;
  compact?: boolean;
}) {
  if (status === "CANCELLED") {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700">
        Cancelled
      </div>
    );
  }

  const currentIdx = ORDER_STEPS.indexOf(status as (typeof ORDER_STEPS)[number]);

  if (compact) {
    return (
      <div className="flex items-center gap-1" aria-label={`Order status: ${ORDER_STEP_LABELS[status] ?? status}`}>
        {ORDER_STEPS.map((step, idx) => (
          <div key={step} className="flex flex-1 items-center gap-1">
            <span
              title={ORDER_STEP_LABELS[step]}
              className={`h-2 w-2 shrink-0 rounded-full ${
                currentIdx >= idx ? "bg-emerald-600" : "bg-zinc-200"
              }`}
            />
            {idx < ORDER_STEPS.length - 1 && (
              <span
                className={`h-0.5 flex-1 ${
                  currentIdx > idx ? "bg-emerald-600" : "bg-zinc-200"
                }`}
              />
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <ol className="space-y-1.5">
      {ORDER_STEPS.map((step, idx) => {
        const done = currentIdx >= idx;
        return (
          <li key={step} className="flex items-center gap-2 text-xs">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                done ? "bg-emerald-600" : "bg-zinc-200"
              }`}
            />
            <span className={done ? "font-medium text-zinc-900" : "text-zinc-400"}>
              {ORDER_STEP_LABELS[step]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
