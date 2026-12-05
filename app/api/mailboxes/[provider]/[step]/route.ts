import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { appOrigin } from "@/lib/app-origin";
import { getServerAuth } from "@/lib/auth/server";
import { isMailboxProvider, mailboxProviderConfig } from "@/lib/email/mailbox-config";
import { mailboxConsentUrl, mailboxIdentity, mailboxOAuthNonce, mailboxTokens, MailboxSendPermissionError, MailboxTokenExchangeError } from "@/lib/email/mailbox-oauth";
import { openMailboxValue, sealMailboxValue } from "@/lib/email/mailbox-crypto";
import { mailboxTokenPurpose } from "@/lib/email/sender-mailbox";
import { adminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COOKIE = "brieflock_mailbox_oauth";
const COOKIE_PATH = "/api/mailboxes";
const COOKIE_PURPOSE = "brieflock:mailbox-oauth-state:v1";
const TTL = 600;
const oauthState = z.object({ owner: z.uuid(), provider: z.enum(["google", "microsoft"]), state: z.string(), verifier: z.string(), expires: z.number() });

function mailboxRedirect(status: string) {
  const url = new URL("/settings/mailbox", appOrigin());
  url.searchParams.set("status", status);
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "private, no-store");
  response.cookies.set(COOKIE, "", { path: COOKIE_PATH, maxAge: 0 });
  return response;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string; step: string }> }) {
  const { provider, step } = await params;
  if (!isMailboxProvider(provider) || !["connect", "callback"].includes(step)) return new Response(null, { status: 404 });
  const { profile } = await getServerAuth();
  if (!profile?.is_active) {
    const login = new URL("/login", appOrigin());
    login.searchParams.set("next", "/settings/mailbox");
    return NextResponse.redirect(login);
  }
  const config = mailboxProviderConfig(provider);
  if (!config) return mailboxRedirect("unavailable");

  if (step === "connect") {
    const owner = profile.id;
    const state = mailboxOAuthNonce();
    const verifier = mailboxOAuthNonce();
    const response = NextResponse.redirect(mailboxConsentUrl(provider, state, verifier));
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.set(COOKIE, sealMailboxValue(JSON.stringify({ owner, provider, state, verifier, expires: Date.now() + TTL * 1000 }), COOKIE_PURPOSE), {
      httpOnly: true, secure: config.redirectUri.startsWith("https:"), sameSite: "lax", path: COOKIE_PATH, maxAge: TTL,
    });
    return response;
  }

  let stage: "state" | "token" | "identity" | "save" = "state";
  try {
    const cookie = request.cookies.get(COOKIE)?.value;
    if (!cookie) return mailboxRedirect("expired");
    const context = oauthState.parse(JSON.parse(openMailboxValue(cookie, COOKIE_PURPOSE)));
    if (context.provider !== provider || context.owner !== profile.id || context.expires < Date.now() ||
        context.state !== request.nextUrl.searchParams.get("state")) return mailboxRedirect("expired");

    const providerError = request.nextUrl.searchParams.get("error");
    if (providerError === "access_denied") return mailboxRedirect("denied");
    const code = request.nextUrl.searchParams.get("code");
    if (providerError || !code) return mailboxRedirect("authorization-failed");

    stage = "token";
    const tokens = await mailboxTokens(provider, { grant_type: "authorization_code", code, redirect_uri: config.redirectUri, code_verifier: context.verifier });
    if (!tokens.refresh_token) return mailboxRedirect("consent");
    stage = "identity";
    const identity = await mailboxIdentity(provider, tokens.access_token);
    stage = "save";
    const { error } = await adminClient().rpc("save_sender_mailbox", {
      owner_key: profile.id, mailbox_provider: provider, mailbox_subject: identity.subject, mailbox_email: identity.email,
      sealed_token: sealMailboxValue(tokens.refresh_token, mailboxTokenPurpose(profile.id, provider, identity.subject)),
    });
    if (error) {
      console.warn("Mailbox connection failed", { provider, stage, code: error.code });
      return mailboxRedirect("save-failed");
    }
    return mailboxRedirect("connected");
  } catch (error) {
    if (error instanceof MailboxSendPermissionError) return mailboxRedirect("send-permission");
    if (error instanceof MailboxTokenExchangeError) {
      console.warn("Mailbox connection failed", { provider, stage, reason: error.reason });
      if (error.reason === "client") return mailboxRedirect("provider-config");
      if (error.reason === "grant") return mailboxRedirect("code-rejected");
    } else {
      console.warn("Mailbox connection failed", { provider, stage });
    }
    return mailboxRedirect(stage === "state" ? "expired" : `${stage}-failed`);
  }
}
