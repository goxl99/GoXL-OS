-- GoXL Tech restricted access (stage 1).
-- A 'Tech Member' login is not "active staff" and has no module pages, so every existing table stays closed to it.
-- It reaches only its own work through the functions below, which return named columns and nothing else.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('Super Admin','Founder / Director','Project Manager','Team Member','Finance','External Collaborator','Client','Tech Member'));

create or replace function public.is_active_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.status = 'Active' and p.client_id is null and p.role <> 'Tech Member')
$$;

create or replace function public.page_level(page text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when p.role = 'Super Admin' then 'edit'
                else coalesce(p.access ->> page, 'none') end
    from public.profiles p
    where p.id = auth.uid() and p.status = 'Active' and p.client_id is null and p.role <> 'Tech Member'
  ), 'none')
$$;

create or replace function public.is_tech_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'Active' and p.role = 'Tech Member')
$$;

-- ---------- tables ----------
create table public.tech_grants (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  type       text not null check (type in ('project','doc','dash')),
  ref        text not null default '',          -- project id, or storage path; empty for 'dash'
  label      text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, type, ref)
);
create table public.tech_files (
  id          uuid primary key default gen_random_uuid(),
  task_id     text,
  path        text not null unique,
  name        text not null check (length(name) <= 200),
  uploaded_by uuid not null references public.profiles(id) on delete cascade,
  uploaded_at timestamptz not null default now(),
  status      text not null default 'uploaded' check (status in ('uploaded','review','approved','changes')),
  comment     text not null default '' check (length(comment) <= 2000),
  reviewed_by uuid,
  reviewed_at timestamptz
);
create table public.tech_time (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  task_id    text not null,
  started_at timestamptz not null default now(),
  ended_at   timestamptz
);
create unique index tech_time_one_running on public.tech_time (user_id) where ended_at is null;
create table public.tech_activity (
  id      bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at      timestamptz not null default now(),
  action  text not null check (action in ('status','upload','review_sent','start','stop')),
  task_id text,
  detail  text not null default ''
);
create index tech_activity_at on public.tech_activity (at);

alter table public.tech_grants   enable row level security;
alter table public.tech_files    enable row level security;
alter table public.tech_time     enable row level security;
alter table public.tech_activity enable row level security;
revoke all on public.tech_grants, public.tech_files, public.tech_time, public.tech_activity from anon, authenticated;
grant select on public.tech_grants, public.tech_files, public.tech_time, public.tech_activity to authenticated;
grant insert, delete on public.tech_grants to authenticated;
grant all on public.tech_grants, public.tech_files, public.tech_time, public.tech_activity to service_role;

create policy tech_grants_select on public.tech_grants for select to authenticated
  using (public.is_super_admin() or (user_id = auth.uid() and public.is_tech_member()) or (user_id = auth.uid() and public.is_active_staff()));
create policy tech_grants_insert on public.tech_grants for insert to authenticated with check (public.is_super_admin());
create policy tech_grants_delete on public.tech_grants for delete to authenticated using (public.is_super_admin());
create policy tech_files_select on public.tech_files for select to authenticated
  using (public.is_team_lead() or (uploaded_by = auth.uid() and public.is_tech_member()));
create policy tech_time_select on public.tech_time for select to authenticated
  using (public.is_team_lead() or (user_id = auth.uid() and public.is_tech_member()));
create policy tech_activity_select on public.tech_activity for select to authenticated
  using (public.is_team_lead() or (user_id = auth.uid() and public.is_tech_member()));

-- ---------- attendance: a Tech member records and reads their own ----------
drop policy if exists attendance_select on public.attendance;
create policy attendance_select on public.attendance for select to authenticated using (
  (public.is_tech_member() and user_id = auth.uid())
  or (public.is_active_staff() and (user_id = auth.uid() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role in ('Super Admin','Founder / Director','Project Manager')))));

