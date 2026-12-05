import { authenticate, requireActiveProfile } from "@/lib/auth";
import { z } from "zod";
import { after } from "next/server";
import { processWorkspaceNotices } from "@/lib/email/outbox";
import { emailIsConfigured } from "@/lib/email/transactional";
import { enabledMailboxProviders } from "@/lib/email/mailbox-config";
import { activeSenderMailbox } from "@/lib/email/sender-mailbox";
import { ApiError, apiRoute, jsonResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/ratelimit";
import { serializeTransfers } from "@/lib/serializers/transfers";
import type { Transfer } from "@/lib/types";
import { usesDemoDelivery } from "@/lib/transfers/delivery";
import { prepareTransferKey } from "@/lib/transfers/keys";
import { MIN_TRANSFER_KEY_LENGTH, MAX_TRANSFER_KEY_LENGTH, validTransferKey } from "@/lib/transfers/key-format";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIONS = new Set(["send", "accept", "reject", "cancel", "revoke"]);
const keyMaterialSchema = z.object({ key: z.string().regex(/^[a-f0-9]{64}$/), salt: z.string().regex(/^[a-f0-9]{32}$/) });

export async function POST(
  request: Request,
  context: { params: Promise<{ transferId: string; action: string }> },
) {
  return apiRoute(request, async () => {
    const { transferId, action } = await context.params;
    if (!UUID_RE.test(transferId) || !ACTIONS.has(action)) throw ApiError.notFound();

    const auth = await authenticate(request);
    const profile = requireActiveProfile(auth);
    enforceRateLimit(`user:${profile.id}`, "standard");

    const mailboxEnabled = enabledMailboxProviders().length > 0;
    let mailboxKey: string | null = null;
    let demoRecipientKeys: string[] = [];
    let key: Awaited<ReturnType<typeof prepareTransferKey>> | undefined;
    if (action === "send") {
      const body = await request.json().catch(() => null);
      const passphrase = body?.encryption_key;
      if (typeof passphrase !== "string" || !validTransferKey(passphrase)) {
        throw ApiError.validation(`Enter an encryption key of ${MIN_TRANSFER_KEY_LENGTH}–${MAX_TRANSFER_KEY_LENGTH} characters without control characters.`);
      }
      const material = body?.key_material === undefined ? undefined : keyMaterialSchema.parse(body.key_material);
      if (!material && process.env.BRIEFLOCK_RUNTIME === "cloudflare") {
        throw ApiError.validation("This deployment requires browser-derived transfer key material.");
      }
      const { data: draft, error: draftError } = await auth.supabase.from("transfers")
        .select("recipient_user_ids").eq("id", transferId).eq("from_firm_id", profile.firm_id)
        .eq("status", "draft").maybeSingle<Pick<Transfer, "recipient_user_ids">>();
      if (draftError) throw new Error("Unable to check transfer delivery.");
      if (!draft) throw ApiError.notFound();
      if (draft?.recipient_user_ids.length) {
        const { data: recipients, error: recipientError } = await auth.supabase.from("profiles")
          .select("id, email").in("id", draft.recipient_user_ids);
        if (recipientError) throw new Error("Unable to check recipient delivery.");
        demoRecipientKeys = (recipients ?? []).filter(({ email }) => usesDemoDelivery(email)).map(({ id }) => id);
        if (demoRecipientKeys.length !== draft.recipient_user_ids.length) {
          const mailbox = mailboxEnabled ? await activeSenderMailbox(auth.supabase, profile.id) : null;
          if (!mailbox) throw ApiError.conflict("Connect your sending mailbox before sending to email recipients. The transfer is still a draft.");
          mailboxKey = mailbox.id;
        }
      }
      key = await prepareTransferKey(transferId, passphrase, material);
    }

    const actionContext = { transfer_key: transferId, actor_key: profile.id, audit_context: auth.geography };
    const transition = key
      ? auth.supabase.rpc("send_keyed_transfer", {
        ...actionContext, mailbox_key: mailboxKey, demo_recipient_keys: demoRecipientKeys,
        sealed_key: key.wrapped, key_salt: key.salt, sealed_passphrase: key.wrappedPassphrase,
      })
      : auth.supabase.rpc("apply_transfer_action", { ...actionContext, requested_action: action });
    const { data: updated, error } = await transition.single<Transfer>();

    if (error?.code === "PT404") throw ApiError.notFound();
    if (error?.code === "PT403") throw ApiError.forbidden();
    if (error?.code === "PT422") throw ApiError.caseArchived();
    if (error?.code === "PT409") throw ApiError.conflict(error.message);
    if (error?.code === "23514") throw ApiError.conflict();
    if (error || !updated) throw new Error("Unable to update the transfer.");
    if (action !== "cancel" && (emailIsConfigured() || mailboxEnabled)) {
      after(async () => {
        try {
          await processWorkspaceNotices();
        } catch {
          console.error("Transfer notifications will be retried.");
        }
      });
    }

    const [serialized] = await serializeTransfers(auth.supabase, [updated]);
    return jsonResponse(serialized, request);
  });
}
