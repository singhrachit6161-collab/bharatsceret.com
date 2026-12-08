import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { as, asService, closePool, createUser, createVariant, describeDb, getPool, grantRole, placeOrder } from "./helpers";

afterAll(closePool);

const hash = () => randomBytes(16).toString("hex");
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const event = (h: string, e: string, path: string | null = "/", ref: string | null = null, device = "mobile") =>
  asService((c) => c.query("select public.record_site_event($1, $2, $3, $4, $5)", [h, e, path, ref, device]));

describeDb("site analytics", () => {
  it("counts each visitor once per day and step, and only the server can record or read", async () => {
    const a = hash();
    const before = await getPool().query("select coalesce((select page_views from public.site_daily_pageviews where day = $1), 0)::int as pv", [today()]);
    await event(a, "pageview", "/category/spices", "google.com");
    await event(a, "pageview", "/product/x");
    await event(a, "product_view", null);
    await event(a, "product_view", null);
    const { rows } = await getPool().query("select event, landing_path, referrer_host from public.site_visit_events where visitor_hash = $1 order by event", [a]);
    expect(rows).toEqual([
      { event: "product_view", landing_path: null, referrer_host: null },
      { event: "visit", landing_path: "/category/spices", referrer_host: "google.com" },
    ]);
    const after = await getPool().query("select page_views::int as pv from public.site_daily_pageviews where day = $1", [today()]);
    expect(after.rows[0].pv - before.rows[0].pv).toBe(2);

    await expect(event("not-a-hash", "pageview")).rejects.toThrow(/INVALID_EVENT/);
    await expect(event(hash(), "refund")).rejects.toThrow(/INVALID_EVENT/);
    const user = await createUser();
    await expect(as("authenticated", user, (c) => c.query("select public.record_site_event($1, 'pageview', '/', null, null)", [hash()]))).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", user, (c) => c.query("select count(*) from public.site_visit_events"))).rejects.toThrow(/permission denied/);
  });

  it("reports the funnel, orders and traffic to staff only", async () => {
    const staff = await createUser();
    await grantRole(staff, "operations");
    const day = today();
    const base = (await as("authenticated", staff, (c) => c.query("select public.admin_analytics($1::date, $1::date) as r", [day]))).rows[0].r;

    const v1 = hash();
    const v2 = hash();
    await event(v1, "pageview", "/", "instagram.com", "mobile");
    await event(v2, "pageview", "/shop", null, "desktop");
    await event(v1, "product_view", null);
    await event(v1, "add_to_cart", null);
    await event(v1, "checkout", null);
    await event(v1, "purchase", null);
    const buyer = await createUser();
    await placeOrder({ userId: buyer, variantId: await createVariant(5, 25000), quantity: 2, unitPrice: 25000, method: "cod" });

    const r = (await as("authenticated", staff, (c) => c.query("select public.admin_analytics($1::date, $1::date) as r", [day]))).rows[0].r;
    expect(r.visitors - base.visitors).toBe(2);
    expect(r.product_viewers - base.product_viewers).toBe(1);
    expect(r.cart_adders - base.cart_adders).toBe(1);
    expect(r.checkout_starters - base.checkout_starters).toBe(1);
    expect(r.purchasers - base.purchasers).toBe(1);
    expect(r.orders - base.orders).toBe(1);
    expect(Number(r.order_value_paise) - Number(base.order_value_paise)).toBe(50000);
    expect(r.daily).toHaveLength(1);
    expect(r.sources.map((s: { source: string }) => s.source)).toContain("instagram.com");

    const customer = await createUser();
    await expect(as("authenticated", customer, (c) => c.query("select public.admin_analytics(current_date, current_date)"))).rejects.toThrow(/FORBIDDEN/);
    await expect(as("authenticated", staff, (c) => c.query("select public.admin_analytics('2020-01-01', '2026-01-01')"))).rejects.toThrow(/INVALID_RANGE/);
  });
});

describeDb("customer profile", () => {
  it("shows staff a customer's orders and addresses; customers cannot use it", async () => {
    const customer = await createUser(`cust-${randomUUID().slice(0, 8)}@example.test`);
    await getPool().query(
      "insert into public.addresses (user_id, full_name, phone, line1, city, state, pincode) values ($1, 'Asha Rao', '9876543210', '12 Hill Road', 'Pune', 'Maharashtra', '411001')",
      [customer],
    );
    await placeOrder({ userId: customer, variantId: await createVariant(5, 30000), unitPrice: 30000, method: "cod" });
    const staff = await createUser();
    await grantRole(staff, "operations");
    const { rows } = await as("authenticated", staff, (c) => c.query("select public.admin_customer_detail($1) as d", [customer]));
    const d = rows[0].d;
    expect(d.email).toMatch(/^cust-/);
    expect(d.stats.orders).toBe(1);
    expect(d.orders).toHaveLength(1);
    expect(d.addresses[0]).toMatchObject({ full_name: "Asha Rao", city: "Pune" });
    expect(d.addresses[0].user_id).toBeUndefined();

    await expect(as("authenticated", customer, (c) => c.query("select public.admin_customer_detail($1)", [customer]))).rejects.toThrow(/FORBIDDEN/);
    await expect(as("authenticated", staff, (c) => c.query("select public.admin_customer_detail($1)", [randomUUID()]))).rejects.toThrow(/CUSTOMER_NOT_FOUND/);
  });
});

