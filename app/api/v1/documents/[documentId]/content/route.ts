import { authenticate } from "@/lib/auth";
import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { appOrigin } from "@/lib/app-origin";
import { processWorkspaceNotices } from "@/lib/email/outbox";
import { emailIsConfigured } from "@/lib/email/transactional";
import { decideDocumentAccess, watermarkRequired } from "@/lib/access";
import { writeAudit } from "@/lib/audit";
import { ApiError, apiRoute, jsonResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/ratelimit";
import { createReadUrl } from "@/lib/storage";
import { openDocumentSource } from "@/lib/storage/document-encryption";
import { signDocumentUrl } from "@/lib/crypto/envelope";
import { env } from "@/lib/env";
import { adminClient } from "@/lib/supabase/admin";
import type { DocumentRecord } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ documentId: string }> },
) {
  return apiRoute(request, async () => {
    const { documentId } = await context.params;
    if (!UUID_RE.test(documentId)) throw ApiError.notFound();

    const url = new URL(request.url);
    const dispositionParam = url.searchParams.get("disposition");
    const transferId = url.searchParams.get("transfer_id") ?? undefined;
    if (transferId && !UUID_RE.test(transferId)) throw ApiError.notFound();
    const disposition = dispositionParam ?? "view";
    if (disposition !== "view" && disposition !== "download") {
      throw ApiError.validation("disposition must be view or download.");
    }

    const signature = url.searchParams.get("signature");
    if (signature !== null) {
      const expires = Number(url.searchParams.get("expires"));
      if (!Number.isSafeInteger(expires) || expires <= Date.now() || !/^[a-f0-9]{64}$/.test(signature) ||
        !timingSafeEqual(Buffer.from(signature, "hex"), signDocumentUrl(documentId, disposition, expires))) {
        throw ApiError.notFound();
      }
      const supabase = adminClient();
      const { data: document, error } = await supabase.from("documents").select("*").eq("id", documentId)
        .eq("scan_status", "clean").eq("storage_encrypted", true)
        .is("purged_at", null).is("purge_claimed_at", null).maybeSingle<DocumentRecord>();
      if (error) throw new Error("Unable to load the document.");
      if (!document) throw ApiError.notFound();
      return new Response(await openDocumentSource(supabase, document), { headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(document.size_bytes),
        "Content-Disposition": disposition === "download"
          ? `attachment; filename*=UTF-8''${encodeURIComponent(document.filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`
          : "inline",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      } });
    }

    const auth = await authenticate(request);
    if (!auth.profile) throw ApiError.unauthenticated();
    const profile = auth.profile;
    enforceRateLimit(`user:${profile.id}`, "content");

    const decision = await decideDocumentAccess(
      auth.supabase,
      profile,
      documentId,
      disposition,
      transferId,
    );

    if (!decision.allow) {
      if (decision.notFound) throw ApiError.notFound();

      await writeAudit(
        auth.supabase,
        {
          actorUserId: profile.id,
          firmId: decision.firm.id,
          caseId: decision.caseRecord.id,
          documentId: decision.document.id,
          action: "document.access_denied",
          result: "deny",
          denyReason: decision.reason,
          details: { disposition },
        },
        auth.geography,
      );

      if (emailIsConfigured() && profile.firm_id === decision.firm.id) {
        after(async () => {
          try {
            const { error } = await auth.supabase.rpc("queue_denial_notices", {
              actor_key: profile.id, firm_key: profile.firm_id,
            });
            if (error) throw error;
            await processWorkspaceNotices();
          } catch {
            console.error("Unable to process denial notifications.");
          }
        });
      }

      if (decision.reason === "DOWNLOAD_BLOCKED_L3") {
        throw ApiError.downloadBlockedL3();
      }

      throw ApiError.accessDenied();
    }

    if (decision.encryptedTransferId) {
      return jsonResponse({ encrypted_transfer_id: decision.encryptedTransferId, sender_key_required: decision.senderKeyRequired }, request);
    }

    await writeAudit(
      auth.supabase,
      {
        actorUserId: profile.id,
        firmId: decision.firm.id,
        caseId: decision.caseRecord.id,
        documentId: decision.document.id,
        action:
          disposition === "download"
            ? "document.downloaded"
            : "document.viewed",
        result: "allow",
        details: { disposition },
      },
      auth.geography,
    );

    const issuedAt = new Date().toISOString();
    const resource = decision.document.storage_encrypted ? (() => {
      const ttlSeconds = env().SIGNED_URL_TTL_SECONDS;
      const expires = Date.now() + ttlSeconds * 1000;
      const signedUrl = new URL(`/api/v1/documents/${documentId}/content`, appOrigin());
      signedUrl.search = new URLSearchParams({ disposition, expires: String(expires),
        signature: signDocumentUrl(documentId, disposition, expires).toString("hex") }).toString();
      return { signedUrl: signedUrl.toString(), expiresAt: new Date(expires).toISOString(), ttlSeconds };
    })() : await createReadUrl(auth.supabase, {
      storagePath: decision.document.storage_path,
      disposition,
      filename: decision.document.filename,
    });

    return jsonResponse(
      {
        signed_url: resource.signedUrl,
        expires_at: resource.expiresAt,
        ttl_seconds: resource.ttlSeconds,
        disposition,
        document_id: decision.document.id,
        watermark: {
          required: watermarkRequired(decision.firm, decision.document),
          viewer_name: profile.full_name,
          issued_at: issuedAt,
        },
      },
      request,
    );
  });
}
