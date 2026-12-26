-- Announcements: GoXL posts once and every active login (team, Tech Members, clients) sees it.
create table public.announcements (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(btrim(title)) between 1 and 120),
  body       text not null default '' check (char_length(body) <= 600),
  link       text not null default '' check (link in ('', 'vision/')),
  starts_on  date not null default ((now() at time zone 'Asia/Kolkata')::date),
  ends_on    date,
  stopped    boolean not null default false,
  emailed_at timestamptz,
  emailed_to int,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint announcements_dates check (ends_on is null or ends_on >= starts_on)
);
alter table public.announcements enable row level security;
revoke all on public.announcements from anon, authenticated;
-- history is kept: nothing is deleted from the app, an announcement is only stopped
grant select on public.announcements to authenticated;
grant insert (title, body, link, starts_on, ends_on) on public.announcements to authenticated;
grant update (stopped) on public.announcements to authenticated;
grant all on public.announcements to service_role;
create policy announcements_read on public.announcements for select to authenticated
  using (public.has_active_login() and (public.is_super_admin() or (not stopped and starts_on <= (now() at time zone 'Asia/Kolkata')::date)));
create policy announcements_post on public.announcements for insert to authenticated with check (public.is_super_admin());
create policy announcements_stop on public.announcements for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

insert into public.announcements (title, body, link) values
  ('New: your Vision Board is ready', 'Put your year on one board. Pick your pictures, add your goals, choose your colours and download it.', 'vision/');
