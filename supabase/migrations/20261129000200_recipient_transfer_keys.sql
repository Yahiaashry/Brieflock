alter table public.transfer_delivery_keys add column wrapped_passphrase text;
alter table public.transfers add column recipient_key_delivery boolean not null default false;

create function public.send_keyed_transfer(
  transfer_key uuid, actor_key uuid, audit_context jsonb, mailbox_key uuid,
  demo_recipient_keys uuid[], sealed_key text, key_salt text, sealed_passphrase text
)
returns public.transfers language plpgsql set search_path = public as $$
declare
  sent_transfer public.transfers;
begin
  sent_transfer := public.send_keyed_transfer(transfer_key, actor_key, audit_context, mailbox_key,
    demo_recipient_keys, sealed_key, key_salt);
  update public.transfer_delivery_keys set wrapped_passphrase = sealed_passphrase where transfer_id = sent_transfer.id;
  update public.transfers set recipient_key_delivery = true where id = sent_transfer.id returning * into sent_transfer;
  return sent_transfer;
end;
$$;

grant update (wrapped_passphrase) on public.transfer_delivery_keys to service_role;
revoke execute on function public.send_keyed_transfer(uuid, uuid, jsonb, uuid, uuid[], text, text, text) from public, anon, authenticated;
grant execute on function public.send_keyed_transfer(uuid, uuid, jsonb, uuid, uuid[], text, text, text) to service_role;

create or replace function public.queue_transfer_unlock_codes() returns trigger
language plpgsql set search_path = public as $$
begin
  if not new.sender_key_required or new.recipient_key_delivery then
    insert into public.workspace_notifications (recipient_id, topic, reference_id, dedupe_key)
    select recipient, 'unlock_code', new.id, new.id || ':unlock_code:' || recipient
    from unnest(new.recipient_user_ids) recipient
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;
