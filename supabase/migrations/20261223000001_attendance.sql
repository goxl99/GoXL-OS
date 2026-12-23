-- Team attendance and daily work update: one row per staff member per day (India date).
-- Times are stamped by the server. Nobody can insert, edit or delete rows directly; staff go through the functions below.
-- Each person reads their own rows; Super Admin, Founder / Director and Project Manager read everyone's.
create table public.attendance (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  day        date not null,
  check_in   timestamptz not null default now(),
  check_out  timestamptz,
  note       text not null default '' check (length(note) <= 4000),
  files      jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array' and pg_column_size(files) < 20000),
  primary key (user_id, day)
);
create index attendance_day_idx on public.attendance (day);
alter table public.attendance enable row level security;

create policy attendance_select on public.attendance for select to authenticated using (
  public.is_active_staff() and (user_id = auth.uid() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role in ('Super Admin','Founder / Director','Project Manager'))));

revoke all on public.attendance from anon, authenticated;
grant select on public.attendance to authenticated;
grant all on public.attendance to service_role;

-- p_out: true marks the person as left, false clears it. p_note / p_files: null keeps what is there.
create or replace function public.attendance_save(p_note text default null, p_files jsonb default null, p_out boolean default null)
returns public.attendance language plpgsql security definer set search_path = '' as $$
declare r public.attendance; d date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_active_staff() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.attendance (user_id, day) values (auth.uid(), d) on conflict (user_id, day) do nothing;
  update public.attendance set
    note      = coalesce(p_note, note),
    files     = coalesce(p_files, files),
    check_out = case when p_out is true then now() when p_out is false then null else check_out end
  where user_id = auth.uid() and day = d
  returning * into r;
  return r;
end $$;
revoke all on function public.attendance_save(text, jsonb, boolean) from public, anon;
grant execute on function public.attendance_save(text, jsonb, boolean) to authenticated;
