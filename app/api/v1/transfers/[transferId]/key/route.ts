import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { getServerAuth } from "@/lib/auth/server";
import { openPassphrase } from "@/lib/crypto/envelope";
import { ApiError, apiRoute, jsonResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/ratelimit";
import { adminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ transferId: string }> }) {
  return apiRoute(request, async () => {
    const { transferId } = await params;
    if (!z.uuid().safeParse(transferId).success) throw ApiError.notFound();
    const { profile } = request.headers.has("authorization") ? await authenticate(request) : await getServerAuth();
    if (!profile?.is_active) throw ApiError.unauthenticated();
    enforceRateLimit(`user:${profile.id}`, "standard");

    const { data, error } = await adminClient().from("transfers")
      .select("delivery:transfer_delivery_keys!inner(wrapped_passphrase)")
      .eq("id", transferId).eq("to_firm_id", profile.firm_id).eq("status", "accepted")
      .eq("recipient_key_delivery", true).contains("recipient_user_ids", [profile.id])
      .maybeSingle<{ delivery: { wrapped_passphrase: string } }>();
    if (error) throw new Error("Unable to load the recipient's encryption key.");
    if (!data?.delivery.wrapped_passphrase) throw ApiError.notFound();
    return jsonResponse({ encryption_key: openPassphrase(data.delivery.wrapped_passphrase, transferId) }, request);
  });
}
