-- CA section: one record per month ("batch") with its status and checklist ticks.
-- Stored as org_items kind 'cabatch' (key = the month, e.g. 2026-11) and governed by the Accounts overview page
-- permission ('accdash'): view can read, edit can add and change.

alter table public.org_items drop constraint if exists org_items_kind_check;
alter table public.org_items add constraint org_items_kind_check
  check (kind in ('lead','proposal','contract','team','expense','comm','bill','ttask','cabatch'));

create or replace function public.item_page(k text) returns text
language sql immutable as $$
  select case k
    when 'task' then 'tasks'   when 'meeting' then 'meetings' when 'invoice' then 'invoices'
    when 'doc' then 'documents' when 'activity' then 'clients' when 'support' then 'support'
    when 'session' then 'meetings'
    when 'lead' then 'crm'     when 'proposal' then 'proposals' when 'contract' then 'contracts'
    when 'team' then 'team'    when 'expense' then 'expenses'   when 'comm' then 'communication'
    when 'bill' then 'bills'   when 'ttask' then 'tasks'        when 'cabatch' then 'accdash'
  end
$$;
alter function public.item_page(text) set search_path = '';

create or replace function public.item_kinds() returns text[]
language sql immutable as $$
  select array['task','meeting','invoice','doc','activity','support','session',
               'lead','proposal','contract','team','expense','comm','bill','ttask','cabatch']
$$;
alter function public.item_kinds() set search_path = '';
