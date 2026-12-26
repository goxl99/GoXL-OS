-- Vision Board: one board per login (team, Tech Members, clients, admin). Only the owner can read or change it.
create or replace function public.has_active_login() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'Active')
$$;
revoke all on function public.has_active_login() from public, anon;
grant execute on function public.has_active_login() to authenticated, service_role;

create table public.vision_boards (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  data       jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 6000000),
  updated_at timestamptz not null default now()
);
alter table public.vision_boards enable row level security;
revoke all on public.vision_boards from anon, authenticated;
grant select, insert, update, delete on public.vision_boards to authenticated;
grant all on public.vision_boards to service_role;
create policy vision_own on public.vision_boards for all to authenticated
  using (user_id = auth.uid() and public.has_active_login())
  with check (user_id = auth.uid() and public.has_active_login());
