import { Stat, Table, Td, Th } from "@/components/admin/ui";
import { formatINR } from "@/lib/money";

export interface Analytics {
  visitors: number;
  page_views: number;
  product_viewers: number;
  cart_adders: number;
  checkout_starters: number;
  purchasers: number;
  orders: number;
  buyers: number;
  order_value_paise: number;
  net_sales_paise: number;
  new_customers: number;
  returning_buyers: number;
  daily: { day: string; visitors: number; orders: number; order_value_paise: number }[];
  sources: { source: string; visitors: number }[];
  devices: { device: string; visitors: number }[];
  landing_pages: { path: string; visitors: number }[];
}

const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(n / d < 0.1 ? 1 : 0)}%` : "—");

/** Visitors, shopping funnel, revenue trend and traffic, for the dashboard date range. */
export function AnalyticsPanel({ a }: { a: Analytics }) {
  const aov = a.orders > 0 ? Math.round(Number(a.order_value_paise) / a.orders) : 0;
  const funnel = [
    { label: "Visited the store", value: a.visitors },
    { label: "Viewed a product", value: a.product_viewers },
    { label: "Added to bag", value: a.cart_adders },
    { label: "Started checkout", value: a.checkout_starters },
    { label: "Placed an order", value: a.purchasers },
  ];
  const top = Math.max(1, ...funnel.map((f) => f.value));

  return (
    <section className="space-y-6" aria-labelledby="analytics-title">
      <h2 id="analytics-title" className="text-lg font-semibold text-walnut">Visitors &amp; sales</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Visitors" value={a.visitors.toLocaleString("en-IN")} hint={`${Number(a.page_views).toLocaleString("en-IN")} page views`} />
        <Stat label="Conversion rate" value={pct(a.purchasers, a.visitors)} hint={`${a.purchasers} of ${a.visitors} visitors ordered · ${a.orders} orders in total`} />
        <Stat label="Order value" value={formatINR(Number(a.order_value_paise))} hint={`Avg order ${formatINR(aov)} · excludes cancelled`} />
        <Stat label="Customers" value={a.buyers} hint={`${a.returning_buyers} returning · ${a.new_customers} new sign-ups`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[2fr_3fr]">
        <div className="card p-4">
          <h3 className="mb-3 font-semibold text-walnut">Shopping funnel</h3>
          <ol className="space-y-3">
            {funnel.map((f, i) => (
              <li key={f.label}>
                <div className="flex justify-between text-sm">
                  <span>{f.label}</span>
                  <span className="font-semibold">
                    {f.value.toLocaleString("en-IN")}
                    {i > 0 && <span className="ml-2 text-xs font-normal text-muted">{pct(f.value, funnel[i - 1].value)} of previous</span>}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-almond-100">
                  <div className="h-full rounded-full bg-gradient-to-r from-emerald to-saffron" style={{ width: `${(f.value / top) * 100}%` }} />
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted">Each visitor counts once per day. Bots and Do Not Track browsers are not counted.</p>
        </div>
        <DailyChart daily={a.daily} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <SmallTable title="Where visitors come from" rows={a.sources.map((s) => [s.source, s.visitors])} total={a.visitors} />
        <SmallTable title="Devices" rows={a.devices.map((d) => [d.device[0].toUpperCase() + d.device.slice(1), d.visitors])} total={a.visitors} />
        <SmallTable title="Landing pages" rows={a.landing_pages.map((l) => [l.path, l.visitors])} total={a.visitors} />
      </div>
    </section>
  );
}

function SmallTable({ title, rows, total }: { title: string; rows: [string, number][]; total: number }) {
  return (
    <div>
      <h3 className="mb-2 font-semibold text-walnut">{title}</h3>
      {rows.length ? (
        <Table>
          <thead><tr><Th>{title === "Landing pages" ? "Page" : title === "Devices" ? "Device" : "Source"}</Th><Th className="text-right">Visitors</Th></tr></thead>
          <tbody>
            {rows.map(([label, n]) => (
              <tr key={label}>
                <Td className="max-w-48 truncate">{label}</Td>
                <Td className="text-right">{n} <span className="text-xs text-muted">{pct(n, total)}</span></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <p className="card p-3 text-sm text-muted">No visits recorded in this range yet.</p>
      )}
    </div>
  );
}

/** Order value per day as bars, visitors as a line. Plain SVG, no client JavaScript. */
function DailyChart({ daily }: { daily: Analytics["daily"] }) {
  const W = 640;
  const H = 200;
  const pad = { l: 8, r: 8, t: 12, b: 24 };
  const n = Math.max(1, daily.length);
  const bw = (W - pad.l - pad.r) / n;
  const maxV = Math.max(1, ...daily.map((d) => Number(d.order_value_paise)));
  const maxVis = Math.max(1, ...daily.map((d) => d.visitors));
  const y = (v: number, max: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const line = daily.map((d, i) => `${i ? "L" : "M"}${(pad.l + bw * i + bw / 2).toFixed(1)},${y(d.visitors, maxVis).toFixed(1)}`).join(" ");
  const label = (s: string) => new Date(`${s}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const every = Math.ceil(n / 8);

  return (
    <div className="card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-walnut">Day by day</h3>
        <p className="flex gap-4 text-xs text-muted">
          <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-saffron" aria-hidden="true" /> Order value</span>
          <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4 bg-emerald" aria-hidden="true" /> Visitors</span>
        </p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Daily order value and visitors">
        {daily.map((d, i) => {
          const h = (H - pad.t - pad.b) * (Number(d.order_value_paise) / maxV);
          return (
            <g key={d.day}>
              <rect x={pad.l + bw * i + bw * 0.15} y={H - pad.b - h} width={bw * 0.7} height={Math.max(h, d.order_value_paise ? 1 : 0)} rx={2} className="fill-saffron/80">
                <title>{`${label(d.day)}: ${formatINR(Number(d.order_value_paise))} · ${d.orders} orders · ${d.visitors} visitors`}</title>
              </rect>
              {i % every === 0 && (
                <text x={pad.l + bw * i + bw / 2} y={H - 6} textAnchor="middle" className="fill-muted text-[10px]">{label(d.day)}</text>
              )}
            </g>
          );
        })}
        {daily.length > 1 && <path d={line} fill="none" className="stroke-emerald" strokeWidth={2} />}
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} className="stroke-line" />
      </svg>
      <p className="mt-1 text-xs text-muted">Peak day: {formatINR(maxV === 1 ? 0 : maxV)} in orders · {maxVis === 1 && !daily.some((d) => d.visitors) ? 0 : maxVis} visitors. Hover a bar for details.</p>
    </div>
  );
}
