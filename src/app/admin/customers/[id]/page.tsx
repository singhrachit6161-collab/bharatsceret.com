import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminCrumbs, PageHeader, Stat, Table, Td, Th } from "@/components/admin/ui";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { requireStaffPage } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { ORDER_STATUS_LABELS } from "@/lib/order-status";
import { RETURN_REASONS, RETURN_STATUS_LABELS, type ReturnReason } from "@/lib/returns";
import { createClient } from "@/lib/supabase/server";
import type { OrderStatus } from "@/lib/types";

interface CustomerDetail {
  id: string;
  email: string;
  email_confirmed: boolean;
  joined_at: string;
  last_sign_in_at: string | null;
  full_name: string | null;
  phone: string | null;
  roles: string[];
  stats: { orders: number; cancelled: number; lifetime_paid_paise: number; order_value_paise: number; first_order_at: string | null; last_order_at: string | null };
  orders: { id: string; order_number: string; status: OrderStatus; payment_method: string; payment_status: string; total_paise: number; created_at: string; items: number }[];
  addresses: { id: string; full_name: string; phone: string; line1: string; line2: string | null; landmark: string | null; city: string; state: string; pincode: string; is_default: boolean }[];
  wishlist: { name: string; slug: string; added_at: string }[];
  reviews: { product: string; rating: number; title: string | null; status: string; created_at: string }[];
  returns: { order_id: string; order_number: string; reason: ReturnReason; status: string; created_at: string }[];
  support: { id: string; subject: string; status: string; created_at: string }[];
  stock_alerts: number;
}

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "Never");

