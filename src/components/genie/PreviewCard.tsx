"use client";

interface PreviewItem {
  dish_id: string;
  name: string;
  quantity: number;
  line_total: number;
}

interface PreviewData {
  confirmation_id: string;
  items: PreviewItem[];
  total: number;
  eta_minutes: number;
  address: string;
  over_budget: boolean;
  requires_high_value_ack: boolean;
}

interface PreviewCardProps {
  preview: PreviewData;
  disabled: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function PreviewCard({ preview, disabled, onConfirm, onCancel }: PreviewCardProps) {
  return (
    <div className="my-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3.5 text-sm text-zinc-900">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">Order preview</span>
        <span className="text-xs text-zinc-600">{preview.eta_minutes} min ETA</span>
      </div>
      <ul className="mb-2 space-y-1 border-b border-amber-200/80 pb-2 text-xs">
        {preview.items.map((item) => (
          <li key={item.dish_id} className="flex justify-between gap-2">
            <span>
              {item.name} × {item.quantity}
            </span>
            <span className="font-medium">₹{item.line_total}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between text-sm font-semibold">
        <span>Total</span>
        <span>₹{preview.total}</span>
      </div>
      <p className="mt-1 text-xs text-zinc-600">Deliver to: {preview.address}</p>

      {(preview.over_budget || preview.requires_high_value_ack) && (
        <div className="mt-2 space-y-1">
          {preview.over_budget && (
            <p className="rounded bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900">
              This order is over your default budget.
            </p>
          )}
          {preview.requires_high_value_ack && (
            <p className="rounded bg-red-100 px-2 py-1 text-xs font-medium text-red-800">
              Above ₹2,000: you&apos;ll be asked to confirm twice.
            </p>
          )}
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={onConfirm}
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Yes, place it
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onCancel}
          className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
