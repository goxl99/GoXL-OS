-- GoXL OS: core schema
-- Design: the app keeps its rich JSON objects (tasks, invoices, meetings ...) in `data` columns,
-- while ownership, kind and key columns give us real foreign keys, indexes and row-level security.

create table public.clients (
  id          text primary key,                       -- app-generated, e.g. 'c1', 'cm3x9k'
  code        text,                                   -- GXL-C-0001
  name        text not null,
  status      text,
  data        jsonb not null default '{}'::jsonb,     -- everything else on the client
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid(),
  constraint clients_data_size check (pg_column_size(data) < 4000000)
);

create table public.profiles (
  id                   uuid primary key references auth.users(id) on delete cascade,
  email                text not null,
  name                 text not null,
  role                 text not null default 'Team Member'
                       check (role in ('Super Admin','Founder / Director','Project Manager','Team Member','Finance','External Collaborator','Client')),
  status               text not null default 'Invited' check (status in ('Invited','Active','Disabled')),
  access               jsonb not null default '{}'::jsonb,      -- { "tasks": "edit", "invoices": "view", ... }
  client_id            text references public.clients(id) on delete cascade,  -- set only for client-portal logins
  client_role          text,                                    -- Founder / Employee / Other (portal logins)
  must_change_password boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint profiles_client_link check ((role = 'Client') = (client_id is not null))
);
create unique index profiles_email_key on public.profiles (lower(email));
create index profiles_client_idx on public.profiles (client_id) where client_id is not null;

-- Everything that belongs to one client.
create table public.client_items (
  client_id   text not null references public.clients(id) on delete cascade,
  kind        text not null check (kind in ('task','meeting','invoice','doc','activity','support','session')),
  key         text not null,
  data        jsonb not null,
  status      text generated always as (data->>'status') stored,
  owner       text generated always as (data->>'owner')  stored,
  seq         bigint generated always as identity,        -- insertion order, used to rebuild array order
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid(),
  primary key (client_id, kind, key),
  constraint client_items_data_size check (pg_column_size(data) < 2000000)
);
create index client_items_seq_idx on public.client_items (client_id, kind, seq);
create index client_items_status_idx on public.client_items (client_id, kind, status);

-- Company-wide records.
create table public.org_items (
  kind        text not null check (kind in ('lead','proposal','contract','team','expense','comm','bill')),
  key         text not null,
  data        jsonb not null,
  seq         bigint generated always as identity,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid(),
  primary key (kind, key),
  constraint org_items_data_size check (pg_column_size(data) < 2000000)
);
create index org_items_seq_idx on public.org_items (kind, seq);

-- Small named settings: notif, logo, ai.
create table public.settings (
  key         text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);

-- Who changed what (keys only, never full payloads).
create table public.audit_log (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  user_id      uuid,
  table_name   text not null,
  op           text not null,
  client_id    text,
  kind         text,
  key          text,
  changed_keys text[]
);
create index audit_log_at_idx on public.audit_log (at desc);

-- Claude usage, written only by the edge function.
create table public.ai_usage (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid,
  feature     text,
  model       text,
  status      text,
  ms          integer,
  tokens_in   integer,
  tokens_out  integer
);
create index ai_usage_user_at_idx on public.ai_usage (user_id, at desc);

-- ---------- helper functions (security definer so policies can read profiles) ----------

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if to_jsonb(new) ? 'updated_by' then
    new := jsonb_populate_record(new, jsonb_build_object('updated_by', auth.uid()));
  end if;
  return new;
end $$;

create or replace function public.is_active_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.status = 'Active' and p.client_id is null)
$$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.status = 'Active' and p.role = 'Super Admin')
$$;

-- Access level for a module: 'none' | 'view' | 'edit'
create or replace function public.page_level(page text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when p.role = 'Super Admin' then 'edit'
                else coalesce(p.access ->> page, 'none') end
    from public.profiles p
    where p.id = auth.uid() and p.status = 'Active' and p.client_id is null
  ), 'none')
$$;

create or replace function public.can_read(page text) returns boolean
language sql stable as $$ select public.page_level(page) in ('view','edit') $$;

