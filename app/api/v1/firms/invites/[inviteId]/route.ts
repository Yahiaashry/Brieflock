import { authenticate, requireActiveProfile } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { ApiError, apiRoute, jsonResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/ratelimit";
import { deliverFirmInvite, INVITE_FIELDS, newInviteToken } from "@/lib/email/firm-invite";
import type { Invite } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  context: { params: Promise<{ inviteId: string }> },
) {
  return apiRoute(request, async () => {
    const { inviteId } = await context.params;
    if (!UUID_RE.test(inviteId)) throw ApiError.notFound();

    const auth = await authenticate(request);
    const profile = requireActiveProfile(auth);
    if (profile.role !== "firm_admin") throw ApiError.forbidden();
    enforceRateLimit(`user:${profile.id}`, "auth");

    const { data: current, error: lookupError } = await auth.supabase
      .from("invites")
      .select("token_hash")
      .eq("id", inviteId)
      .eq("firm_id", profile.firm_id)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (lookupError) throw new Error("Unable to load the invite.");
    if (!current) throw ApiError.notFound();

    const { token, tokenHash } = newInviteToken();
    const { data: invite, error } = await auth.supabase
      .from("invites")
      .update({
        token_hash: tokenHash,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString(),
      })
      .eq("id", inviteId)
      .eq("firm_id", profile.firm_id)
      .eq("token_hash", current.token_hash)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString())
      .select(INVITE_FIELDS)
      .maybeSingle<Invite>();
    if (error) throw new Error("Unable to renew the invitation.");
    if (!invite) throw ApiError.conflict("This invitation has changed. Reload and try again.");

    await writeAudit(
      auth.supabase,
      {
        actorUserId: profile.id,
        firmId: profile.firm_id,
        action: "firm.updated",
        result: "allow",
        details: { type: "invite_renewed", invite_id: inviteId },
      },
      auth.geography,
    );
    return jsonResponse(await deliverFirmInvite(invite, token, crypto.randomUUID()), request);
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ inviteId: string }> },
) {
  return apiRoute(request, async () => {
    const { inviteId } = await context.params;
    if (!UUID_RE.test(inviteId)) throw ApiError.notFound();

    const auth = await authenticate(request);
    const profile = requireActiveProfile(auth);
    if (profile.role !== "firm_admin") throw ApiError.forbidden();
    enforceRateLimit(`user:${profile.id}`, "standard");

    const { data: invite, error } = await auth.supabase
      .from("invites")
      .delete()
      .eq("id", inviteId)
      .eq("firm_id", profile.firm_id)
      .is("accepted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw new Error("Unable to revoke the invite.");
    if (!invite) throw ApiError.notFound();

    await writeAudit(
      auth.supabase,
      {
        actorUserId: profile.id,
        firmId: profile.firm_id,
        action: "firm.updated",
        result: "allow",
        details: { type: "invite_revoked", invite_id: inviteId },
      },
      auth.geography,
    );

    return new Response(null, { status: 204 });
  });
}
