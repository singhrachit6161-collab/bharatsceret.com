import { NextResponse, type NextRequest } from "next/server";
import { assertRole, AuthorizationError, STAFF_ROLES } from "@/lib/auth";
import { ORDER_FILTERS, applyOrderFilters, cleanOrderSearch } from "@/lib/order-filters";
import { createClient } from "@/lib/supabase/server";

/** Staff-only CSV of orders matching the orders page filters (up to 5,000 rows). */
const MAX_ROWS = 5000;

function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  // Stop spreadsheet formula injection from customer-entered text.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const rupees = (paise: number | null) => (paise === null ? "" : (Number(paise) / 100).toFixed(2));

type Row = {
  order_number: string;
  created_at: string;
  status: string;
  payment_method: string;
  payment_status: string;
  contact_email: string | null;
  contact_phone: string;
  shipping_address: { full_name?: string; city?: string; state?: string; pincode?: string } | null;
  subtotal_paise: number;
  discount_paise: number;
  shipping_paise: number;
  cod_fee_paise: number;
  total_paise: number;
  refunded_paise: number;
  coupon_code: string | null;
  order_items: { quantity: number }[];
};

export async function GET(request: NextRequest) {
  try {
    await assertRole(STAFF_ROLES);
  } catch (e) {
    return NextResponse.json({ error: e instanceof AuthorizationError ? e.message : "Forbidden" }, { status: 403 });
  }
  const sp = request.nextUrl.searchParams;
  const status = sp.get("status") ?? "all";
  const filter = ORDER_FILTERS[status] ?? ORDER_FILTERS.all;
  const supabase = await createClient();
  const query = supabase
    .from("orders")
    .select("order_number, created_at, status, payment_method, payment_status, contact_email, contact_phone, shipping_address, subtotal_paise, discount_paise, shipping_paise, cod_fee_paise, total_paise, refunded_paise, coupon_code, order_items (quantity)")
    .order("created_at", { ascending: false })
    .limit(MAX_ROWS);
  const { data, error } = await applyOrderFilters(query, { filter, q: cleanOrderSearch(sp.get("q") ?? undefined), from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined });
  if (error) return NextResponse.json({ error: "Could not export orders." }, { status: 500 });

  const header = ["Order number", "Date (IST)", "Status", "Payment method", "Payment status", "Customer", "Email", "Phone", "City", "State", "PIN code", "Items", "Subtotal (INR)", "Discount (INR)", "Shipping (INR)", "COD fee (INR)", "Total (INR)", "Refunded (INR)", "Coupon"];
  const lines = ((data ?? []) as Row[]).map((o) =>
    [
      o.order_number,
      new Date(o.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }),
      o.status,
      o.payment_method === "cod" ? "COD" : "Online",
      o.payment_status,
      o.shipping_address?.full_name ?? "",
      o.contact_email ?? "",
      o.contact_phone,
      o.shipping_address?.city ?? "",
      o.shipping_address?.state ?? "",
      o.shipping_address?.pincode ?? "",
      o.order_items.reduce((n, i) => n + i.quantity, 0),
      rupees(o.subtotal_paise),
      rupees(o.discount_paise),
      rupees(o.shipping_paise),
      rupees(o.cod_fee_paise),
      rupees(o.total_paise),
      rupees(o.refunded_paise),
      o.coupon_code ?? "",
    ]
      .map(cell)
      .join(","),
  );
  const csv = "﻿" + [header.join(","), ...lines].join("\r\n");
  const stamp = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bharat-secrets-orders-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
