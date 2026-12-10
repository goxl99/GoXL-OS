-- GoXL OS: row-level security
-- Staff are limited per module by profiles.access. Client-portal logins (role 'Client') can only
-- ever touch their own client's rows, and only in the narrow ways the portal needs.

alter table public.clients      enable row level security;
alter table public.profiles     enable row level security;
alter table public.client_items enable row level security;
alter table public.org_items    enable row level security;
alter table public.settings     enable row level security;
alter table public.audit_log    enable row level security;
alter table public.ai_usage     enable row level security;

-- ---------- clients ----------
create policy clients_select on public.clients for select to authenticated
  using (public.can_read('clients') or id = public.my_client_id());
create policy clients_insert on public.clients for insert to authenticated
  with check (public.can_write('clients'));
create policy clients_update on public.clients for update to authenticated
  using (public.can_write('clients')) with check (public.can_write('clients'));
create policy clients_delete on public.clients for delete to authenticated
  using (public.is_super_admin());

-- ---------- profiles ----------
-- Everyone can read their own row (the app needs it to know if the login is disabled).
-- Active staff can read all rows (names for assignment lists, portal login lists).
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_active_staff());
-- Only a Super Admin changes roles/access. New logins are created by the invite-user edge function.
create policy profiles_update on public.profiles for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE','DELETE') and old.role = 'Super Admin' and old.status = 'Active'
     and (tg_op = 'DELETE' or new.role <> 'Super Admin' or new.status <> 'Active') then
    if not exists (select 1 from public.profiles p
                   where p.id <> old.id and p.role = 'Super Admin' and p.status = 'Active') then
      raise exception 'There must always be one active Super Admin' using errcode = '23514';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger profiles_guard before update or delete on public.profiles
  for each row execute function public.profiles_guard();

-- ---------- client_items ----------
create policy client_items_select on public.client_items for select to authenticated
using (
  public.can_read(public.item_page(kind))
  or (
    client_id = public.my_client_id()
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
  public.can_write(public.item_page(kind))
  or (public.is_active_staff() and public.is_append_kind(kind))
  or (client_id = public.my_client_id() and kind in ('doc','support'))
);
create policy client_items_update on public.client_items for update to authenticated
using (
  public.can_write(public.item_page(kind))
  or (client_id = public.my_client_id() and kind in ('task','support'))
)
with check (
  public.can_write(public.item_page(kind))
  or (client_id = public.my_client_id() and kind in ('task','support'))
);
create policy client_items_delete on public.client_items for delete to authenticated
using (public.can_write(public.item_page(kind)));

-- The narrow things a portal login may do. Staff and the service role pass straight through.
create or replace function public.portal_guard() returns trigger
language plpgsql as $$
declare
  cid text := public.my_client_id();
  task_keys text[] := array['status','answer','evidence','evidencePath','comments','files','doneOn'];
begin
  if cid is null then return new; end if;
  if new.client_id <> cid then
    raise exception 'Not your workspace' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.kind = 'doc' and coalesce((new.data->>'shared')::boolean, false) then
      return new;
    elsif new.kind = 'support' and new.data->>'from' = 'client' then
      return new;
    end if;
    raise exception 'Clients cannot add % records', new.kind using errcode = '42501';
  end if;

  if new.kind <> old.kind or new.key <> old.key or new.client_id <> old.client_id then
    raise exception 'Record identity cannot change' using errcode = '42501';
  end if;

  if new.kind = 'support' then
    if (new.data - 'seenC') is distinct from (old.data - 'seenC') then
      raise exception 'Clients can only mark messages as seen' using errcode = '42501';
    end if;
  elsif new.kind = 'task' then
    if old.data->>'owner' is distinct from 'Client' then
      raise exception 'This task belongs to GoXL' using errcode = '42501';
    end if;
    if (new.data - task_keys) is distinct from (old.data - task_keys) then
      raise exception 'Clients can only answer, comment on or complete their own tasks' using errcode = '42501';
    end if;
    if coalesce(new.data->>'status','') not in ('done','progress','review','waiting','week') then
      raise exception 'Invalid task status' using errcode = '42501';
    end if;
    if not (coalesce(new.data->'comments','[]'::jsonb) @> coalesce(old.data->'comments','[]'::jsonb)) then
      raise exception 'Comments cannot be removed' using errcode = '42501';
    end if;
  else
    raise exception 'Clients cannot change % records', new.kind using errcode = '42501';
  end if;
  return new;
end $$;
create trigger client_items_portal_guard before insert or update on public.client_items
  for each row execute function public.portal_guard();

-- ---------- org_items ----------
create policy org_items_select on public.org_items for select to authenticated
  using (public.can_read(public.item_page(kind)) or (kind = 'team' and public.is_active_staff()));
create policy org_items_insert on public.org_items for insert to authenticated
  with check (public.can_write(public.item_page(kind))
              or (public.is_active_staff() and public.is_append_kind(kind)));
create policy org_items_update on public.org_items for update to authenticated
  using (public.can_write(public.item_page(kind))) with check (public.can_write(public.item_page(kind)));
create policy org_items_delete on public.org_items for delete to authenticated
  using (public.can_write(public.item_page(kind)));

-- ---------- settings ----------
create policy settings_select on public.settings for select to authenticated
  using (public.is_active_staff() or (public.my_client_id() is not null and key = 'db.logo'));
create policy settings_insert on public.settings for insert to authenticated
  with check (public.can_write('settings'));
create policy settings_update on public.settings for update to authenticated
  using (public.can_write('settings')) with check (public.can_write('settings'));

-- ---------- audit + usage (read-only from the app) ----------
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_super_admin());
create policy ai_usage_select on public.ai_usage for select to authenticated
  using (user_id = auth.uid() or public.is_super_admin());

-- ---------- RPCs the app calls ----------
-- First sign-in after an invitation flips Invited -> Active.
create or replace function public.activate_me() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set status = 'Active' where id = auth.uid() and status = 'Invited';
$$;

create or replace function public.clear_must_change_password() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set must_change_password = false where id = auth.uid();
$$;

-- A client accepting deliverables / the project handover.
create or replace function public.portal_accept_handover(p_acc jsonb default '{}'::jsonb, p_accepted text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare cid text := public.my_client_id();
begin
  if cid is null then raise exception 'Not a client login' using errcode = '42501'; end if;
  update public.clients set data = jsonb_set(
    data, '{handover}',
    coalesce(data->'handover', '{}'::jsonb)
      || jsonb_build_object('acc', coalesce(data->'handover'->'acc','{}'::jsonb) || coalesce(p_acc,'{}'::jsonb))
      || case when p_accepted is not null then jsonb_build_object('accepted', p_accepted) else '{}'::jsonb end,
    true)
  where id = cid;
end $$;

-- ---------- grants ----------
revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.clients, public.client_items, public.org_items, public.settings to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.audit_log, public.ai_usage to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.activate_me(), public.clear_must_change_password(),
  public.portal_accept_handover(jsonb, text),
  public.is_active_staff(), public.is_super_admin(), public.page_level(text),
  public.can_read(text), public.can_write(text), public.my_client_id(),
  public.item_page(text), public.is_append_kind(text)
  to authenticated;
grant execute on all functions in schema public to service_role;
