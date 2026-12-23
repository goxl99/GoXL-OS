-- Team projects under the two businesses (GoXL Consulting, GoXL Tech). Stored as org_items kind 'tproject'.
-- Anyone who can see Tasks can see them; only Super Admin, Founder / Director and Project Manager can create or change them.
alter table public.org_items drop constraint if exists org_items_kind_check;
alter table public.org_items add constraint org_items_kind_check
  check (kind in ('lead','proposal','contract','team','expense','comm','bill','ttask','cabatch','tproject'));

create or replace function public.item_page(k text) returns text
language sql immutable as $$
  select case k
    when 'task' then 'tasks'   when 'meeting' then 'meetings' when 'invoice' then 'invoices'
    when 'doc' then 'documents' when 'activity' then 'clients' when 'support' then 'support'
    when 'session' then 'meetings'
    when 'lead' then 'crm'     when 'proposal' then 'proposals' when 'contract' then 'contracts'
    when 'team' then 'team'    when 'expense' then 'expenses'   when 'comm' then 'communication'
    when 'bill' then 'bills'   when 'ttask' then 'tasks'        when 'cabatch' then 'accdash'
    when 'tproject' then 'tasks'
  end
$$;
alter function public.item_page(text) set search_path = '';

create or replace function public.item_kinds() returns text[]
language sql immutable as $$
  select array['task','meeting','invoice','doc','activity','support','session',
               'lead','proposal','contract','team','expense','comm','bill','ttask','cabatch','tproject']
$$;
alter function public.item_kinds() set search_path = '';

create or replace function public.is_team_lead() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'Active'
                 and p.client_id is null and p.role in ('Super Admin','Founder / Director','Project Manager'))
$$;
revoke execute on function public.is_team_lead() from public, anon;
grant execute on function public.is_team_lead() to authenticated, service_role;

-- restrictive: applies on top of the normal Tasks permission
create policy tproject_insert on public.org_items as restrictive for insert to authenticated
  with check (kind <> 'tproject' or (select public.is_team_lead()));
create policy tproject_update on public.org_items as restrictive for update to authenticated
  using (kind <> 'tproject' or (select public.is_team_lead())) with check (kind <> 'tproject' or (select public.is_team_lead()));
create policy tproject_delete on public.org_items as restrictive for delete to authenticated
  using (kind <> 'tproject' or (select public.is_team_lead()));
