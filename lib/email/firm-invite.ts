import { createHash, randomBytes } from "node:crypto";
import { appOrigin } from "@/lib/app-origin";
import { sendTransactionalEmail } from "@/lib/email/transactional";
import type { Invite } from "@/lib/types";

export const INVITE_FIELDS =
  "id, firm_id, email, role, clearance_level, created_by, created_at, expires_at, accepted_at";

export function newInviteToken() {
  const token = randomBytes(32).toString("hex");
  return { token, tokenHash: createHash("sha256").update(token).digest("hex") };
}

export async function deliverFirmInvite(invite: Invite, token: string, deliveryId: string) {
  const url = new URL("/invite/accept", appOrigin());
  url.searchParams.set("token", token);
  const delivery = await sendTransactionalEmail({
    to: invite.email,
    subject: "You have an invitation to BriefLock",
    text: `Accept your firm's invitation to BriefLock: ${url.toString()}\n\nThe link expires in seven days.`,
    idempotencyKey: `firm-invite/${deliveryId}`,
  });

  return {
    invite,
    delivery,
    ...(delivery !== "sent" && { invite_url: url.toString() }),
  };
}
