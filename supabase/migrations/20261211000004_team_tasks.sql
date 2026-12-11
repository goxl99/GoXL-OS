-- Team task board: internal tasks that are not tied to a client.
-- Stored as a new org_items kind 'ttask' and governed by the same page permission as client tasks ('tasks'):
-- anyone with Tasks edit access can add, assign, complete and delete; view access can only read.

alter table public.org_items drop constraint if exists org_items_kind_check;
alter table public.org_items add constraint org_items_kind_check
  check (kind in ('lead','proposal','contract','team','expense','comm','bill','ttask'));

create or replace function public.item_page(k text) returns text
language sql immutable as $$
  select case k
    when 'task' then 'tasks'   when 'meeting' then 'meetings' when 'invoice' then 'invoices'
    when 'doc' then 'documents' when 'activity' then 'clients' when 'support' then 'support'
    when 'session' then 'meetings'
    when 'lead' then 'crm'     when 'proposal' then 'proposals' when 'contract' then 'contracts'
    when 'team' then 'team'    when 'expense' then 'expenses'   when 'comm' then 'communication'
    when 'bill' then 'bills'   when 'ttask' then 'tasks'
  end
$$;
alter function public.item_page(text) set search_path = '';