create or replace function public.attendance_save(p_note text default null, p_files jsonb default null, p_out boolean default null)
returns public.attendance language plpgsql security definer set search_path = '' as $$
declare r public.attendance; d date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (public.is_active_staff() or public.is_tech_member()) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.attendance (user_id, day) values (auth.uid(), d) on conflict (user_id, day) do nothing;
  update public.attendance set
    note      = coalesce(p_note, note),
    files     = coalesce(p_files, files),
    check_out = case when p_out is true then now() when p_out is false then null else check_out end
  where user_id = auth.uid() and day = d
  returning * into r;
  return r;
end $$;

-- ---------- member helpers (not callable from outside) ----------
-- Tasks are assigned by name. A name shared by two team logins matches nobody, so one person can never see another's work.
create or replace function public.tech_name() returns text
language sql stable security definer set search_path = '' as $$
  select lower(btrim(p.name)) from public.profiles p
  where p.id = auth.uid() and public.is_tech_member()
    and not exists (select 1 from public.profiles o where o.id <> p.id and o.client_id is null and lower(btrim(o.name)) = lower(btrim(p.name)))
$$;
create or replace function public.tech_is_mine(d jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(lower(btrim(d->>'who')) = public.tech_name(), false)
$$;
create or replace function public.tech_deps(d jsonb) returns setof text
language sql immutable set search_path = '' as $$
  select jsonb_array_elements_text(case when jsonb_typeof(d->'deps') = 'array' then d->'deps' else '[]'::jsonb end)
$$;
-- The only fields of somebody else's task a member ever receives.
create or replace function public.tech_brief(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('title', d->>'title', 'status', d->>'status', 'due', d->>'due', 'who', d->>'who')
$$;
create or replace function public.tech_require_own(p_task text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb;
begin
  select data into d from public.org_items where kind = 'ttask' and key = p_task;
  if d is null or not public.tech_is_mine(d) then raise exception 'not allowed' using errcode = '42501'; end if;
  return d;
end $$;
revoke all on function public.tech_name(), public.tech_is_mine(jsonb), public.tech_deps(jsonb), public.tech_brief(jsonb), public.tech_require_own(text)
  from public, anon, authenticated;

-- ---------- member functions ----------
create or replace function public.tech_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); res jsonb;
begin
  if not public.is_tech_member() then raise exception 'not allowed' using errcode = '42501'; end if;
  with mine as (select key, data from public.org_items where kind = 'ttask' and public.tech_is_mine(data)),
  proj as (select key, data from public.org_items p where p.kind = 'tproject' and p.data->>'biz' = 'GoXL Tech'
           and (p.key in (select ref from public.tech_grants g where g.user_id = me and g.type = 'project')
                or p.key in (select data->>'projectId' from mine)))
  select jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.key, 'title', m.data->>'title', 'notes', m.data->>'notes', 'status', m.data->>'status',
        'due', m.data->>'due', 'pri', m.data->>'pri', 'projectId', m.data->>'projectId',
        'deps', coalesce((select jsonb_agg(public.tech_brief(o.data)) from public.org_items o
                          where o.kind = 'ttask' and o.key in (select public.tech_deps(m.data))), '[]'::jsonb),
        'blocks', coalesce((select jsonb_agg(public.tech_brief(o.data)) from public.org_items o
                          where o.kind = 'ttask' and m.key in (select public.tech_deps(o.data))), '[]'::jsonb)
      ) order by m.data->>'due') from mine m), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', key, 'name', data->>'name', 'code', data->>'code')) from proj), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'task_id', f.task_id, 'path', f.path, 'name', f.name,
        'status', f.status, 'comment', f.comment) order by f.uploaded_at desc) from public.tech_files f where f.uploaded_by = me), '[]'::jsonb),
    'shared', coalesce((select jsonb_agg(jsonb_build_object('path', ref, 'name', label)) from public.tech_grants where user_id = me and type = 'doc'), '[]'::jsonb),
    'running', (select task_id from public.tech_time where user_id = me and ended_at is null),
    'dash', exists (select 1 from public.tech_grants where user_id = me and type = 'dash')
  ) into res;
  return res;
end $$;

