-- 1) Documents a lead sends to the GoXL Tech team (or one person) for review, with each person's answer.
-- 2) View-only GoXL Tech leads for a Tech Member who has been given the 'leads' grant.
create table public.tech_docs (
  id      bigint generated always as identity primary key,
  path    text not null unique check (path like '\_tech/review/%'),
  name    text not null check (length(name) between 1 and 200),
  note    text not null default '' check (length(note) <= 1000),
  to_user uuid references public.profiles(id) on delete cascade,     -- null: everyone on GoXL Tech
  by_id   uuid not null,
  by_name text not null,
  at      timestamptz not null default now()
);
create table public.tech_doc_replies (
  doc_id  bigint not null references public.tech_docs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  ok      boolean not null,
  comment text not null default '' check (length(comment) <= 2000),
  at      timestamptz not null default now(),
  primary key (doc_id, user_id)
);
alter table public.tech_docs enable row level security;
alter table public.tech_doc_replies enable row level security;
revoke all on public.tech_docs, public.tech_doc_replies from anon, authenticated;
grant select, delete on public.tech_docs to authenticated;
grant insert (path, name, note, to_user) on public.tech_docs to authenticated;
grant select on public.tech_doc_replies to authenticated;
grant all on public.tech_docs, public.tech_doc_replies to service_role;
create policy tech_docs_select on public.tech_docs for select to authenticated using (
  public.is_team_lead() or (public.is_tech_member() and (to_user is null or to_user = auth.uid())));
create policy tech_docs_insert on public.tech_docs for insert to authenticated with check (public.is_team_lead());
create policy tech_docs_delete on public.tech_docs for delete to authenticated using (public.is_team_lead());
create policy tech_doc_replies_select on public.tech_doc_replies for select to authenticated using (
  public.is_team_lead() or user_id = auth.uid());
create trigger tech_docs_stamp before insert on public.tech_docs for each row execute function public.team_stamp();

create function public.tech_doc_reply(p_doc bigint, p_ok boolean, p_comment text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_tech_space() or not exists (select 1 from public.tech_docs d where d.id = p_doc
       and d.by_id <> auth.uid() and (d.to_user = auth.uid() or d.to_user is null))
  then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.tech_doc_replies (doc_id, user_id, ok, comment) values (p_doc, auth.uid(), p_ok, coalesce(p_comment, ''))
  on conflict (doc_id, user_id) do update set ok = excluded.ok, comment = excluded.comment, at = now();
end $$;
revoke all on function public.tech_doc_reply(bigint, boolean, text) from public, anon;
grant execute on function public.tech_doc_reply(bigint, boolean, text) to authenticated, service_role;

-- may this Tech Member open the file? (security definer: the storage policy must not depend on table policies)
create function public.tech_doc_for_me(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_tech_member() and exists (select 1 from public.tech_docs where path = p_name and (to_user is null or to_user = auth.uid()))
$$;
revoke all on function public.tech_doc_for_me(text) from public, anon;
grant execute on function public.tech_doc_for_me(text) to authenticated, service_role;
create policy "client-files tech review read" on storage.objects for select to authenticated using (
  bucket_id = 'client-files' and public.tech_doc_for_me(name));
create policy "client-files tech review insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'client-files' and public.is_team_lead() and name like '\_tech/review/%');

alter table public.tech_grants drop constraint tech_grants_type_check;
alter table public.tech_grants add constraint tech_grants_type_check check (type in ('project','doc','dash','leads'));

-- null when the person has not been given access
create function public.tech_leads() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_tech_member() and exists (select 1 from public.tech_grants g where g.user_id = auth.uid() and g.type = 'leads')
  then coalesce((select jsonb_agg(jsonb_build_object('company', o.data->>'company', 'city', o.data->>'city', 'founder', o.data->>'founder',
         'stage', o.data->>'stage', 'owner', o.data->>'owner', 'next', o.data->>'next', 'notes', o.data->>'notes') order by o.data->>'company')
       from public.org_items o where o.kind = 'lead' and o.data->>'biz' = 'GoXL Tech'), '[]'::jsonb) end
$$;
revoke all on function public.tech_leads() from public, anon;
grant execute on function public.tech_leads() to authenticated, service_role;
