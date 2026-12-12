-- Past invoices (added with "Add past invoice") never trigger notification emails.
create or replace function public.queue_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ev text; ttl text; vis boolean; qid bigint; u text; s text;
begin
  begin
    if new.kind not in ('task','doc','invoice','meeting') then return new; end if;
    -- a past invoice recorded after the fact is bookkeeping: nobody is emailed about it
    if new.kind = 'invoice' and coalesce(new.data->>'past', '') = 'true' then return new; end if;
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
