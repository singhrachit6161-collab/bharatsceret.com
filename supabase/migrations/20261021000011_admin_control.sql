-- Admin control:
--   1. Privacy-safe site analytics (visitors, page views, shopping funnel)
--   2. Analytics report for the dashboard
--   3. Full customer profile for staff
--   4. Staff management by the owner (no SQL needed)
--   5. Safe product deletion
-- Additive only: no existing data is modified or deleted.

-- ---------------------------------------------------------------------------
-- 1. Site analytics. No IP, user id or cookie is stored: visitor_hash is a
-- salted hash that rotates daily, so one visitor counts once per day and
-- cannot be followed across days.
-- ---------------------------------------------------------------------------
create table public.site_visit_events (
  day date not null,
  visitor_hash text not null check (char_length(visitor_hash) = 32),
  event text not null check (event in ('visit', 'product_view', 'add_to_cart', 'checkout', 'purchase')),
  landing_path text check (char_length(landing_path) <= 200),
  referrer_host text check (char_length(referrer_host) <= 120),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  created_at timestamptz not null default now(),
  primary key (day, visitor_hash, event)
);
create index site_visit_events_day_event_idx on public.site_visit_events (day, event);

create table public.site_daily_pageviews (
  day date primary key,
  page_views bigint not null default 0 check (page_views >= 0)
);

alter table public.site_visit_events enable row level security;
alter table public.site_daily_pageviews enable row level security;
revoke all on public.site_visit_events, public.site_daily_pageviews from anon, authenticated;
grant all on public.site_visit_events, public.site_daily_pageviews to service_role;

