import { z } from "zod";
import { decideDocumentAccess, watermarkRequired } from "@/lib/access";
import { writeAudit } from "@/lib/audit";
import { authenticate } from "@/lib/auth";
import { getServerAuth } from "@/lib/auth/server";
import { ApiError, apiRoute } from "@/lib/errors";
import { requestGeography } from "@/lib/geo";
import { enforceRateLimit } from "@/lib/ratelimit";
import { openDocumentSource } from "@/lib/storage/document-encryption";
import { adminClient } from "@/lib/supabase/admin";
import { deliveryCode, encryptDelivery } from "@/lib/transfers/delivery";
import { loadTransferKey } from "@/lib/transfers/keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ documentId: string }> }) {
  return apiRoute(request, async () => {
    const { documentId } = await params;
    const query = new URL(request.url).searchParams;
    const transferId = query.get("transfer_id");
    const disposition = query.get("disposition") ?? "view";
    if (!z.uuid().safeParse(documentId).success || !z.uuid().safeParse(transferId).success) {
      throw ApiError.notFound();
    }
    if (disposition !== "view" && disposition !== "download") throw ApiError.validation();

    const { profile } = request.headers.has("authorization") ? await authenticate(request) : await getServerAuth();
    if (!profile?.is_active || !transferId) throw ApiError.unauthenticated();
    enforceRateLimit(`user:${profile.id}`, "content");
    const supabase = adminClient();
    const decision = await decideDocumentAccess(supabase, profile, documentId, disposition, transferId);
    if (!decision.allow || decision.encryptedTransferId !== transferId) throw ApiError.notFound();

    const issued = new Date().toISOString();
    await writeAudit(supabase, {
      actorUserId: profile.id,
      firmId: decision.firm.id,
      caseId: decision.caseRecord.id,
      documentId,
      transferId,
      action: disposition === "download" ? "document.downloaded" : "document.viewed",
      result: "allow",
      details: { disposition, encrypted_delivery: true },
    }, requestGeography(request));

    const key = decision.senderKeyRequired ? await loadTransferKey(supabase, transferId) : deliveryCode(transferId, profile.id);
    const source = await openDocumentSource(supabase, decision.document);
    return new Response(encryptDelivery(source, key), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, no-store",
        "X-Document-Issued-At": issued,
        "X-Document-Watermark": String(watermarkRequired(decision.firm, decision.document)),
      },
    });
  });
}