describeDb("staff management", () => {
  it("lets only owners grant and revoke roles", async () => {
    const owner = await createUser();
    await grantRole(owner, "owner");
    const admin = await createUser();
    await grantRole(admin, "admin");
    const email = `new-staff-${randomUUID().slice(0, 8)}@example.test`;
    const person = await createUser(email);

    await expect(as("authenticated", admin, (c) => c.query("select public.admin_set_staff_role($1, 'operations', true)", [email]))).rejects.toThrow(/FORBIDDEN/);
    await as("authenticated", owner, (c) => c.query("select public.admin_set_staff_role($1, 'operations', true)", [email.toUpperCase()]));
    let roles = await getPool().query("select role from public.user_roles where user_id = $1", [person]);
    expect(roles.rows.map((r) => r.role)).toEqual(["operations"]);

    const list = await as("authenticated", admin, (c) => c.query("select email, roles from public.admin_staff_list()"));
    expect(list.rows.find((r) => r.email === email)?.roles).toEqual(["operations"]);
    await expect(as("authenticated", person, (c) => c.query("select * from public.admin_staff_list()"))).rejects.toThrow(/FORBIDDEN/);

    await as("authenticated", owner, (c) => c.query("select public.admin_set_staff_role($1, 'operations', false)", [email]));
    roles = await getPool().query("select role from public.user_roles where user_id = $1", [person]);
    expect(roles.rows).toHaveLength(0);
    await expect(as("authenticated", owner, (c) => c.query("select public.admin_set_staff_role('nobody@example.test', 'admin', true)"))).rejects.toThrow(/USER_NOT_FOUND/);
    const audit = await getPool().query("select count(*)::int as n from public.audit_logs where entity_id = $1 and action in ('role.grant', 'role.revoke')", [person]);
    expect(audit.rows[0].n).toBe(2);
  });

  it("never removes the last owner", async () => {
    const owner = await createUser(`solo-owner-${randomUUID().slice(0, 8)}@example.test`);
    await grantRole(owner, "owner");
    const { rows } = await getPool().query("select email from auth.users where id = $1", [owner]);
    const client = await getPool().connect();
    try {
      await client.query("begin");
      // Make this the only owner for the duration of the transaction.
      await client.query("delete from public.user_roles where role = 'owner' and user_id <> $1", [owner]);
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: owner, role: "authenticated" })]);
      await client.query("set local role authenticated");
      await expect(client.query("select public.admin_set_staff_role($1, 'owner', false)", [rows[0].email])).rejects.toThrow(/LAST_OWNER/);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});

describeDb("product deletion", () => {
  it("deletes unordered products with their variants and refuses ordered ones", async () => {
    const admin = await createUser();
    await grantRole(admin, "admin");
    const variant = await createVariant(5);
    const { rows } = await getPool().query("select product_id from public.product_variants where id = $1", [variant]);
    const product = rows[0].product_id;
    await getPool().query("insert into public.product_images (product_id, url, storage_path) values ($1, 'https://x.test/a.webp', $2)", [product, `products/${product}/a.webp`]);

    const ops = await createUser();
    await grantRole(ops, "operations");
    await expect(as("authenticated", ops, (c) => c.query("select public.admin_delete_product($1)", [product]))).rejects.toThrow(/FORBIDDEN/);

    const del = await as("authenticated", admin, (c) => c.query("select public.admin_delete_product($1) as paths", [product]));
    expect(del.rows[0].paths).toEqual([`products/${product}/a.webp`]);
    const left = await getPool().query("select (select count(*) from public.products where id = $1)::int as p, (select count(*) from public.product_variants where id = $2)::int as v", [product, variant]);
    expect(left.rows[0]).toEqual({ p: 0, v: 0 });

    const ordered = await createVariant(5);
    const op = (await getPool().query("select product_id from public.product_variants where id = $1", [ordered])).rows[0].product_id;
    await placeOrder({ userId: await createUser(), variantId: ordered, method: "cod" });
    await expect(as("authenticated", admin, (c) => c.query("select public.admin_delete_product($1)", [op]))).rejects.toThrow(/PRODUCT_HAS_ORDERS/);
  });
});
