-- Google Calendar sync. Three kinds of connection: one shared GoXL calendar, each team member's own, and each
-- client's own. Tokens sit in a table that no app login can read (no policies, privileges revoked): only the
-- `gcal` edge function, running as the service role, touches it.
create table public.calendar_connections (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('shared','team','client')),
  user_id       uuid not null references auth.users(id) on delete cascade,
  client_id     text references public.clients(id) on delete cascade,    -- set only for kind = 'client'
  email         text,
  refresh_token text not null,
  created_at    timestamptz not null default now(),
  constraint calendar_conn_client check ((kind = 'client') = (client_id is not null))
);
create unique index calendar_conn_one_shared on public.calendar_connections ((true)) where kind = 'shared';
create unique index calendar_conn_one_per_user on public.calendar_connections (user_id) where kind <> 'shared';

-- which Google event belongs to which meeting, per connection
create table public.calendar_events (
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  client_id     text not null,
  key           text not null,
  event_id      text not null,
  primary key (connection_id, client_id, key)
);

alter table public.calendar_connections enable row level security;
alter table public.calendar_events enable row level security;
revoke all on public.calendar_connections, public.calendar_events from anon, authenticated;

-- Tells the gcal function a meeting changed. Same pattern as queue_notification: it can never block or fail a save,
-- and does nothing until the vault secrets `gcal_url` and `notify_secret` exist.
create or replace function public.queue_calendar_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.client_items; op text; u text; s text;
begin
  begin
    r := case when tg_op = 'DELETE' then old else new end;
    if r.kind <> 'meeting' then return r; end if;
    if tg_op = 'UPDATE' and not (
         (old.data->>'title')  is distinct from (new.data->>'title')
      or (old.data->>'day')    is distinct from (new.data->>'day')
      or (old.data->>'time')   is distinct from (new.data->>'time')
      or (old.data->>'status') is distinct from (new.data->>'status')
      or (old.data->>'by')     is distinct from (new.data->>'by')) then return r; end if;
    op := case tg_op when 'DELETE' then 'delete' else 'upsert' end;
    begin
      select decrypted_secret into u from vault.decrypted_secrets where name = 'gcal_url';
      select decrypted_secret into s from vault.decrypted_secrets where name = 'notify_secret';
      if u is not null and s is not null then
        perform net.http_post(url := u || '/sync', headers := jsonb_build_object('content-type','application/json','x-notify-secret', s),
                              body := jsonb_build_object('client_id', r.client_id, 'key', r.key, 'op', op));
      end if;
    exception when others then null;
    end;
  exception when others then null;
  end;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function public.queue_calendar_sync() from public, anon, authenticated;

create trigger calendar_sync_client_items after insert or update or delete on public.client_items
  for each row execute function public.queue_calendar_sync();
