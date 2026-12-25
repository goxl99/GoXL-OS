-- Replies and suggestions on a document sent for review. Whoever can see the document can read and add them.
create table public.tech_doc_comments (
  id      bigint generated always as identity primary key,
  doc_id  bigint not null references public.tech_docs(id) on delete cascade,
  body    text not null check (length(btrim(body)) between 1 and 2000),
  by_id   uuid not null,
  by_name text not null,
  at      timestamptz not null default now()
);
create index tech_doc_comments_doc on public.tech_doc_comments (doc_id);
alter table public.tech_doc_comments enable row level security;
revoke all on public.tech_doc_comments from anon, authenticated;
grant select, delete on public.tech_doc_comments to authenticated;
grant insert (doc_id, body) on public.tech_doc_comments to authenticated;
grant all on public.tech_doc_comments to service_role;
-- the lookup in tech_docs runs under that table's own row rules, so it only finds documents the person can see
create policy tech_doc_comments_select on public.tech_doc_comments for select to authenticated using (
  exists (select 1 from public.tech_docs d where d.id = doc_id));
create policy tech_doc_comments_insert on public.tech_doc_comments for insert to authenticated with check (
  exists (select 1 from public.tech_docs d where d.id = doc_id));
create policy tech_doc_comments_delete on public.tech_doc_comments for delete to authenticated using (
  by_id = auth.uid() and exists (select 1 from public.tech_docs d where d.id = doc_id));
create trigger tech_doc_comments_stamp before insert on public.tech_doc_comments for each row execute function public.team_stamp();
