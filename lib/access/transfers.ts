import type { SupabaseClient } from "@supabase/supabase-js";
import { serializeTransfers } from "@/lib/serializers/transfers";
import type { CaseMember, Profile, Transfer } from "@/lib/types";

export async function loadTransferDetail(supabase: SupabaseClient, profile: Profile, transferId: string) {
  const { data: transfer, error } = await supabase.from("transfers")
    .select("*").eq("id", transferId).maybeSingle<Transfer>();
  if (error) throw new Error("Unable to load the transfer.");
  if (!transfer) return null;

  const outgoing = transfer.from_firm_id === profile.firm_id;
  const isRecipient = transfer.to_firm_id === profile.firm_id &&
    transfer.status !== "draft" && transfer.recipient_user_ids.includes(profile.id);

  if (!isRecipient && !(outgoing && profile.role === "firm_admin")) {
    if (!outgoing) return null;
    const { data: membership, error: membershipError } = await supabase.from("case_members")
      .select("*").eq("case_id", transfer.case_id).eq("user_id", profile.id).maybeSingle<CaseMember>();
    if (membershipError) throw new Error("Unable to resolve membership.");
    if (!membership) return null;
  }

  const [serialized] = await serializeTransfers(supabase, [transfer]);
  return serialized;
}

interface TransferItemRow {
  document_id: string;
}

interface TransferRow {
  id: string;
  transfer_items: TransferItemRow[];
}

export async function acceptedTransferDocumentIds(
  supabase: SupabaseClient,
  profile: Profile,
  caseId: string,
) {
  const { data, error } = await supabase
    .from("transfers")
    .select("id, transfer_items(document_id)")
    .eq("case_id", caseId)
    .eq("status", "accepted")
    .contains("recipient_user_ids", [profile.id]);

  if (error) throw new Error("Unable to resolve accepted transfers.");

  return new Set(
    ((data ?? []) as TransferRow[]).flatMap((transfer) =>
      transfer.transfer_items.map((item) => item.document_id),
    ),
  );
}
