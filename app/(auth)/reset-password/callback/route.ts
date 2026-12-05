import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const flowId = searchParams.get("sb_flow_id");
  let destination = "/reset-password?error=invalid";

  if (code) {
    const supabase = await createServerSupabaseClient("password-recovery");
    // Only password reset requests can write a verifier into this client's cookie storage.
    const { error } = await supabase.auth.exchangeCodeForSession(
      code,
      flowId ? { flowId } : undefined,
    );
    if (!error) {
      destination = "/reset-password";
    } else if (error.name === "AuthPKCECodeVerifierMissingError") {
      destination = "/reset-password?error=browser";
    }
  }

  return new NextResponse(null, {
    status: 307,
    headers: { Location: destination, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
