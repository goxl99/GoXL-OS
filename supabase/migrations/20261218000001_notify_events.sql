-- Emails for more of what happens to tasks and documents.
-- New events on top of created / updated:
--   edited  a task's details changed (title, description, due date, who, priority, owner, answer, new files or evidence)
--   shared  a document became visible to the client
--   review  a review was asked for, approved, or sent back with changes (documents)
--   check   GoXL approved or commented on a client's file (documents, and files a client attached to a task)
-- `msg` carries the note or comment that goes with the email (what to check, what to change). It is a short text typed
-- by a person in the app, never file contents.

alter table public.notification_queue add column if not exists msg text;
alter table public.notification_queue drop constraint if exists notification_queue_event_check;
alter table public.notification_queue add constraint notification_queue_event_check
  check (event in ('created','updated','edited','shared','review','check'));

create or replace function public.queue_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ev text; ttl text; vis boolean; qid bigint; u text; s text; st text; m text; ch text[];
begin
  begin
    if new.kind not in ('task','doc','invoice','meeting') then return new; end if;
    -- a past invoice recorded after the fact is bookkeeping: nobody is emailed about it
    if new.kind = 'invoice' and coalesce(new.data->>'past', '') = 'true' then return new; end if;

    ttl := left(coalesce(new.data->>'title', new.data->>'name', new.data->>'t', new.key), 200);
    st := new.data->>'status';

    if tg_op = 'INSERT' then
      ev := 'created';
      if new.kind = 'doc' then st := new.data->'review'->>'status'; m := new.data->'review'->>'note'; end if;
    elsif new.kind = 'doc' then
      if (old.data->'review'->>'status') is distinct from (new.data->'review'->>'status')
         and new.data->'review'->>'status' is not null then
        -- asked (Pending, with the note), approved, or changes requested (with the comment)
        ev := 'review'; st := new.data->'review'->>'status';
        m := case when st = 'Pending' then new.data->'review'->>'note' else new.data->'review'->>'comment' end;
      elsif (old.data->'gxCheck'->>'status') is distinct from (new.data->'gxCheck'->>'status')
            and new.data->'gxCheck'->>'status' in ('Reviewed','Query') then
        ev := 'check'; st := new.data->'gxCheck'->>'status'; m := new.data->'gxCheck'->>'note';
      elsif coalesce(old.data->>'shared','') <> 'true' and coalesce(new.data->>'shared','') = 'true' then
        ev := 'shared'; st := null;
      else
        return new;
      end if;
    elsif new.kind = 'task' then
      if (old.data->>'status') is distinct from (new.data->>'status')
         or coalesce(jsonb_array_length(new.data->'comments'), 0) > coalesce(jsonb_array_length(old.data->'comments'), 0) then
        ev := 'updated';
      elsif (old.data->'evCheck'->>'status') is distinct from (new.data->'evCheck'->>'status')
            and new.data->'evCheck'->>'status' in ('Reviewed','Query') then
        ev := 'check'; st := new.data->'evCheck'->>'status'; m := new.data->'evCheck'->>'note';
        ttl := left(coalesce(new.data->>'evidence', ttl), 200);
      else
        -- details of GoXL's own internal tasks are not mailed to anyone; only tasks that are, or were, the client's
        if coalesce(new.data->>'owner','') <> 'Client' and coalesce(old.data->>'owner','') <> 'Client' then return new; end if;
        select array_agg(x.label order by x.ord) into ch from (values
          (1, 'title',    'title'),
          (2, 'desc',     'description'),
          (3, 'due',      'due date'),
          (4, 'who',      'who it is with'),
          (5, 'priority', 'priority'),
          (6, 'owner',    'owner'),
          (7, 'answer',   'answer'),
          (8, 'evidence', 'uploaded file')
        ) as x(ord, k, label)
        where (old.data->x.k) is distinct from (new.data->x.k);
        if coalesce(jsonb_array_length(new.data->'files'), 0) > coalesce(jsonb_array_length(old.data->'files'), 0) then
          ch := coalesce(ch, array[]::text[]) || array['new document attached'];
        end if;
        if ch is null or array_length(ch, 1) is null then return new; end if;
        ev := 'edited'; m := 'Changed: ' || array_to_string(ch, ', ');
      end if;
    else
      -- invoices and meetings: a status change, as before
      if (old.data->>'status') is not distinct from (new.data->>'status') then return new; end if;
      ev := 'updated';
    end if;

    -- at most one email per item and event every 10 minutes (a review or check outcome counts separately, so an approval
    -- right after a comment is not swallowed)
    if exists (select 1 from public.notification_queue q
               where q.client_id = new.client_id and q.kind = new.kind and q.key = new.key and q.event = ev
                 and (ev not in ('review','check') or q.status is not distinct from st)
                 and q.created_at > now() - interval '10 minutes') then return new; end if;

    vis := case new.kind when 'task' then new.data->>'owner' = 'Client'
                         when 'doc'  then new.data->>'shared' = 'true'
                         else true end;
    insert into public.notification_queue (client_id, kind, key, event, actor, title, status, client_visible, msg)
    values (new.client_id, new.kind, new.key, ev, auth.uid(), ttl, st, vis, nullif(left(btrim(coalesce(m, '')), 500), ''))
    returning id into qid;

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
