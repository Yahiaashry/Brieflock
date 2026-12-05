import { createHash } from "node:crypto";
import { z } from "zod";
import { deliverFirmInvite, INVITE_FIELDS, newInviteToken } from "@/lib/email/firm-invite";
import { authenticate, requireActiveProfile } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { ApiError, apiRoute, jsonResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/ratelimit";
import type { Invite } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const inviteSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(["firm_admin", "security", "lawyer", "paralegal"]),
  clearance_level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});

export async function GET(request: Request) {
  return apiRoute(request, async () => {
    const auth = await authenticate(request);
    const profile = requireActiveProfile(auth);
    if (profile.role !== "firm_admin") throw ApiError.forbidden();
    enforceRateLimit(`user:${profile.id}`, "standard");

    const { data, error } = await auth.supabase
      .from("invites")
      .select(INVITE_FIELDS)
      .eq("firm_id", profile.firm_id)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .returns<Invite[]>();

    if (error) throw new Error("Unable to load invitations.");

    return jsonResponse(
      { data: data ?? [], page: { next_cursor: null } },
      request,
    );
  });
}

export async function POST(request: Request) {
  return apiRoute(request, async () => {
    const auth = await authenticate(request);
    const profile = requireActiveProfile(auth);
    if (profile.role !== "firm_admin") throw ApiError.forbidden();
    enforceRateLimit(`user:${profile.id}`, "auth");

    const body = inviteSchema.parse(await request.json());
    const email = body.email.toLowerCase();
    const { data: member, error: memberError } = await auth.supabase
      .from("profiles")
      .select("id")
      .eq("firm_id", profile.firm_id)
      .eq("email", email)
      .maybeSingle();
    if (memberError) throw new Error("Unable to check existing membership.");
    if (member) throw ApiError.conflict("This email already belongs to a firm member.");

    const { data: pending, error: pendingError } = await auth.supabase
      .from("invites")
      .select("id")
      .eq("firm_id", profile.firm_id)
      .eq("email", email)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString())
      .limit(1)
      .maybeSingle();
    if (pendingError) throw new Error("Unable to check pending invitations.");
    if (pending) throw ApiError.conflict("This email has a pending invitation. Resend it or revoke it to assign a different role or clearance.");

    const { token, tokenHash } = newInviteToken();

    const { data: invite, error } = await auth.supabase
      .from("invites")
      .insert({
        firm_id: profile.firm_id,
        email,
        role: body.role,
        clearance_level: body.clearance_level,
        token_hash: tokenHash,
        created_by: profile.id,
      })
      .select(INVITE_FIELDS)
      .single<Invite>();

    if (error) throw new Error("Unable to create the invite.");

    await writeAudit(
      auth.supabase,
      {
        actorUserId: profile.id,
        firmId: profile.firm_id,
        action: "firm.updated",
        result: "allow",
        details: {
          type: "invite_created",
          invite_id: invite.id,
          email_hash: createHash("sha256").update(email).digest("hex"),
        },
      },
      auth.geography,
    );

    const delivery = await deliverFirmInvite(invite, token, invite.id);

    return jsonResponse(
      {
        ...delivery,
        ...(process.env.NODE_ENV !== "production" ? { invite_token: token } : {}),
      },
      request,
      { status: 201 },
    );
  });
}
