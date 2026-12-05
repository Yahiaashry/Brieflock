alter table public.transfers add column attachment_delivery boolean not null default false;

alter table public.workspace_notifications drop constraint workspace_notifications_topic_check;
alter table public.workspace_notifications add constraint workspace_notifications_topic_check
  check (topic in ('sent', 'accepted', 'rejected', 'revoked', 'denials', 'unlock_code'));

create function public.send_attached_transfer(transfer_key uuid, actor_key uuid, audit_context jsonb)
returns public.transfers language plpgsql set search_path = public as $$
declare
  sent_transfer public.transfers;
begin
  sent_transfer := public.send_protected_transfer(transfer_key, actor_key, audit_context);
  update public.transfers set attachment_delivery = true where id = sent_transfer.id returning * into sent_transfer;
  return sent_transfer;
end;
$$;

revoke execute on function public.send_attached_transfer(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_attached_transfer(uuid, uuid, jsonb) to service_role;

create function public.queue_transfer_unlock_codes() returns trigger
language plpgsql set search_path = public as $$
begin
  insert into public.workspace_notifications (recipient_id, topic, reference_id, dedupe_key)
  select recipient, 'unlock_code', new.id, new.id || ':unlock_code:' || recipient
  from unnest(new.recipient_user_ids) recipient
  on conflict (dedupe_key) do nothing;
  return new;
end;
$$;

create trigger queue_transfer_unlock_codes after update of status on public.transfers
for each row when (new.status = 'accepted' and old.status is distinct from new.status and new.attachment_delivery)
execute function public.queue_transfer_unlock_codes();
