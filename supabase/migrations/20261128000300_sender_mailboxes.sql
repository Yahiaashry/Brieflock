create table public.sender_mailboxes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  provider_subject text not null,
  email text not null,
  refresh_token text,
  disconnected_at timestamptz,
  unique (user_id, provider, provider_subject)
);

create unique index sender_mailboxes_one_active on public.sender_mailboxes (user_id) where disconnected_at is null;
alter table public.sender_mailboxes enable row level security;
revoke all on public.sender_mailboxes from public, anon, authenticated;
grant select, insert, update on public.sender_mailboxes to service_role;

alter table public.transfers add column sender_mailbox_id uuid references public.sender_mailboxes(id) on delete set null;
alter table public.transfers add column sender_mailbox_required boolean not null default false;

create function public.save_sender_mailbox(
  owner_key uuid, mailbox_provider text, mailbox_subject text, mailbox_email text, sealed_token text
)
returns void language plpgsql set search_path = public as $$
declare
  connected_mailbox uuid;
begin
  perform 1 from public.profiles where id = owner_key and is_active for update;
  if not found then raise sqlstate 'PT403' using message = 'Inactive mailbox owner'; end if;

  update public.sender_mailboxes set disconnected_at = now(), refresh_token = null
  where user_id = owner_key and disconnected_at is null
    and (provider <> mailbox_provider or provider_subject <> mailbox_subject);

  insert into public.sender_mailboxes (user_id, provider, provider_subject, email, refresh_token)
  values (owner_key, mailbox_provider, mailbox_subject, mailbox_email, sealed_token)
  on conflict (user_id, provider, provider_subject) do update
    set email = excluded.email, refresh_token = excluded.refresh_token, disconnected_at = null
  returning id into connected_mailbox;

  update public.workspace_notifications n set attempts = 0, next_attempt_at = now()
  from public.transfers t where t.id = n.reference_id and t.sender_mailbox_id = connected_mailbox
    and n.topic in ('sent', 'unlock_code') and n.delivered_at is null and n.attempts >= 5;
end;
$$;

create function public.send_mailbox_transfer(
  transfer_key uuid, actor_key uuid, audit_context jsonb, mailbox_key uuid, demo_recipient_keys uuid[]
)
returns public.transfers language plpgsql set search_path = public as $$
declare
  sent_transfer public.transfers;
begin
  if mailbox_key is not null then
    perform 1 from public.sender_mailboxes where id = mailbox_key and user_id = actor_key
      and disconnected_at is null and refresh_token is not null for share;
    if not found then raise sqlstate 'PT409' using message = 'Reconnect your sending mailbox before sending.'; end if;
  end if;

  sent_transfer := public.send_attached_transfer(transfer_key, actor_key, audit_context);
  if mailbox_key is null and not (sent_transfer.recipient_user_ids <@ coalesce(demo_recipient_keys, '{}'::uuid[])) then
    raise sqlstate 'PT409' using message = 'Connect your sending mailbox before sending.';
  end if;
  update public.transfers set sender_mailbox_id = mailbox_key, sender_mailbox_required = true
    where id = sent_transfer.id returning * into sent_transfer;
  return sent_transfer;
end;
$$;

revoke execute on function public.save_sender_mailbox(uuid,text,text,text,text), public.send_mailbox_transfer(uuid,uuid,jsonb,uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.save_sender_mailbox(uuid,text,text,text,text), public.send_mailbox_transfer(uuid,uuid,jsonb,uuid,uuid[]) to service_role;