create or replace function public.can_write(page text) returns boolean
language sql stable as $$ select public.page_level(page) = 'edit' $$;

-- Client-portal login: which client am I, if I am an active portal user?
create or replace function public.my_client_id() returns text
language sql stable security definer set search_path = '' as $$
  select p.client_id from public.profiles p
  where p.id = auth.uid() and p.status = 'Active' and p.role = 'Client'
$$;

create or replace function public.item_page(k text) returns text
language sql immutable as $$
  select case k
    when 'task' then 'tasks'   when 'meeting' then 'meetings' when 'invoice' then 'invoices'
    when 'doc' then 'documents' when 'activity' then 'clients' when 'support' then 'support'
    when 'session' then 'meetings'
    when 'lead' then 'crm'     when 'proposal' then 'proposals' when 'contract' then 'contracts'
    when 'team' then 'team'    when 'expense' then 'expenses'   when 'comm' then 'communication'
    when 'bill' then 'bills'
  end
$$;

-- Append-only kinds any active staff member may add to (reminders, activity log lines).
create or replace function public.is_append_kind(k text) returns boolean
language sql immutable as $$ select k in ('activity','comm') $$;

-- ---------- triggers ----------

create trigger clients_touch before update on public.clients
  for each row execute function public.touch_updated_at();
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger client_items_touch before update on public.client_items
  for each row execute function public.touch_updated_at();
create trigger org_items_touch before update on public.org_items
  for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.settings
  for each row execute function public.touch_updated_at();

create or replace function public.changed_json_keys(a jsonb, b jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(k order by k), '{}')
  from (
    select k from jsonb_object_keys(coalesce(a,'{}'::jsonb) || coalesce(b,'{}'::jsonb)) k
    where (a -> k) is distinct from (b -> k)
  ) s
$$;

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r      record := coalesce(new, old);
  cid    text;
  k      text;
  kk     text;
  keys   text[];
begin
  if tg_table_name = 'client_items' then cid := r.client_id; k := r.kind; kk := r.key;
  elsif tg_table_name = 'org_items' then k := r.kind; kk := r.key;
  elsif tg_table_name = 'clients'   then cid := r.id;
  elsif tg_table_name = 'settings'  then kk := r.key;
  elsif tg_table_name = 'profiles'  then kk := r.id::text;
  end if;
  -- chatty, low-value kinds are not audited
  if k in ('activity','comm','support') then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and tg_table_name <> 'profiles' then
    keys := public.changed_json_keys(old.data, new.data);
  elsif tg_op = 'UPDATE' then
    keys := array_remove(array[
      case when old.role   is distinct from new.role   then 'role'   end,
      case when old.status is distinct from new.status then 'status' end,
      case when old.access is distinct from new.access then 'access' end ], null);
  end if;
  insert into public.audit_log (user_id, table_name, op, client_id, kind, key, changed_keys)
  values (auth.uid(), tg_table_name, tg_op, cid, k, kk, keys);
  return coalesce(new, old);
end $$;

create trigger audit_clients     after insert or update or delete on public.clients      for each row execute function public.audit_row();
create trigger audit_client_items after insert or update or delete on public.client_items for each row execute function public.audit_row();
create trigger audit_org_items   after insert or update or delete on public.org_items    for each row execute function public.audit_row();
create trigger audit_settings    after insert or update or delete on public.settings     for each row execute function public.audit_row();
create trigger audit_profiles    after insert or update or delete on public.profiles     for each row execute function public.audit_row();

-- ---------- first Super Admin ----------
-- Run once from the SQL editor after creating the owner's login in Authentication > Users:
--   select public.bootstrap_owner('you@goxl.in', 'Your Name');
create or replace function public.bootstrap_owner(p_email text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if exists (select 1 from public.profiles where role = 'Super Admin') then
    raise exception 'A Super Admin already exists';
  end if;
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'Create the login for % in Authentication > Users first', p_email; end if;
  insert into public.profiles (id, email, name, role, status, access)
  values (uid, p_email, p_name, 'Super Admin', 'Active', '{}'::jsonb);
end $$;
revoke all on function public.bootstrap_owner(text, text) from public, anon, authenticated;
