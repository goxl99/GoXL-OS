-- Document review and approval.
-- GoXL can ask a client to review a shared document; the client approves it or asks for changes (with a comment).
-- The request lives on the document as data.review = {status: Pending | Approved | Changes requested, ask, askBy, note, at, by, comment}.
-- GoXL side: a document a client uploads carries data.gxCheck = {status: Pending | Reviewed, by, at, note}; only staff can set Reviewed.
-- 1. a portal login may update a shared document, but only to decide a Pending review (guard below)
-- 2. a changed review status queues the usual email (asked, approved, changes requested)

drop policy if exists client_items_update on public.client_items;
create policy client_items_update on public.client_items for update to authenticated
using (
  kind = any (((select public.writable_kinds()))::text[])
  or (client_id = (select public.my_client_id()) and kind in ('task','support','session','doc'))
)
with check (
  kind = any (((select public.writable_kinds()))::text[])
  or (client_id = (select public.my_client_id()) and kind in ('task','support','session','doc'))
);

create or replace function public.portal_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  cid text := public.my_client_id();
  task_keys text[] := array['status','answer','evidence','evidencePath','comments','files','doneOn'];
  sess_keys text[] := array['decisions','fb'];
  od jsonb; nd jsonb; i int;
begin
  if cid is null then return new; end if;
  if new.client_id <> cid then
    raise exception 'Not your workspace' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.kind = 'doc' and coalesce((new.data->>'shared')::boolean, false) then
      if new.data ? 'review' or coalesce(new.data->'gxCheck'->>'status', 'Pending') <> 'Pending' then
        raise exception 'A client upload cannot carry a review or a GoXL check' using errcode = '42501';
      end if;
      return new;
    elsif new.kind = 'support' and new.data->>'from' = 'client' then
      return new;
    elsif new.kind = 'meeting' and new.data->>'status' = 'Requested' and new.data->>'from' = 'client' then
      return new;
    end if;
    raise exception 'Clients cannot add % records', new.kind using errcode = '42501';
  end if;

  if new.kind <> old.kind or new.key <> old.key or new.client_id <> old.client_id then
    raise exception 'Record identity cannot change' using errcode = '42501';
  end if;

  if new.kind = 'support' then
    if (new.data - 'seenC') is distinct from (old.data - 'seenC') then
      raise exception 'Clients can only mark messages as seen' using errcode = '42501';
    end if;
  elsif new.kind = 'task' then
    if old.data->>'owner' is distinct from 'Client' then
      raise exception 'This task belongs to GoXL' using errcode = '42501';
    end if;
    if (new.data - task_keys) is distinct from (old.data - task_keys) then
      raise exception 'Clients can only answer, comment on or complete their own tasks' using errcode = '42501';
    end if;
    if coalesce(new.data->>'status','') not in ('done','progress','review','waiting','week') then
      raise exception 'Invalid task status' using errcode = '42501';
    end if;
    if not (coalesce(new.data->'comments','[]'::jsonb) @> coalesce(old.data->'comments','[]'::jsonb)) then
      raise exception 'Comments cannot be removed' using errcode = '42501';
    end if;
  elsif new.kind = 'session' then
    if old.data->>'status' not in ('Completed','Planned') then
      raise exception 'This session is not open to clients' using errcode = '42501';
    end if;
    if (new.data - sess_keys) is distinct from (old.data - sess_keys) then
      raise exception 'Clients can only confirm decisions, add their own and give feedback' using errcode = '42501';
    end if;
    od := coalesce(old.data->'decisions', '[]'::jsonb);
    nd := coalesce(new.data->'decisions', '[]'::jsonb);
    if jsonb_typeof(nd) <> 'array' or jsonb_array_length(nd) < jsonb_array_length(od) then
      raise exception 'Decisions cannot be removed' using errcode = '42501';
    end if;
    for i in 0 .. jsonb_array_length(od) - 1 loop
      if (nd->i) - 'ack' is distinct from (od->i) - 'ack' then
        raise exception 'Only the confirmation of an existing decision can change' using errcode = '42501';
      end if;
    end loop;
    for i in jsonb_array_length(od) .. jsonb_array_length(nd) - 1 loop
      if coalesce(nd->i->>'by','') <> 'client' or btrim(coalesce(nd->i->>'t','')) = '' then
        raise exception 'A decision added by a client must be marked as the client''s' using errcode = '42501';
      end if;
    end loop;
    if new.data ? 'fb' and jsonb_typeof(new.data->'fb') = 'object'
       and coalesce(new.data->'fb'->>'rating','') not in ('Good','Okay','Bad') then
      raise exception 'Invalid rating' using errcode = '42501';
    end if;
  elsif new.kind = 'doc' then
    -- A client may only record a decision on a review GoXL asked for, on a document that is shared with them.
    if coalesce(old.data->>'shared','') <> 'true' then
      raise exception 'This document is not shared with you' using errcode = '42501';
    end if;
    if (new.data - 'review') is distinct from (old.data - 'review') then
      raise exception 'Clients can only approve a document or ask for changes' using errcode = '42501';
    end if;
    if coalesce(old.data->'review'->>'status','') <> 'Pending' then
      raise exception 'GoXL has not asked you to review this document' using errcode = '42501';
    end if;
    if coalesce(new.data->'review'->>'status','') not in ('Approved','Changes requested') then
      raise exception 'Invalid review decision' using errcode = '42501';
    end if;
    if (new.data->'review') - array['status','comment','at','by'] is distinct from (old.data->'review') - array['status','comment','at','by'] then
      raise exception 'The review request cannot be changed by a client' using errcode = '42501';
    end if;
    if new.data->'review'->>'status' = 'Changes requested' and btrim(coalesce(new.data->'review'->>'comment','')) = '' then
      raise exception 'Say what should change' using errcode = '42501';
    end if;
  else
    raise exception 'Clients cannot change % records', new.kind using errcode = '42501';
  end if;
  return new;
end $$;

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
      if new.kind = 'doc' then
        -- a document only notifies when its review status changes (asked, approved, changes requested)
        if (old.data->'review'->>'status') is not distinct from (new.data->'review'->>'status') then return new; end if;
      elsif not (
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
    values (new.client_id, new.kind, new.key, ev, auth.uid(), ttl, coalesce(new.data->>'status', new.data->'review'->>'status'), vis) returning id into qid;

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