create or replace function public.tech_set_status(p_task text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare d jsonb; t text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  d := public.tech_require_own(p_task);
  if p_status is null or p_status not in ('todo','progress','done') then raise exception 'bad status' using errcode = '22023'; end if;
  if d->>'status' = p_status then return; end if;
  d := d || jsonb_build_object('status', p_status);
  if p_status = 'progress' then d := jsonb_build_object('startedAt', t) || d; end if;
  if p_status = 'todo' then d := d - 'startedAt'; end if;
  if p_status = 'done' then
    d := d || jsonb_build_object('doneAt', t, 'doneOn', to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'),
                                 'doneBy', (select name from public.profiles where id = auth.uid()));
    update public.tech_time set ended_at = now() where user_id = auth.uid() and task_id = p_task and ended_at is null;
  else
    d := d - 'doneAt' - 'doneOn' - 'doneBy';
  end if;
  update public.org_items set data = d where kind = 'ttask' and key = p_task;
  insert into public.tech_activity (user_id, action, task_id, detail) values (auth.uid(), 'status', p_task, p_status);
end $$;

-- p_task null stops the running timer. Starting one stops any other.
create or replace function public.tech_timer(p_task text) returns void
language plpgsql security definer set search_path = '' as $$
declare old text;
begin
  if not public.is_tech_member() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_task is not null then perform public.tech_require_own(p_task); end if;
  update public.tech_time set ended_at = now() where user_id = auth.uid() and ended_at is null returning task_id into old;
  if old is not null then insert into public.tech_activity (user_id, action, task_id) values (auth.uid(), 'stop', old); end if;
  if p_task is not null then
    insert into public.tech_time (user_id, task_id) values (auth.uid(), p_task);
    insert into public.tech_activity (user_id, action, task_id) values (auth.uid(), 'start', p_task);
  end if;
end $$;

create or replace function public.tech_add_file(p_task text, p_path text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if not public.is_tech_member() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_task is not null then perform public.tech_require_own(p_task); end if;
  if p_path is null or left(p_path, length('_tech/' || auth.uid() || '/')) <> '_tech/' || auth.uid() || '/'
     or not exists (select 1 from storage.objects where bucket_id = 'client-files' and name = p_path)
  then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.tech_files (task_id, path, name, uploaded_by) values (p_task, p_path, p_name, auth.uid()) returning id into new_id;
  insert into public.tech_activity (user_id, action, task_id, detail) values (auth.uid(), 'upload', p_task, p_name);
  return new_id;
end $$;

create or replace function public.tech_send_review(p_file uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.tech_files;
begin
  if not public.is_tech_member() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.tech_files set status = 'review' where id = p_file and uploaded_by = auth.uid() and status in ('uploaded','changes') returning * into f;
  if f.id is null then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.tech_activity (user_id, action, task_id, detail) values (auth.uid(), 'review_sent', f.task_id, f.name);
end $$;

create or replace function public.tech_review(p_file uuid, p_ok boolean, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_team_lead() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.tech_files set status = case when p_ok then 'approved' else 'changes' end, comment = coalesce(p_comment, ''),
         reviewed_by = auth.uid(), reviewed_at = now() where id = p_file and status = 'review';
  if not found then raise exception 'That file is not waiting for review' using errcode = '22023'; end if;
end $$;

-- ---------- dashboard ----------
create or replace function public.tech_dashboard(p_from date, p_to date, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz := p_from::timestamp at time zone 'Asia/Kolkata';
        b timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
        today text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
        res jsonb;
begin
  if not (public.is_super_admin() or exists (select 1 from public.tech_grants g join public.profiles p on p.id = g.user_id
          where g.user_id = auth.uid() and g.type = 'dash' and p.status = 'Active' and p.client_id is null))
  then raise exception 'not allowed' using errcode = '42501'; end if;
  with proj as (select key from public.org_items where kind = 'tproject' and data->>'biz' = 'GoXL Tech'),
  people as (select id, name, lower(btrim(name)) n from public.profiles
             where client_id is null and (p_user is null or id = p_user)
               and (role = 'Tech Member' or id in (select user_id from public.tech_time))),
  tasks as (select key, data from public.org_items where kind = 'ttask' and data->>'projectId' in (select key from proj)
            and (p_user is null or lower(btrim(data->>'who')) in (select n from people)))
  select jsonb_build_object(
    'projects', (select count(*) from proj),
    'open', (select count(*) from tasks where data->>'status' <> 'done'),
    'done', (select count(*) from tasks where data->>'status' = 'done'),
    'overdue', (select count(*) from tasks where data->>'status' <> 'done' and nullif(data->>'due','') < today),
    'blocked', (select count(*) from tasks t where t.data->>'status' <> 'done' and exists (
        select 1 from public.org_items o where o.kind = 'ttask' and o.key in (select public.tech_deps(t.data)) and o.data->>'status' <> 'done')),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
        'hours', coalesce((select round((sum(extract(epoch from least(coalesce(ended_at, now()), b) - greatest(started_at, a))) / 3600)::numeric, 2)
                  from public.tech_time x where x.user_id = p.id and x.started_at < b and coalesce(x.ended_at, now()) > a), 0),
        'checkin_hours', coalesce((select round((sum(extract(epoch from check_out - check_in)) / 3600)::numeric, 2)
                  from public.attendance x where x.user_id = p.id and x.day between p_from and p_to and x.check_out is not null), 0),
        'status_changes', (select count(*) from public.tech_activity x where x.user_id = p.id and x.action = 'status' and x.at >= a and x.at < b),
        'uploads', (select count(*) from public.tech_activity x where x.user_id = p.id and x.action = 'upload' and x.at >= a and x.at < b),
        'reviews', (select count(*) from public.tech_activity x where x.user_id = p.id and x.action = 'review_sent' and x.at >= a and x.at < b)
      ) order by p.name) from people p), '[]'::jsonb)
  ) into res;
  return res;
end $$;

revoke all on function public.is_tech_member(), public.tech_home(), public.tech_set_status(text, text), public.tech_timer(text),
  public.tech_add_file(text, text, text), public.tech_send_review(uuid), public.tech_review(uuid, boolean, text), public.tech_dashboard(date, date, uuid)
  from public, anon;
grant execute on function public.is_tech_member(), public.tech_home(), public.tech_set_status(text, text), public.tech_timer(text),
  public.tech_add_file(text, text, text), public.tech_send_review(uuid), public.tech_review(uuid, boolean, text), public.tech_dashboard(date, date, uuid)
  to authenticated, service_role;

-- ---------- files ----------
-- Is this path shared with me? (security definer: the storage policy must not depend on table policies)
create or replace function public.tech_shared(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_tech_member() and exists (select 1 from public.tech_grants where user_id = auth.uid() and type = 'doc' and ref = p_name)
$$;
revoke all on function public.tech_shared(text) from public, anon;
grant execute on function public.tech_shared(text) to authenticated;

create policy "client-files tech read" on storage.objects for select to authenticated using (
  bucket_id = 'client-files' and (
    (public.is_tech_member() and name like '\_tech/' || auth.uid() || '/%') or public.tech_shared(name)));
create policy "client-files tech insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'client-files' and public.is_tech_member() and name like '\_tech/' || auth.uid() || '/%');

-- Ordinary staff page rights do not reach the _tech folder; only leads do.
drop policy if exists "client-files staff read" on storage.objects;
create policy "client-files staff read" on storage.objects for select to authenticated using (
  bucket_id = 'client-files' and (
    case public.file_folder(name)
      when '_org'   then public.can_read('bills') or public.can_read('expenses')
      when '_sales' then public.can_read('proposals') or public.can_read('contracts') or public.can_read('crm')
      when '_tech'  then public.is_team_lead()
      else public.can_read('documents') or public.can_read('tasks') or public.can_read('clients')
    end));
drop policy if exists "client-files staff insert" on storage.objects;
create policy "client-files staff insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'client-files' and (
    case public.file_folder(name)
      when '_org'   then public.can_write('bills') or public.can_write('expenses')
      when '_sales' then public.can_write('proposals') or public.can_write('contracts') or public.can_write('crm')
      when '_tech'  then false
      else public.can_write('documents') or public.can_write('tasks') or public.can_write('clients')
    end));
