-- GoXL Tech Hub: a Blocked status with a reason, a private chat / Idea Lab / Learning Hub for GoXL Tech,
-- and Project Lab (a project document split into tasks by the project-lab function).

-- ---------- Blocked ----------
drop function public.tech_set_status(text, text);
create function public.tech_set_status(p_task text, p_status text, p_reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare d jsonb; t text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
        why text := left(btrim(coalesce(p_reason, '')), 500);
begin
  d := public.tech_require_own(p_task);
  if p_status is null or p_status not in ('todo','progress','blocked','done') then raise exception 'bad status' using errcode = '22023'; end if;
  if p_status = 'blocked' and why = '' then raise exception 'Say what is blocking you' using errcode = '22023'; end if;
  if d->>'status' = p_status and p_status <> 'blocked' then return; end if;
  d := (d - 'blockedReason') || jsonb_build_object('status', p_status);
  if p_status = 'progress' then d := jsonb_build_object('startedAt', t) || d; end if;
  if p_status = 'todo' then d := d - 'startedAt'; end if;
  if p_status = 'blocked' then d := d || jsonb_build_object('blockedReason', why); end if;
  if p_status = 'done' then
    d := d || jsonb_build_object('doneAt', t, 'doneOn', to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'),
                                 'doneBy', (select name from public.profiles where id = auth.uid()));
  else
    d := d - 'doneAt' - 'doneOn' - 'doneBy';
  end if;
  if p_status in ('done','blocked') then   -- the clock stops when the work does
    update public.tech_time set ended_at = now() where user_id = auth.uid() and task_id = p_task and ended_at is null;
  end if;
  update public.org_items set data = d where kind = 'ttask' and key = p_task;
  insert into public.tech_activity (user_id, action, task_id, detail)
    values (auth.uid(), 'status', p_task, case when p_status = 'blocked' then 'blocked: ' || why else p_status end);
end $$;
revoke all on function public.tech_set_status(text, text, text) from public, anon;
grant execute on function public.tech_set_status(text, text, text) to authenticated, service_role;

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
        'due', m.data->>'due', 'reason', m.data->>'blockedReason', 'pri', m.data->>'pri', 'projectId', m.data->>'projectId',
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
    'blocked', (select count(*) from tasks t where t.data->>'status' <> 'done' and (t.data->>'status' = 'blocked' or exists (
        select 1 from public.org_items o where o.kind = 'ttask' and o.key in (select public.tech_deps(t.data)) and o.data->>'status' <> 'done'))),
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

-- ---------- two rooms: 'company' (everyone except Tech Members) and 'tech' (Tech Members and team leads) ----------
create function public.is_tech_space() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'Active' and p.client_id is null
                 and p.role in ('Tech Member','Super Admin','Founder / Director','Project Manager'))
$$;
create function public.is_company_space() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'Active' and p.client_id is null
                 and p.role <> 'Tech Member')
$$;
create function public.in_space(p_space text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_space when 'tech' then public.is_tech_space() when 'company' then public.is_company_space() else false end
$$;
-- names for tagging: only people who are in the same room
create function public.team_people(p_space text) returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name from public.profiles p
  where public.in_space(p_space) and p.client_id is null and p.status in ('Active','Invited')
    and case p_space when 'tech' then p.role in ('Tech Member','Super Admin','Founder / Director','Project Manager')
                     else p.role <> 'Tech Member' end
  order by p.name
$$;
revoke all on function public.is_tech_space(), public.is_company_space(), public.in_space(text), public.team_people(text) from public, anon;
grant execute on function public.is_tech_space(), public.is_company_space(), public.in_space(text), public.team_people(text) to authenticated, service_role;

do $$ declare t text; begin
  foreach t in array array['ideas','hub_items','chat_messages'] loop
    execute format('alter table public.%I add column space text not null default ''company'' check (space in (''company'',''tech''))', t);
    execute format('grant insert (space) on public.%I to authenticated', t);
    execute format('drop policy %I on public.%I', t || '_select', t);
    execute format('drop policy %I on public.%I', t || '_insert', t);
    execute format('drop policy %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.in_space(space))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.in_space(space))', t || '_insert', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.in_space(space) and (by_id = auth.uid() or public.is_super_admin()))', t || '_delete', t);
  end loop;
  -- votes and comments follow their idea (the ideas policy applies inside the sub-query)
  foreach t in array array['idea_votes','idea_comments'] loop
    execute format('drop policy %I on public.%I', t || '_select', t);
    execute format('drop policy %I on public.%I', t || '_insert', t);
    execute format('drop policy %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.ideas i where i.id = idea_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (exists (select 1 from public.ideas i where i.id = idea_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for delete to authenticated using (exists (select 1 from public.ideas i where i.id = idea_id) and (by_id = auth.uid() or public.is_super_admin()))', t || '_delete', t);
  end loop;
end $$;
-- a Learning Hub file is readable by whoever can see the hub item (or uploaded it)
drop policy "client-files team space read" on storage.objects;
create policy "client-files team space read" on storage.objects for select to authenticated using (
  bucket_id = 'client-files' and (
    (public.file_folder(name) = '_hub' and public.is_team() and (name like '\_hub/' || auth.uid() || '/%'
       or exists (select 1 from public.hub_items h where h.path = name)))
    or public.ladder_has(name)));

-- ---------- Project Lab ----------
create table public.tech_skills (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  skills  text not null check (length(btrim(skills)) between 1 and 200)
);
create table public.tech_lab (
  id         bigint generated always as identity primary key,
  project_id text not null,
  name       text not null,
  file_name  text not null default '',
  by_id      uuid not null,
  by_name    text not null,
  at         timestamptz not null default now(),
  task_ids   jsonb not null default '[]'
);
alter table public.tech_skills enable row level security;
alter table public.tech_lab    enable row level security;
revoke all on public.tech_skills, public.tech_lab from anon, authenticated;
grant select, insert, update, delete on public.tech_skills to authenticated;
grant select on public.tech_lab to authenticated;
grant all on public.tech_skills, public.tech_lab to service_role;
create policy tech_skills_all on public.tech_skills for all to authenticated using (public.is_team_lead()) with check (public.is_team_lead());
create policy tech_lab_select on public.tech_lab for select to authenticated using (public.is_tech_space());

-- who can be given work: a login with skills written down, whose name is unique (tasks are matched by name)
create function public.lab_roster() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'skills', s.skills, 'open_tasks',
      (select count(*) from public.org_items o where o.kind = 'ttask' and o.data->>'status' <> 'done'
         and lower(btrim(o.data->>'who')) = lower(btrim(p.name)))) order by p.name), '[]'::jsonb)
  from public.tech_skills s join public.profiles p on p.id = s.user_id
  where p.client_id is null and p.status in ('Active','Invited')
    and not exists (select 1 from public.profiles x where x.id <> p.id and x.client_id is null and lower(btrim(x.name)) = lower(btrim(p.name)))
