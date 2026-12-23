-- Recorded bank statement lines: org_items kind 'bankline', governed by the Accounts overview permission ('accdash').
alter table public.org_items drop constraint if exists org_items_kind_check;
alter table public.org_items add constraint org_items_kind_check
  check (kind in ('lead','proposal','contract','team','expense','comm','bill','ttask','cabatch','tproject','bankline'));

create or replace function public.item_page(k text) returns text
language sql immutable as $$
  select case k
    when 'task' then 'tasks'   when 'meeting' then 'meetings' when 'invoice' then 'invoices'
    when 'doc' then 'documents' when 'activity' then 'clients' when 'support' then 'support'
    when 'session' then 'meetings'
    when 'lead' then 'crm'     when 'proposal' then 'proposals' when 'contract' then 'contracts'
    when 'team' then 'team'    when 'expense' then 'expenses'   when 'comm' then 'communication'
    when 'bill' then 'bills'   when 'ttask' then 'tasks'        when 'cabatch' then 'accdash'
    when 'tproject' then 'tasks' when 'bankline' then 'accdash'
  end
$$;
alter function public.item_page(text) set search_path = '';

create or replace function public.item_kinds() returns text[]
language sql immutable as $$
  select array['task','meeting','invoice','doc','activity','support','session',
               'lead','proposal','contract','team','expense','comm','bill','ttask','cabatch','tproject','bankline']
$$;
alter function public.item_kinds() set search_path = '';
