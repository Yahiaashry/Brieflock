import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openDocumentSource } from "@/lib/storage/document-encryption";
import { attachmentIv, encryptDelivery } from "@/lib/transfers/delivery";
import type { TransferDeliveryKey } from "@/lib/transfers/keys";
import { TRANSFER_PACKET_OVERHEAD } from "@/lib/transfers/key-format";
import type { EmailAttachment } from "@/lib/email/transactional";
import type { CaseRecord, DocumentRecord } from "@/lib/types";
import { ENCRYPTED_ATTACHMENT_EXTENSION, MAX_TRANSFER_ATTACHMENT_BYTES } from "@/lib/transfers/attachment-format";
import type { MailboxProvider } from "@/lib/email/mailbox-config";

type Item = { document: DocumentRecord | null };

type AttachmentRules = {
  caseItem: Pick<CaseRecord, "id" | "firm_id" | "allow_l3_download">;
  clearance: 1 | 2 | 3;
  limitBytes?: number;
};

export function mailboxAttachmentLimit(provider?: MailboxProvider) {
  return provider === "microsoft" ? 2 * 1024 * 1024 : undefined;
}

export function planTransferAttachments(documents: DocumentRecord[], input: AttachmentRules, overhead = TRANSFER_PACKET_OVERHEAD) {
  const files: { document: DocumentRecord; filename: string }[] = [];
  let remaining = Math.min(input.limitBytes ?? MAX_TRANSFER_ATTACHMENT_BYTES, MAX_TRANSFER_ATTACHMENT_BYTES);
  let portalOnly = 0;

  for (const document of documents) {
    if (document.case_id !== input.caseItem.id || document.firm_id !== input.caseItem.firm_id ||
        document.security_level !== input.clearance || document.scan_status !== "clean" || document.superseded ||
        document.retention_marked_at || document.purged_at || document.purge_claimed_at) continue;

    if ((document.security_level === 3 && !input.caseItem.allow_l3_download) ||
        document.size_bytes + overhead > remaining || !document.sha256) {
      portalOnly++;
      continue;
    }
    remaining -= document.size_bytes + overhead;
    const safeFilename = document.filename.replace(/[\r\n\t]/g, "_");
    files.push({ document, filename: `${safeFilename}${ENCRYPTED_ATTACHMENT_EXTENSION}` });
  }
  return { files, portalOnly };
}

export async function buildTransferAttachments(supabase: SupabaseClient, input: AttachmentRules & {
  transferId: string;
  code: string | TransferDeliveryKey;
}) {
  const { data, error } = await supabase.from("transfer_items").select("document:documents(*)")
    .eq("transfer_id", input.transferId).order("document_id").returns<Item[]>();
  if (error) throw new Error("Unable to load transfer attachments.");

  const documents = (data ?? []).flatMap(({ document }) => document ? [document] : []);
  const { files, portalOnly } = planTransferAttachments(documents, input, typeof input.code === "string" ? 28 : TRANSFER_PACKET_OVERHEAD);
  const attachments: EmailAttachment[] = [];
  for (const { document, filename } of files) {

    const source = await openDocumentSource(supabase, document);
    const hash = createHash("sha256");
    let length = 0;
    const checked = source.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        length += chunk.byteLength;
        if (length > document.size_bytes) throw new Error("An attachment changed in storage.");
        hash.update(chunk);
        controller.enqueue(chunk);
      },
      flush() {
        if (length !== document.size_bytes || hash.digest("hex") !== document.sha256) throw new Error("An attachment changed in storage.");
      },
    }));
    const legacyIv = typeof input.code === "string" ? attachmentIv(input.code, document.id, document.sha256) : undefined;
    const encrypted = encryptDelivery(checked, input.code, legacyIv);
    const content = Buffer.from(await new Response(encrypted).arrayBuffer());
    attachments.push({ filename, content });
  }

  return { attachments, portalOnly };
}
