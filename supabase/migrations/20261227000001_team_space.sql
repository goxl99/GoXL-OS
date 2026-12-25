-- Team Space: Growth Ladder, Idea Lab, Learning Hub, Team Chat. For every active team login (including Tech Member), never clients.
create or replace function public.is_team() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'Active' and p.client_id is null)
$$;
revoke all on function public.is_team() from public, anon;
grant execute on function public.is_team() to authenticated, service_role;

create table public.ladder_steps (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  title     text not null check (length(btrim(title)) between 1 and 200),
  type      text not null default 'book' check (type in ('book','document','video')),
  url       text not null default '' check (url = '' or url ~* '^https?://'),
  path      text not null default '',
  note      text not null default '' check (length(note) <= 2000),
  status    text not null default 'todo' check (status in ('todo','progress','done')),
  takeaway  text not null default '' check (length(takeaway) <= 2000),
  at        timestamptz not null default now()
);
create table public.ideas (
  id      bigint generated always as identity primary key,
  title   text not null check (length(btrim(title)) between 1 and 200),
  body    text not null default '' check (length(body) <= 4000),
  status  text not null default 'New' check (status in ('New','Exploring','Building','Parked')),
  by_id   uuid not null, by_name text not null, at timestamptz not null default now()
);
create table public.idea_votes (
  idea_id bigint not null references public.ideas(id) on delete cascade,
  by_id   uuid not null, by_name text not null, at timestamptz not null default now(),
  primary key (idea_id, by_id)
);
create table public.idea_comments (
  id      bigint generated always as identity primary key,
  idea_id bigint not null references public.ideas(id) on delete cascade,
  body    text not null check (length(btrim(body)) between 1 and 2000),
  by_id   uuid not null, by_name text not null, at timestamptz not null default now()
);
create table public.hub_items (
  id      bigint generated always as identity primary key,
  title   text not null check (length(btrim(title)) between 1 and 200),
  topic   text not null default '' check (length(topic) <= 60),
  url     text not null default '' check (url = '' or url ~* '^https?://'),
  path    text not null default '',
  note    text not null default '' check (length(note) <= 2000),
  by_id   uuid not null, by_name text not null, at timestamptz not null default now()
);
create table public.chat_messages (
  id      bigint generated always as identity primary key,
  body    text not null check (length(btrim(body)) between 1 and 2000),
  by_id   uuid not null, by_name text not null, at timestamptz not null default now()
);

-- Who wrote it and when is stamped by the server, so nobody can post under another name.
create or replace function public.team_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select p.id, p.name into new.by_id, new.by_name from public.profiles p where p.id = auth.uid();
  new.at := now();
  return new;
end $$;
revoke all on function public.team_stamp() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['ideas','idea_votes','idea_comments','hub_items','chat_messages'] loop
    execute format('create trigger %I before insert on public.%I for each row execute function public.team_stamp()', t || '_stamp', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_team())', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_team())', t || '_insert', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_team() and (by_id = auth.uid() or public.is_super_admin()))', t || '_delete', t);
  end loop;
end $$;
grant insert (title, body) on public.ideas to authenticated;
grant insert (idea_id) on public.idea_votes to authenticated;
grant insert (idea_id, body) on public.idea_comments to authenticated;
grant insert (title, topic, url, path, note) on public.hub_items to authenticated;
grant insert (body) on public.chat_messages to authenticated;
grant update (status) on public.ideas to authenticated;
create policy ideas_update on public.ideas for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

alter table public.ladder_steps enable row level security;
revoke all on public.ladder_steps from anon, authenticated;
grant select, delete on public.ladder_steps to authenticated;
grant insert (user_id, title, type, url, path, note) on public.ladder_steps to authenticated;
grant all on public.ladder_steps to service_role;
create policy ladder_select on public.ladder_steps for select to authenticated using (public.is_super_admin() or (public.is_team() and user_id = auth.uid()));
create policy ladder_insert on public.ladder_steps for insert to authenticated with check (public.is_super_admin());
create policy ladder_delete on public.ladder_steps for delete to authenticated using (public.is_super_admin());

create or replace function public.ladder_mark(p_id bigint, p_status text, p_takeaway text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.ladder_steps set status = p_status, takeaway = coalesce(p_takeaway, takeaway)
   where id = p_id and user_id = auth.uid() and public.is_team();
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
end $$;
revoke all on function public.ladder_mark(bigint, text, text) from public, anon;
grant execute on function public.ladder_mark(bigint, text, text) to authenticated;

-- ---------- files: _hub/<my id>/... for the whole team, _ladder/... for the person it was sent to ----------
create or replace function public.ladder_has(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_team() and exists (select 1 from public.ladder_steps where user_id = auth.uid() and path = p_name)
$$;
revoke all on function public.ladder_has(text) from public, anon;
grant execute on function public.ladder_has(text) to authenticated;
create policy "client-files team space read" on storage.objects for select to authenticated using (
  bucket_id = 'client-files' and ((public.file_folder(name) = '_hub' and public.is_team()) or public.ladder_has(name)));
create policy "client-files hub insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'client-files' and public.is_team() and name like '\_hub/' || auth.uid() || '/%');

drop policy if exists "client-files staff read" on storage.objects;
create policy "client-files staff read" on storage.objects for select to authenticated using (
  bucket_id = 'client-files' and (
    case public.file_folder(name)
      when '_org'    then public.can_read('bills') or public.can_read('expenses')
      when '_sales'  then public.can_read('proposals') or public.can_read('contracts') or public.can_read('crm')
      when '_tech'   then public.is_team_lead()
      when '_ladder' then public.is_super_admin()
      when '_hub'    then false
      else public.can_read('documents') or public.can_read('tasks') or public.can_read('clients')
    end));
drop policy if exists "client-files staff insert" on storage.objects;
create policy "client-files staff insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'client-files' and (
    case public.file_folder(name)
      when '_org'    then public.can_write('bills') or public.can_write('expenses')
      when '_sales'  then public.can_write('proposals') or public.can_write('contracts') or public.can_write('crm')
      when '_tech'   then false
      when '_ladder' then public.is_super_admin()
      when '_hub'    then false
      else public.can_write('documents') or public.can_write('tasks') or public.can_write('clients')
    end));
