import Link from "next/link";
import { PageHeader, Table, Td, Th } from "@/components/admin/ui";
import { Pagination } from "@/components/ui/Pagination";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { requireStaffPage } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { ORDER_FILTERS as FILTERS, applyOrderFilters, cleanOrderSearch } from "@/lib/order-filters";
import { ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/order-status";
import { createClient } from "@/lib/supabase/server";
import type { OrderStatus, PaymentStatus } from "@/lib/types";

const PAGE = 25;

export default async function AdminOrders({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaffPage();
  const sp = await searchParams;
  const filterKey = sp.status && sp.status in FILTERS ? sp.status : "all";
  const filter = FILTERS[filterKey];
  const page = Math.max(1, Number(sp.page) || 1);
  const q = cleanOrderSearch(sp.q);

  const supabase = await createClient();
  const query = supabase
    .from("orders")
    .select("id, order_number, status, payment_method, payment_status, total_paise, created_at, contact_phone, contact_email, shipping_address", { count: "exact" })
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  const { data, count } = await applyOrderFilters(query, { filter, q, from: sp.from, to: sp.to });

  const href = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...o })) if (v) p.set(k, v);
    return `/admin/orders?${p.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title="Orders"
        actions={
          <a href={`/admin/orders/export?${new URLSearchParams(Object.entries({ status: sp.status, q, from: sp.from, to: sp.to }).filter((e): e is [string, string] => Boolean(e[1])))}`} className="btn-outline py-2">
            Export CSV
          </a>
        }
      />
      <div className="mb-4 flex flex-wrap gap-1">
        {Object.entries(FILTERS).map(([k, f]) => (
          <Link key={k} href={href({ status: k === "all" ? undefined : k, page: undefined })} className={`rounded-full px-3 py-1 text-sm ${k === filterKey ? "bg-walnut text-ivory" : "bg-white text-walnut hover:bg-almond-100"}`}>
            {f.label}
          </Link>
        ))}
      </div>
      <form method="get" className="card mb-4 flex flex-wrap items-end gap-3 p-3 text-sm">
        {filterKey !== "all" && <input type="hidden" name="status" value={filterKey} />}
        <div className="min-w-56 flex-1">
          <label htmlFor="q" className="label">Search</label>
          <input id="q" name="q" defaultValue={q} placeholder="Order no., phone, email, name" className="input" />
        </div>
        <div>
          <label htmlFor="from" className="label">From</label>
          <input id="from" type="date" name="from" defaultValue={sp.from} className="input" />
        </div>
        <div>
          <label htmlFor="to" className="label">To</label>
          <input id="to" type="date" name="to" defaultValue={sp.to} className="input" />
        </div>
        <button type="submit" className="btn-primary py-2">Filter</button>
      </form>
      <Table>
        <thead>
          <tr><Th>Order</Th><Th>Date</Th><Th>Customer</Th><Th>Status</Th><Th>Payment</Th><Th className="text-right">Total</Th></tr>
        </thead>
        <tbody>
          {(data ?? []).map((o) => (
            <tr key={o.id} className="hover:bg-almond-100/40">
              <Td><Link href={`/admin/orders/${o.id}`} className="font-semibold text-walnut hover:underline">{o.order_number}</Link></Td>
              <Td className="whitespace-nowrap">{new Date(o.created_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Kolkata" })}</Td>
              <Td>
                {(o.shipping_address as { full_name?: string })?.full_name}
                <span className="block text-xs text-muted">{o.contact_phone}</span>
              </Td>
              <Td><StatusBadge status={o.status} label={ORDER_STATUS_LABELS[o.status as OrderStatus]} /></Td>
              <Td>
                <StatusBadge status={o.payment_status} label={PAYMENT_STATUS_LABELS[o.payment_status as PaymentStatus]} />
                <span className="block text-xs text-muted">{o.payment_method === "cod" ? "COD" : "Online"}</span>
              </Td>
              <Td className="text-right font-semibold">{formatINR(Number(o.total_paise))}</Td>
            </tr>
          ))}
          {!data?.length && (
            <tr><Td className="py-8 text-center text-muted">No orders match.</Td></tr>
          )}
        </tbody>
      </Table>
      <Pagination page={page} total={count ?? 0} pageSize={PAGE} hrefFor={(p) => href({ page: String(p) })} />
    </div>
  );
}
