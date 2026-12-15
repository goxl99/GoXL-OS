-- Audit trail and duplicate guard for the WhatsApp meeting-reschedule agent.
-- One row per client message the agent looked at. wa_message_id is unique, so Meta re-delivering a webhook can never
-- make the agent reply twice. Written only by the whatsapp edge function (service role); people with Communication
-- access can read it.
create table public.agent_log (
  id             bigint generated always as identity primary key,
  wa_message_id  text not null unique,
  wa_id          text not null,
  client_id      text,
  meeting_key    text,
  action         text not null check (action in ('replied','asked_owner','skipped','error')),
  detail         jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
create index agent_log_created on public.agent_log (created_at desc);
alter table public.agent_log enable row level security;
create policy agent_log_read on public.agent_log for select to authenticated using ((select public.can_read('communication')));
revoke insert, update, delete on public.agent_log from anon, authenticated;
