-- Booked events and important dates, shown in the app's calendar. Each is tagged GoXL Tech ('tech') or
-- Consulting ('company'); Tech Members can read and book only 'tech'. Also: a Tech Member's own hours this week.
create table public.calendar_bookings (
  id      bigint generated always as identity primary key,
  title   text not null check (length(btrim(title)) between 1 and 200),
  date    date not null,
  time    text not null default '' check (time = '' or time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  type    text not null default 'Event' check (type in ('Event','Meeting','Deadline','Important date')),
  space   text not null check (space in ('company','tech')),
  notes   text not null default '' check (length(notes) <= 1000),
  -- a meeting with the founder: private to the person who asked and the founder, who accepts or declines it
  with_founder boolean not null default false,
  status  text not null default 'booked' check (status in ('booked','requested','accepted','declined')),
  by_id   uuid not null,
  by_name text not null,
  at      timestamptz not null default now()
);
create index calendar_bookings_date on public.calendar_bookings (date);
alter table public.calendar_bookings enable row level security;
revoke all on public.calendar_bookings from anon, authenticated;
grant select, delete on public.calendar_bookings to authenticated;
grant insert (title, date, time, type, space, notes, with_founder) on public.calendar_bookings to authenticated;
grant update (status) on public.calendar_bookings to authenticated;
grant all on public.calendar_bookings to service_role;
create function public.is_founder() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'Active'
                 and p.client_id is null and p.role in ('Super Admin','Founder / Director'))
$$;
revoke all on function public.is_founder() from public, anon;
grant execute on function public.is_founder() to authenticated, service_role;

create policy calendar_bookings_select on public.calendar_bookings for select to authenticated
  using (public.in_space(space) and (not with_founder or by_id = auth.uid() or public.is_founder()));
create policy calendar_bookings_insert on public.calendar_bookings for insert to authenticated with check (public.in_space(space));
create policy calendar_bookings_answer on public.calendar_bookings for update to authenticated
  using (with_founder and public.is_founder()) with check (status in ('accepted','declined'));
create policy calendar_bookings_delete on public.calendar_bookings for delete to authenticated
  using (public.in_space(space) and (by_id = auth.uid() or public.is_founder() or (not with_founder and public.is_team_lead())));
create trigger calendar_bookings_stamp before insert on public.calendar_bookings for each row execute function public.team_stamp();

create function public.calendar_request_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.status := case when new.with_founder and not public.is_founder() then 'requested' else 'booked' end;
  return new;
end $$;
revoke all on function public.calendar_request_status() from public, anon, authenticated;
create trigger calendar_bookings_status before insert on public.calendar_bookings for each row execute function public.calendar_request_status();

create function public.tech_my_hours() returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(round((sum(extract(epoch from coalesce(ended_at, now()) - greatest(started_at, now() - interval '7 days'))) / 3600)::numeric, 1), 0)
  from public.tech_time where user_id = auth.uid() and coalesce(ended_at, now()) > now() - interval '7 days' and public.is_tech_member()
$$;
revoke all on function public.tech_my_hours() from public, anon;
grant execute on function public.tech_my_hours() to authenticated, service_role;
