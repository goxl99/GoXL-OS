-- WhatsApp Business Cloud API: messages in and out. Only the `whatsapp` edge function (service role) writes here.
-- People with Communication access can read; nothing else can. The sender is stored by phone number (digits only);
-- the app matches a number to a client from Communication -> Contacts, so fixing a number re-links old messages too.
create table public.whatsapp_messages (
  id              bigserial primary key,
  wa_id           text not null check (wa_id ~ '^[0-9]{7,15}$'),              -- the other person's number, digits only
  direction       text not null check (direction in ('in','out')),
  body            text not null default '' check (length(body) <= 4096),
  kind            text not null default 'text',                              -- text, template, image, audio, ...
  profile_name    text,                                                      -- name the person set on WhatsApp
  wa_message_id   text unique,                                               -- Meta's id; makes retries harmless
  status          text not null default 'received' check (status in ('received','sent','delivered','read','failed')),
  error           text,
  sent_by         uuid references public.profiles(id) on delete set null,
  read_at         timestamptz,                                               -- when a team member opened an incoming message
  ts              timestamptz not null default now()
);
create index whatsapp_messages_thread on public.whatsapp_messages (wa_id, ts desc);
create index whatsapp_messages_unread on public.whatsapp_messages (wa_id) where direction = 'in' and read_at is null;

alter table public.whatsapp_messages enable row level security;
revoke all on public.whatsapp_messages from anon, authenticated;
revoke all on sequence public.whatsapp_messages_id_seq from anon, authenticated;
grant select on public.whatsapp_messages to authenticated;
create policy whatsapp_read on public.whatsapp_messages for select to authenticated using ((select public.can_read('communication')));

-- Opening a conversation marks its incoming messages as read. The only change a logged-in person can make here.
create or replace function public.wa_mark_read(p_wa text) returns void
language sql security definer set search_path = public as $$
  update public.whatsapp_messages set read_at = now()
   where wa_id = p_wa and direction = 'in' and read_at is null and public.can_read('communication');
$$;
revoke all on function public.wa_mark_read(text) from public, anon;
grant execute on function public.wa_mark_read(text) to authenticated;