-- Record one funnel step for a visitor (once per visitor, day and step).
-- 'pageview' also counts a page view and records the day's first visit.
create or replace function public.record_site_event(
  p_visitor_hash text, p_event text, p_path text, p_referrer_host text, p_device text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_event text := case when p_event = 'pageview' then 'visit' else p_event end;
begin
  if not public.is_service_role() then
    raise exception 'FORBIDDEN';
  end if;
  if p_visitor_hash !~ '^[0-9a-f]{32}$' or v_event not in ('visit', 'product_view', 'add_to_cart', 'checkout', 'purchase') then
    raise exception 'INVALID_EVENT';
  end if;
  insert into public.site_visit_events (day, visitor_hash, event, landing_path, referrer_host, device)
  values (
    v_day, p_visitor_hash, v_event,
    case when v_event = 'visit' then left(p_path, 200) end,
    case when v_event = 'visit' then left(nullif(lower(p_referrer_host), ''), 120) end,
    case when p_device in ('mobile', 'tablet', 'desktop') then p_device end
  )
  on conflict do nothing;
  if p_event = 'pageview' then
    insert into public.site_daily_pageviews as d (day, page_views) values (v_day, 1)
    on conflict (day) do update set page_views = d.page_views + 1;
  end if;
end;
$$;

-- Analytics data older than 13 months is not needed.
create or replace function public.prune_site_analytics()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not public.is_service_role() then
    raise exception 'FORBIDDEN';
  end if;
  delete from public.site_visit_events where day < current_date - 400;
  get diagnostics n = row_count;
  delete from public.site_daily_pageviews where day < current_date - 400;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Analytics report (staff). Days are Indian calendar days.
-- ---------------------------------------------------------------------------
create or replace function public.admin_analytics(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := (p_from::timestamp at time zone 'Asia/Kolkata');
  v_to timestamptz := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');
  result jsonb;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;
  if p_to < p_from or p_to - p_from > 400 then
    raise exception 'INVALID_RANGE';
  end if;

  with ev as (
    select * from public.site_visit_events where day between p_from and p_to
  ), placed as (
    select * from public.orders
     where created_at >= v_from and created_at < v_to
       and status not in ('pending_payment', 'payment_failed')
  )
  select jsonb_build_object(
    'visitors', (select count(*) from ev where event = 'visit'),
    'page_views', (select coalesce(sum(page_views), 0) from public.site_daily_pageviews where day between p_from and p_to),
    'product_viewers', (select count(*) from ev where event = 'product_view'),
    'cart_adders', (select count(*) from ev where event = 'add_to_cart'),
    'checkout_starters', (select count(*) from ev where event = 'checkout'),
    'purchasers', (select count(*) from ev where event = 'purchase'),
    'orders', (select count(*) from placed),
    'buyers', (select count(distinct user_id) from placed),
    'order_value_paise', (select coalesce(sum(total_paise), 0) from placed where status <> 'cancelled'),
    'net_sales_paise', (select coalesce(sum(total_paise - refunded_paise), 0) from placed
                         where payment_status in ('paid', 'partially_refunded', 'cod_collected')),
    'new_customers', (select count(*) from public.profiles where created_at >= v_from and created_at < v_to),
    'returning_buyers', (select count(distinct p.user_id) from placed p
                          where exists (select 1 from public.orders o2
                                         where o2.user_id = p.user_id and o2.created_at < v_from
                                           and o2.status not in ('pending_payment', 'payment_failed'))),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'visitors', (select count(*) from ev where ev.day = d.day and ev.event = 'visit'),
        'orders', (select count(*) from placed where (placed.created_at at time zone 'Asia/Kolkata')::date = d.day),
        'order_value_paise', (select coalesce(sum(total_paise), 0) from placed
                               where (placed.created_at at time zone 'Asia/Kolkata')::date = d.day and placed.status <> 'cancelled')
      ) order by d.day)
      from (select generate_series(p_from, p_to, interval '1 day')::date as day) d
    ), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(x order by x.visitors desc) from (
        select coalesce(referrer_host, 'Direct / unknown') as source, count(*) as visitors
          from ev where event = 'visit' group by 1 order by 2 desc limit 10
      ) x), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(x order by x.visitors desc) from (
        select coalesce(device, 'unknown') as device, count(*) as visitors
          from ev where event = 'visit' group by 1
      ) x), '[]'::jsonb),
    'landing_pages', coalesce((
      select jsonb_agg(x order by x.visitors desc) from (
        select coalesce(landing_path, '/') as path, count(*) as visitors
          from ev where event = 'visit' group by 1 order by 2 desc limit 10
      ) x), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Full customer profile (staff).
-- ---------------------------------------------------------------------------
create or replace function public.admin_customer_detail(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;
  select jsonb_build_object(
    'id', u.id,
    'email', u.email,
    'email_confirmed', u.email_confirmed_at is not null,
    'joined_at', u.created_at,
    'last_sign_in_at', u.last_sign_in_at,
    'full_name', pr.full_name,
    'phone', pr.phone,
    'roles', coalesce((select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id = u.id), '[]'::jsonb),
    'stats', (
      select jsonb_build_object(
        'orders', count(*) filter (where o.status not in ('pending_payment', 'payment_failed')),
        'cancelled', count(*) filter (where o.status = 'cancelled'),
        'lifetime_paid_paise', coalesce(sum(o.total_paise - o.refunded_paise)
                                 filter (where o.payment_status in ('paid', 'partially_refunded', 'cod_collected')), 0),
        'order_value_paise', coalesce(sum(o.total_paise) filter (where o.status not in ('pending_payment', 'payment_failed', 'cancelled')), 0),
        'first_order_at', min(o.created_at) filter (where o.status not in ('pending_payment', 'payment_failed')),
        'last_order_at', max(o.created_at) filter (where o.status not in ('pending_payment', 'payment_failed'))
      ) from public.orders o where o.user_id = u.id
    ),
    'orders', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select o.id, o.order_number, o.status, o.payment_method, o.payment_status, o.total_paise, o.created_at,
               (select coalesce(sum(oi.quantity), 0) from public.order_items oi where oi.order_id = o.id) as items
          from public.orders o where o.user_id = u.id
         order by o.created_at desc limit 200
      ) x), '[]'::jsonb),
    'addresses', coalesce((
      select jsonb_agg(to_jsonb(a) - 'user_id' order by a.is_default desc, a.created_at desc)
        from public.addresses a where a.user_id = u.id
    ), '[]'::jsonb),
    'wishlist', coalesce((
      select jsonb_agg(jsonb_build_object('name', p.name, 'slug', p.slug, 'added_at', w.created_at) order by w.created_at desc)
        from public.wishlist_items w join public.products p on p.id = w.product_id where w.user_id = u.id
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('product', p.name, 'rating', rv.rating, 'title', rv.title, 'status', rv.status, 'created_at', rv.created_at) order by rv.created_at desc)
        from public.product_reviews rv join public.products p on p.id = rv.product_id where rv.user_id = u.id
    ), '[]'::jsonb),
    'returns', coalesce((
      select jsonb_agg(jsonb_build_object('order_id', rr.order_id, 'order_number', o.order_number, 'reason', rr.reason, 'status', rr.status, 'created_at', rr.created_at) order by rr.created_at desc)
        from public.return_requests rr join public.orders o on o.id = rr.order_id where rr.user_id = u.id
    ), '[]'::jsonb),
    'support', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'subject', s.subject, 'status', s.status, 'created_at', s.created_at) order by s.created_at desc)
        from public.support_requests s where s.user_id = u.id
    ), '[]'::jsonb),
    'stock_alerts', (select count(*) from public.stock_alerts sa where sa.user_id = u.id and sa.notified_at is null)
  ) into result
  from auth.users u
  left join public.profiles pr on pr.id = u.id
  where u.id = p_user_id;
  if result is null then
    raise exception 'CUSTOMER_NOT_FOUND';
  end if;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Staff management. Admins can see the team; only owners change it.
