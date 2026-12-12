-- Meeting flow for client logins:
--  * a client can REQUEST a meeting (a meeting record with status 'Requested', from the client) and sees their own
--    requested / scheduled / declined / cancelled / approved meetings (never another client's);
--  * a client can add to a COMPLETED or planned session: confirm decisions, add decisions of their own, and give feedback.
--    Nothing else on a session can be changed by a client.

drop policy if exists client_items_select on public.client_items;
drop policy if exists client_items_insert on public.client_items;
drop policy if exists client_items_update on public.client_items;

create policy client_items_select on public.client_items for select to authenticated
using (
  kind = any (((select public.readable_kinds()))::text[])
  or (
    client_id = (select public.my_client_id())
    and (
      kind in ('task','support')
      or (kind = 'meeting' and data->>'status' in ('Requested','Scheduled','Approved','Declined','Cancelled'))
      or (kind = 'invoice' and nullif(data->>'date','') is not null)
      or (kind = 'doc'     and coalesce((data->>'shared')::boolean, true))
      or (kind = 'session' and data->>'status' in ('Completed','Planned'))
    )
  )
);
create policy client_items_insert on public.client_items for insert to authenticated
with check (
  kind = any (((select public.writable_kinds()))::text[])
  or ((select public.is_active_staff()) and public.is_append_kind(kind))
  or (client_id = (select public.my_client_id()) and kind in ('doc','support','meeting'))
);
create policy client_items_update on public.client_items for update to authenticated
using (
  kind = any (((select public.writable_kinds()))::text[])
  or (client_id = (select public.my_client_id()) and kind in ('task','support','session'))
)
with check (
  kind = any (((select public.writable_kinds()))::text[])
  or (client_id = (select public.my_client_id()) and kind in ('task','support','session'))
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
  else
    raise exception 'Clients cannot change % records', new.kind using errcode = '42501';
  end if;
  return new;
end $$;
