-- Row-level security speed-up for hundreds of logins.
-- Before: every row re-ran can_read(item_page(kind)) and my_client_id() (each a profile lookup), so a client reading its
-- own 60 rows scanned all rows and took seconds at 300 clients (35k items). Now the per-person answers are computed once
-- per query: readable_kinds() / writable_kinds() return the record kinds this login may read / change, and every helper
-- call in a policy is wrapped in (select ...) so Postgres evaluates it once. Who can see or change what is unchanged.

create or replace function public.item_kinds() returns text[]
language sql immutable as $$
  select array['task','meeting','invoice','doc','activity','support','session',
               'lead','proposal','contract','team','expense','comm','bill','ttask']
$$;
alter function public.item_kinds() set search_path = '';

create or replace function public.readable_kinds() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k), '{}'::text[]) from unnest(public.item_kinds()) k
  where public.page_level(public.item_page(k)) in ('view','edit')
$$;

create or replace function public.writable_kinds() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k), '{}'::text[]) from unnest(public.item_kinds()) k
  where public.page_level(public.item_page(k)) = 'edit'
$$;
revoke execute on function public.item_kinds(), public.readable_kinds(), public.writable_kinds() from public, anon;
grant execute on function public.item_kinds(), public.readable_kinds(), public.writable_kinds() to authenticated, service_role;

-- clients
drop policy if exists clients_select on public.clients;
drop policy if exists clients_insert on public.clients;
drop policy if exists clients_update on public.clients;
drop policy if exists clients_delete on public.clients;
create policy clients_select on public.clients for select to authenticated
  using ((select public.can_read('clients')) or id = (select public.my_client_id()));
create policy clients_insert on public.clients for insert to authenticated
  with check ((select public.can_write('clients')));
create policy clients_update on public.clients for update to authenticated
  using ((select public.can_write('clients'))) with check ((select public.can_write('clients')));
create policy clients_delete on public.clients for delete to authenticated
  using ((select public.is_super_admin()));

-- profiles
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_update on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_active_staff()));
create policy profiles_update on public.profiles for update to authenticated
  using ((select public.is_super_admin())) with check ((select public.is_super_admin()));

-- client_items
drop policy if exists client_items_select on public.client_items;
drop policy if exists client_items_insert on public.client_items;
drop policy if exists client_items_update on public.client_items;
drop policy if exists client_items_delete on public.client_items;
create policy client_items_select on public.client_items for select to authenticated
using (
  kind = any (((select public.readable_kinds()))::text[])
  or (
    client_id = (select public.my_client_id())
    and (
      kind in ('task','support')
      or (kind = 'meeting' and data->>'status' in ('Scheduled','Approved'))
      or (kind = 'invoice' and nullif(data->>'date','') is not null)
      or (kind = 'doc'     and coalesce((data->>'shared')::boolean, true))
      or (kind = 'session' and data->>'status' in ('Completed','Planned'))
    )
  )
);
create policy client_items_insert on public.client_items for insert to authenticated
with check (
  kind = any (((select public.writable_kinds()))::text[])
  or ((select public.is_active_staff()) and public.is_append_kind(kind))
  or (client_id = (select public.my_client_id()) and kind in ('doc','support'))
);
create policy client_items_update on public.client_items for update to authenticated
using (
  kind = any (((select public.writable_kinds()))::text[])
  or (client_id = (select public.my_client_id()) and kind in ('task','support'))
)
with check (
  kind = any (((select public.writable_kinds()))::text[])
  or (client_id = (select public.my_client_id()) and kind in ('task','support'))
);
create policy client_items_delete on public.client_items for delete to authenticated
using (kind = any (((select public.writable_kinds()))::text[]));

-- org_items
drop policy if exists org_items_select on public.org_items;
drop policy if exists org_items_insert on public.org_items;
drop policy if exists org_items_update on public.org_items;
drop policy if exists org_items_delete on public.org_items;
create policy org_items_select on public.org_items for select to authenticated
  using (kind = any (((select public.readable_kinds()))::text[]) or (kind = 'team' and (select public.is_active_staff())));
create policy org_items_insert on public.org_items for insert to authenticated
  with check (kind = any (((select public.writable_kinds()))::text[])
              or ((select public.is_active_staff()) and public.is_append_kind(kind)));
create policy org_items_update on public.org_items for update to authenticated
  using (kind = any (((select public.writable_kinds()))::text[])) with check (kind = any (((select public.writable_kinds()))::text[]));
create policy org_items_delete on public.org_items for delete to authenticated
  using (kind = any (((select public.writable_kinds()))::text[]));

-- settings, audit, usage
drop policy if exists settings_select on public.settings;
drop policy if exists settings_insert on public.settings;
drop policy if exists settings_update on public.settings;
create policy settings_select on public.settings for select to authenticated
  using ((select public.is_active_staff()) or ((select public.my_client_id()) is not null and key = 'db.logo'));
create policy settings_insert on public.settings for insert to authenticated
  with check ((select public.can_write('settings')));
create policy settings_update on public.settings for update to authenticated
  using ((select public.can_write('settings'))) with check ((select public.can_write('settings')));
drop policy if exists audit_log_select on public.audit_log;
drop policy if exists ai_usage_select on public.ai_usage;
create policy audit_log_select on public.audit_log for select to authenticated using ((select public.is_super_admin()));
create policy ai_usage_select on public.ai_usage for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_super_admin()));

-- The app's cheap "did anything change?" check reads the newest updated_at of each table.
create index if not exists client_items_updated_idx on public.client_items (updated_at desc);
create index if not exists org_items_updated_idx    on public.org_items (updated_at desc);
create index if not exists clients_updated_idx      on public.clients (updated_at desc);
