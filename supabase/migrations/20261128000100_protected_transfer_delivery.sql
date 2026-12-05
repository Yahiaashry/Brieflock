alter table public.transfers add column email_protected boolean not null default false;

create function public.send_protected_transfer(transfer_key uuid, actor_key uuid, audit_context jsonb)
returns public.transfers language plpgsql set search_path = public as $$
declare
  sent_transfer public.transfers;
begin
  sent_transfer := public.apply_transfer_action(transfer_key, actor_key, 'send', audit_context);
  update public.transfers set email_protected = true where id = sent_transfer.id returning * into sent_transfer;
  return sent_transfer;
end;
$$;

revoke execute on function public.send_protected_transfer(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_protected_transfer(uuid, uuid, jsonb) to service_role;
