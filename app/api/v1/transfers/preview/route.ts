import { authenticate, requireActiveProfile } from "@/lib/auth";
import { getServerAuth } from "@/lib/auth/server";
import { loadCaseAccess } from "@/lib/access/cases";
import { appOrigin } from "@/lib/app-origin";
import { enabledMailboxProviders } from "@/lib/email/mailbox-config";
import { activeSenderMailbox } from "@/lib/email/sender-mailbox";
import { mailboxAttachmentLimit, planTransferAttachments } from "@/lib/email/transfer-attachments";
import { transferDeliveryEmail } from "@/lib/email/transfer-template";
import { ApiError, apiRoute, jsonResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/ratelimit";
import { adminClient } from "@/lib/supabase/admin";
import { usesDemoDelivery } from "@/lib/transfers/delivery";
import { transferSelection } from "@/lib/transfers/selection";
import type { DocumentRecord, Profile } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Recipient = Pick<Profile, "id" | "email" | "full_name" | "clearance_level">;

export async function POST(request: Request) {
  return apiRoute(request, async () => {
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw ApiError.validation();
    const profile = request.headers.has("authorization")
      ? requireActiveProfile(await authenticate(request))
      : (await getServerAuth()).profile;
    if (!profile?.is_active) throw ApiError.unauthenticated();
    enforceRateLimit(`user:${profile.id}`, "standard");
    const input = transferSelection.parse(await request.json());
    if (input.to_firm_id === profile.firm_id) throw ApiError.validation("A transfer must target another firm.");

    const supabase = adminClient();
    const access = await loadCaseAccess(supabase, profile, input.case_id);
    if (!access || access.caseRecord.firm_id !== profile.firm_id || !access.membership ||
        access.membership.role === "external") throw ApiError.notFound();
    if (access.caseRecord.status === "archived") throw ApiError.caseArchived();

    const [recipients, documents, sender, mailbox] = await Promise.all([
      supabase.from("profiles").select("id,email,full_name,clearance_level")
        .in("id", input.recipient_user_ids).eq("firm_id", input.to_firm_id).eq("is_active", true).returns<Recipient[]>(),
      supabase.from("documents").select("*").in("id", input.document_ids)
        .eq("case_id", input.case_id).eq("firm_id", profile.firm_id).eq("security_level", profile.clearance_level)
        .eq("scan_status", "clean").eq("superseded", false).is("retention_marked_at", null)
        .is("purged_at", null).is("purge_claimed_at", null).order("id").returns<DocumentRecord[]>(),
      supabase.from("firms").select("name").eq("id", profile.firm_id).single<{ name: string }>(),
      enabledMailboxProviders().length ? activeSenderMailbox(supabase, profile.id) : null,
    ]);
    if (recipients.error || documents.error || sender.error) throw new Error("Unable to prepare the email preview.");
    if (recipients.data.length !== input.recipient_user_ids.length || documents.data.length !== input.document_ids.length) {
      throw ApiError.validation("Some recipients or documents are no longer available. Review your selections.");
    }

    const link = new URL("/transfers", appOrigin()).toString();
    return jsonResponse({
      from: mailbox?.email ?? null,
      recipients: recipients.data.map((person) => {
        const { files, portalOnly } = planTransferAttachments(documents.data, {
          caseItem: access.caseRecord, clearance: person.clearance_level, limitBytes: mailboxAttachmentLimit(mailbox?.provider),
        });
        const attachments = files.map((file) => file.filename);
        const { text, subject } = transferDeliveryEmail(link, null, sender.data.name, {
          note: input.message, attachmentNames: attachments, portalOnly, senderKey: "delivered", preview: true,
        });
        return { id: person.id, name: person.full_name, email: person.email, demo: usesDemoDelivery(person.email), subject, text };
      }),
    }, request);
  });
}