$$;

-- creates the project and its tasks in one go. Each task may only depend on tasks listed before it, so no circles.
create function public.lab_create(p_user uuid, p_name text, p_file text, p_tasks jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me public.profiles; pid text; tid text; t jsonb; ids text[] := '{}'; deps jsonb; who text; due text; i int := 0;
        today text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'); made jsonb := '[]';
begin
  select * into me from public.profiles where id = p_user and status = 'Active' and client_id is null
     and role in ('Tech Member','Super Admin','Founder / Director','Project Manager');
  if me.id is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Give the project a name' using errcode = '22023'; end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) not between 1 and 60 then raise exception 'No tasks to add' using errcode = '22023'; end if;
  pid := 'TP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.org_items (kind, key, data, updated_by) values ('tproject', pid, jsonb_build_object(
    'id', pid, 'name', left(btrim(p_name), 120), 'code', '', 'biz', 'GoXL Tech', 'status', 'Active', 'by', me.name, 'created', today,
    'notes', case when coalesce(p_file, '') = '' then 'From Project Lab' else 'From ' || left(p_file, 200) end), me.id);
  for t in select value from jsonb_array_elements(p_tasks) loop
    tid := 'TT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    select x.value->>'name' into who from jsonb_array_elements(public.lab_roster()) x
      where lower(x.value->>'name') = lower(btrim(t->>'who'));
    due := t->>'due';
    if due is null or due !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' then due := ''; end if;
    select coalesce(jsonb_agg(distinct ids[n + 1]), '[]'::jsonb) into deps
      from (select value::int as n from jsonb_array_elements_text(case when jsonb_typeof(t->'deps') = 'array' then t->'deps' else '[]'::jsonb end)
             where value ~ '^\d{1,3}$') q where n < i;
    insert into public.org_items (kind, key, data, updated_by) values ('ttask', tid, jsonb_build_object(
      'id', tid, 'title', left(btrim(coalesce(t->>'title', 'Task')), 200), 'notes', left(coalesce(t->>'notes', ''), 1000),
      'who', coalesce(who, ''), 'due', due, 'status', 'todo', 'created', today, 'by', me.name, 'deps', deps,
      'pri', case when t->>'pri' in ('High','Medium','Low') then t->>'pri' else 'Medium' end,
      'projectId', pid, 'project', left(btrim(p_name), 120)), me.id);
    ids := ids || tid; i := i + 1;
    made := made || jsonb_build_object('title', left(btrim(coalesce(t->>'title', 'Task')), 200), 'who', coalesce(who, ''), 'due', due);
  end loop;
  insert into public.tech_lab (project_id, name, file_name, by_id, by_name, task_ids)
    values (pid, left(btrim(p_name), 120), left(coalesce(p_file, ''), 200), me.id, me.name, to_jsonb(ids));
  return jsonb_build_object('project_id', pid, 'tasks', made);
end $$;

-- leads can take a split back: removes its tasks that nobody has started, and the project if nothing is left
create function public.lab_undo(p_id bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare r public.tech_lab; n int;
begin
  if not public.is_team_lead() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into r from public.tech_lab where id = p_id;
  if r.id is null then raise exception 'Not found' using errcode = '22023'; end if;
  delete from public.org_items where kind = 'ttask' and data->>'status' = 'todo'
     and key in (select jsonb_array_elements_text(r.task_ids));
  get diagnostics n = row_count;
  if not exists (select 1 from public.org_items where kind = 'ttask' and data->>'projectId' = r.project_id) then
    delete from public.org_items where kind = 'tproject' and key = r.project_id;
    delete from public.tech_lab where id = p_id;
  end if;
  return n;
end $$;
revoke all on function public.lab_roster(), public.lab_create(uuid, text, text, jsonb), public.lab_undo(bigint) from public, anon, authenticated;
grant execute on function public.lab_roster(), public.lab_create(uuid, text, text, jsonb) to service_role;
grant execute on function public.lab_undo(bigint) to authenticated;

insert into public.tech_skills (user_id, skills)
select id, case email when 'ayushgoxl@gmail.com' then 'AI and LLM lead'
                      when 'pranjalgoxl@gmail.com' then 'AWS cloud expert'
                      when 'savitri.goxl@gmail.com' then 'AWS cloud expert'
                      else 'Research and QA' end
from public.profiles where email in ('ayushgoxl@gmail.com','pranjalgoxl@gmail.com','savitri.goxl@gmail.com','aarya.goxl@gmail.com');
