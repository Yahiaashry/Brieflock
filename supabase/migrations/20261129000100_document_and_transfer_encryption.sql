alter table public.documents add column storage_encrypted boolean not null default false;
alter table public.transfers add column sender_key_required boolean not null default false;

update storage.buckets set allowed_mime_types = array['application/pdf', 'application/octet-stream']
where id = 'case-documents';

create table public.firm_document_keys (
  firm_id uuid primary key references public.firms(id) on delete cascade,
  wrapped_key text not null
);

create table public.transfer_delivery_keys (
  transfer_id uuid primary key references public.transfers(id) on delete cascade,
  wrapped_key text not null,
  salt text not null
);

alter table public.firm_document_keys enable row level security;
alter table public.transfer_delivery_keys enable row level security;
revoke all on public.firm_document_keys, public.transfer_delivery_keys from public, anon, authenticated;
grant select, insert on public.firm_document_keys, public.transfer_delivery_keys to service_role;

create function public.send_keyed_transfer(
  transfer_key uuid, actor_key uuid, audit_context jsonb, mailbox_key uuid,
  demo_recipient_keys uuid[], sealed_key text, key_salt text
)
returns public.transfers language plpgsql set search_path = public as $$
declare
  sent_transfer public.transfers;
begin
  sent_transfer := public.send_mailbox_transfer(transfer_key, actor_key, audit_context, mailbox_key, demo_recipient_keys);
  insert into public.transfer_delivery_keys (transfer_id, wrapped_key, salt)
    values (sent_transfer.id, sealed_key, key_salt);
  update public.transfers set sender_key_required = true where id = sent_transfer.id returning * into sent_transfer;
  return sent_transfer;
end;
$$;

revoke execute on function public.send_keyed_transfer(uuid, uuid, jsonb, uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.send_keyed_transfer(uuid, uuid, jsonb, uuid, uuid[], text, text) to service_role;

create or replace function public.queue_transfer_unlock_codes() returns trigger
language plpgsql set search_path = public as $$
begin
  if not new.sender_key_required then
    insert into public.workspace_notifications (recipient_id, topic, reference_id, dedupe_key)
    select recipient, 'unlock_code', new.id, new.id || ':unlock_code:' || recipient
    from unnest(new.recipient_user_ids) recipient
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;