-- ---------------------------------------------------------------------------
create or replace function public.admin_staff_list()
returns table (user_id uuid, email text, full_name text, roles text[], last_sign_in_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  return query
  select u.id, u.email::text, pr.full_name, array_agg(r.role::text order by r.role), u.last_sign_in_at
    from public.user_roles r
    join auth.users u on u.id = r.user_id
    left join public.profiles pr on pr.id = u.id
   group by u.id, u.email, pr.full_name, u.last_sign_in_at
   order by min(r.role), u.email;
end;
$$;

create or replace function public.admin_set_staff_role(p_email text, p_role public.app_role, p_grant boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_owners integer;
begin
  if not public.has_any_role(array['owner']::public.app_role[]) then
    raise exception 'FORBIDDEN';
  end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'USER_NOT_FOUND';
  end if;

  if p_grant then
    insert into public.user_roles (user_id, role) values (v_user, p_role) on conflict do nothing;
  else
    if p_role = 'owner' then
      -- Serialise owner removals so two owners cannot remove each other at once.
      perform 1 from public.user_roles where role = 'owner' for update;
      select count(*) into v_owners from public.user_roles where role = 'owner';
      if v_owners <= 1 and exists (select 1 from public.user_roles where user_id = v_user and role = 'owner') then
        raise exception 'LAST_OWNER';
      end if;
    end if;
    delete from public.user_roles where user_id = v_user and role = p_role;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), case when p_grant then 'role.grant' else 'role.revoke' end, 'user', v_user::text,
          jsonb_build_object('role', p_role, 'email', lower(trim(p_email))));
  return case when p_grant then 'granted' else 'revoked' end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Safe product deletion (admins). Products that appear in any order are
-- kept for the order history and must be archived instead.
-- ---------------------------------------------------------------------------
create or replace function public.admin_delete_product(p_product_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product record;
  v_paths text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  select * into v_product from public.products where id = p_product_id for update;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND';
  end if;
  if exists (select 1 from public.order_items where product_id = p_product_id)
     or exists (select 1 from public.inventory_reservations r join public.product_variants v on v.id = r.variant_id
                 where v.product_id = p_product_id)
     or exists (select 1 from public.order_bundles b join public.product_variants v on v.id = b.box_variant_id
                 where v.product_id = p_product_id) then
    raise exception 'PRODUCT_HAS_ORDERS';
  end if;
  select coalesce(array_agg(storage_path) filter (where storage_path is not null), '{}') into v_paths
    from public.product_images where product_id = p_product_id;
  delete from public.products where id = p_product_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'product.delete', 'product', p_product_id::text,
          jsonb_build_object('name', v_product.name, 'slug', v_product.slug));
  -- Image files to remove from Storage (done by the server after this commits).
  return v_paths;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.record_site_event(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_site_event(text, text, text, text, text) to service_role;
revoke all on function public.prune_site_analytics() from public, anon, authenticated;
grant execute on function public.prune_site_analytics() to service_role;
revoke all on function public.admin_analytics(date, date) from public, anon;
grant execute on function public.admin_analytics(date, date) to authenticated, service_role;
revoke all on function public.admin_customer_detail(uuid) from public, anon;
grant execute on function public.admin_customer_detail(uuid) to authenticated;
revoke all on function public.admin_staff_list() from public, anon;
grant execute on function public.admin_staff_list() to authenticated;
revoke all on function public.admin_set_staff_role(text, public.app_role, boolean) from public, anon;
grant execute on function public.admin_set_staff_role(text, public.app_role, boolean) to authenticated;
revoke all on function public.admin_delete_product(uuid) from public, anon;
grant execute on function public.admin_delete_product(uuid) to authenticated;
