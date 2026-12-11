-- Email notifications: a queue of "something happened" rows, filled by a trigger and sent by the `notify` edge function.
-- The trigger can never block or fail a save: every step is wrapped, and it does nothing until the two vault secrets
-- `notify_url` and `notify_secret` exist (see docs/NOTIFICATIONS.md).

do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then null;   -- not available on plain Postgres (tests); the trigger copes without it
end $$;

create table public.notification_queue (
  id             bigint generated always as identity primary key,
  created_at     timestamptz not null default now(),
  client_id      text not null,
  kind           text not null,
  key            text not null,
  event          text not null check (event in ('created','updated')),
  actor          uuid,
  title          text,
  status         text,
  client_visible boolean not null default false,
  state          text not null default 'pending' check (state in ('pending','sent','skipped','failed')),
  detail         text,           -- short reason or error, never the email body
  sent_to        integer not null default 0
);
create index notification_queue_dedupe_idx on public.notification_queue (client_id, kind, key, event, created_at desc);

alter table public.notification_queue enable row level security;   -- no policies: only the service role reads or writes
revoke all on public.notification_queue from anon, authenticated;

create or replace function public.queue_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ev text; ttl text; vis boolean; qid bigint; u text; s text;
begin
  begin
    if new.kind not in ('task','doc','invoice','meeting') then return new; end if;
    if tg_op = 'INSERT' then
      ev := 'created';
    else
      ev := 'updated';
      if new.kind = 'doc' then return new; end if;
      if not (
        (old.data->>'status') is distinct from (new.data->>'status')
        or (new.kind = 'task' and coalesce(jsonb_array_length(new.data->'comments'), 0) > coalesce(jsonb_array_length(old.data->'comments'), 0))
      ) then return new; end if;
    end if;

    -- at most one email per item and event every 10 minutes
    if exists (select 1 from public.notification_queue q
               where q.client_id = new.client_id and q.kind = new.kind and q.key = new.key and q.event = ev
                 and q.created_at > now() - interval '10 minutes') then return new; end if;

    ttl := left(coalesce(new.data->>'title', new.data->>'name', new.data->>'t', new.key), 200);
    vis := case new.kind when 'task' then new.data->>'owner' = 'Client'
                         when 'doc'  then new.data->>'shared' = 'true'
                         else true end;
    insert into public.notification_queue (client_id, kind, key, event, actor, title, status, client_visible)
    values (new.client_id, new.kind, new.key, ev, auth.uid(), ttl, new.data->>'status', vis) returning id into qid;

    -- hand over to the sender; if vault or pg_net are missing or fail, the queued row simply stays pending
    begin
      select decrypted_secret into u from vault.decrypted_secrets where name = 'notify_url';
      select decrypted_secret into s from vault.decrypted_secrets where name = 'notify_secret';
      if u is not null and s is not null then
        perform net.http_post(url := u, headers := jsonb_build_object('content-type','application/json','x-notify-secret', s),
                              body := jsonb_build_object('id', qid));
      end if;
    exception when others then
      null;
    end;
  exception when others then
    null;   -- notifications must never break a save
  end;
  return new;
end $$;

revoke execute on function public.queue_notification() from public, anon, authenticated;

create trigger notify_client_items after insert or update on public.client_items
  for each row execute function public.queue_notification();

-- The notify function checks the shared secret here, so the secret lives only in the vault.
create or replace function public.notify_secret_ok(s text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  return exists (select 1 from vault.decrypted_secrets where name = 'notify_secret' and decrypted_secret = s and s <> '');
end $$;
revoke execute on function public.notify_secret_ok(text) from public, anon, authenticated;
grant execute on function public.notify_secret_ok(text) to service_role;
