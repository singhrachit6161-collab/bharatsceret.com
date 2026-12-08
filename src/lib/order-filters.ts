import type { OrderStatus, PaymentStatus } from "@/lib/types";

/** Order list filters shared by the admin orders page and the CSV export. */
export const ORDER_FILTERS: Record<string, { label: string; statuses?: OrderStatus[]; payment?: PaymentStatus[] }> = {
  all: { label: "All" },
  pending_payment: { label: "Awaiting payment", statuses: ["pending_payment"] },
  to_fulfil: { label: "To fulfil", statuses: ["confirmed", "processing", "packed"] },
  in_transit: { label: "In transit", statuses: ["shipped", "out_for_delivery"] },
  delivered: { label: "Delivered", statuses: ["delivered"] },
  on_hold: { label: "On hold", statuses: ["on_hold"] },
  refund_due: { label: "Cancelled · refund due", statuses: ["cancelled"], payment: ["paid", "partially_refunded"] },
  cancelled: { label: "Cancelled / failed", statuses: ["cancelled", "payment_failed"] },
  refunded: { label: "Refunded", statuses: ["refunded", "partially_refunded"] },
};

export function cleanOrderSearch(q: string | undefined): string {
  return (q ?? "").replace(/[^A-Za-z0-9@.+\- ]/g, "").trim().slice(0, 60);
}

interface Filterable<T> {
  in(column: string, values: readonly string[]): T;
  or(filters: string): T;
  gte(column: string, value: string): T;
  lte(column: string, value: string): T;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function applyOrderFilters<T extends Filterable<T>>(
  query: T,
  opts: { filter: (typeof ORDER_FILTERS)[string]; q: string; from?: string; to?: string },
): T {
  let out = query;
  if (opts.filter.statuses) out = out.in("status", opts.filter.statuses);
  if (opts.filter.payment) out = out.in("payment_status", opts.filter.payment);
  const q = opts.q;
  if (q) out = out.or(`order_number.ilike.%${q}%,contact_phone.ilike.%${q}%,contact_email.ilike.%${q}%,shipping_address->>full_name.ilike.%${q}%`);
  if (opts.from && DAY.test(opts.from)) out = out.gte("created_at", `${opts.from}T00:00:00+05:30`);
  if (opts.to && DAY.test(opts.to)) out = out.lte("created_at", `${opts.to}T23:59:59+05:30`);
  return out;
}