export default async function AdminCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaffPage();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_customer_detail", { p_user_id: id });
  if (error || !data) notFound();
  const c = data as CustomerDetail;
  const s = c.stats;
  const avg = s.orders > 0 ? Math.round(Number(s.order_value_paise) / Math.max(1, s.orders - s.cancelled)) : 0;
  // Profile phone, or the phone on their most recent address (most customers only give it at checkout).
  const phone = c.phone || c.addresses[0]?.phone || null;
  const digits = (phone ?? "").replace(/\D/g, "").slice(-10);

  return (
    <div className="space-y-8">
      <div>
        <AdminCrumbs items={[{ name: "Customers", href: "/admin/customers" }, { name: c.full_name || c.email }]} />
        <PageHeader
          title={c.full_name || "Customer"}
          description={`${c.email}${phone ? ` · ${phone}` : ""}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <a href={`mailto:${c.email}`} className="btn-outline py-2">Email</a>
              {digits.length === 10 && <a href={`tel:+91${digits}`} className="btn-outline py-2">Call</a>}
              {digits.length === 10 && <a href={`https://wa.me/91${digits}`} target="_blank" rel="noopener noreferrer" className="btn-outline py-2">WhatsApp</a>}
            </div>
          }
        />
        <p className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className={`rounded-full px-2.5 py-0.5 font-semibold ${c.email_confirmed ? "bg-success/10 text-success" : "bg-saffron/15 text-saffron-600"}`}>
            {c.email_confirmed ? "Email confirmed" : "Email not confirmed"}
          </span>
          {c.roles.map((r) => (
            <span key={r} className="rounded-full bg-walnut px-2.5 py-0.5 font-semibold text-ivory capitalize">Staff: {r}</span>
          ))}
          <span className="rounded-full bg-almond-100 px-2.5 py-0.5 text-walnut">Joined {date(c.joined_at)}</span>
          <span className="rounded-full bg-almond-100 px-2.5 py-0.5 text-walnut">Last sign-in {dateTime(c.last_sign_in_at)}</span>
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Orders" value={s.orders} hint={s.cancelled ? `${s.cancelled} cancelled` : "None cancelled"} />
        <Stat label="Lifetime paid" value={formatINR(Number(s.lifetime_paid_paise))} hint="Online paid + COD collected, net of refunds" />
        <Stat label="Average order" value={formatINR(avg)} hint={`Total order value ${formatINR(Number(s.order_value_paise))}`} />
        <Stat label="Customer since" value={date(s.first_order_at)} hint={`Last order ${date(s.last_order_at)}`} />
      </div>

      <section>
        <h2 className="mb-2 font-semibold text-walnut">Orders</h2>
        <Table>
          <thead><tr><Th>Order</Th><Th>Date</Th><Th>Items</Th><Th>Status</Th><Th>Payment</Th><Th className="text-right">Total</Th></tr></thead>
          <tbody>
            {c.orders.map((o) => (
              <tr key={o.id}>
                <Td><Link href={`/admin/orders/${o.id}`} className="font-semibold text-walnut hover:underline">{o.order_number}</Link></Td>
                <Td>{dateTime(o.created_at)}</Td>
                <Td>{o.items}</Td>
                <Td><StatusBadge status={o.status} label={ORDER_STATUS_LABELS[o.status]} /></Td>
                <Td><StatusBadge status={o.payment_status} /> <span className="text-xs text-muted">{o.payment_method === "cod" ? "COD" : "Online"}</span></Td>
                <Td className="text-right">{formatINR(Number(o.total_paise))}</Td>
              </tr>
            ))}
            {!c.orders.length && <tr><Td className="text-muted">No orders yet.</Td></tr>}
          </tbody>
        </Table>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h2 className="mb-2 font-semibold text-walnut">Addresses</h2>
          <div className="space-y-2">
            {c.addresses.map((a) => (
              <address key={a.id} className="card p-3 text-sm not-italic">
                <span className="font-semibold">{a.full_name}</span>{a.is_default && <span className="ml-2 text-xs text-saffron-600">Default</span>}
                <span className="block">{[a.line1, a.line2, a.landmark].filter(Boolean).join(", ")}</span>
                <span className="block">{a.city}, {a.state} {a.pincode}</span>
                <span className="block text-muted">{a.phone}</span>
              </address>
            ))}
            {!c.addresses.length && <p className="card p-3 text-sm text-muted">No saved addresses.</p>}
          </div>
        </section>
        <section>
          <h2 className="mb-2 font-semibold text-walnut">Wishlist {c.stock_alerts > 0 && <span className="text-xs font-normal text-muted">· waiting on {c.stock_alerts} back-in-stock alert{c.stock_alerts === 1 ? "" : "s"}</span>}</h2>
          <ul className="card divide-y divide-line text-sm">
            {c.wishlist.map((w) => (
              <li key={w.slug} className="flex justify-between p-3">
                <Link href={`/product/${w.slug}`} className="hover:underline">{w.name}</Link>
                <span className="text-xs text-muted">{date(w.added_at)}</span>
              </li>
            ))}
            {!c.wishlist.length && <li className="p-3 text-muted">Nothing saved.</li>}
          </ul>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section>
          <h2 className="mb-2 font-semibold text-walnut">Returns</h2>
          <ul className="card divide-y divide-line text-sm">
            {c.returns.map((r, i) => (
              <li key={i} className="p-3">
                <Link href={`/admin/orders/${r.order_id}`} className="font-semibold hover:underline">{r.order_number}</Link>
                <span className="block">{RETURN_REASONS[r.reason] ?? r.reason}</span>
                <span className="text-xs text-muted">{RETURN_STATUS_LABELS[r.status] ?? r.status} · {date(r.created_at)}</span>
              </li>
            ))}
            {!c.returns.length && <li className="p-3 text-muted">No returns.</li>}
          </ul>
        </section>
        <section>
          <h2 className="mb-2 font-semibold text-walnut">Reviews</h2>
          <ul className="card divide-y divide-line text-sm">
            {c.reviews.map((r, i) => (
              <li key={i} className="p-3">
                <span className="font-semibold">{r.product}</span> <span className="text-saffron-600">{"★".repeat(r.rating)}</span>
                {r.title && <span className="block">{r.title}</span>}
                <span className="text-xs text-muted capitalize">{r.status} · {date(r.created_at)}</span>
              </li>
            ))}
            {!c.reviews.length && <li className="p-3 text-muted">No reviews.</li>}
          </ul>
        </section>
        <section>
          <h2 className="mb-2 font-semibold text-walnut">Support requests</h2>
          <ul className="card divide-y divide-line text-sm">
            {c.support.map((r) => (
              <li key={r.id} className="p-3">
                <Link href="/admin/support" className="font-semibold hover:underline">{r.subject}</Link>
                <span className="block text-xs text-muted capitalize">{r.status.replace("_", " ")} · {date(r.created_at)}</span>
              </li>
            ))}
            {!c.support.length && <li className="p-3 text-muted">No support requests.</li>}
          </ul>
        </section>
      </div>
      <p className="text-xs text-muted">Passwords and payment card details are never visible to staff.</p>
    </div>
  );
}
