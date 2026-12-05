import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { mailboxProviderConfig, type MailboxProvider } from "@/lib/email/mailbox-config";

const tokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1).optional(), scope: z.string().optional() });

export class MailboxSendPermissionError extends Error {
  constructor() {
    super("Mailbox send permission was not granted.");
  }
}

export class MailboxTokenExchangeError extends Error {
  constructor(readonly reason: "client" | "grant" | "provider") {
    super("Mailbox token exchange failed.");
  }
}

export function mailboxConsentUrl(provider: MailboxProvider, state: string, verifier: string) {
  const config = mailboxProviderConfig(provider);
  if (!config) throw new Error("Mailbox provider is not configured.");
  const url = new URL(config.authorizationUrl);
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, scope: config.scope,
    response_type: "code", state, code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256", prompt: provider === "google" ? "consent select_account" : "select_account",
    ...(provider === "google" ? { access_type: "offline" } : {}),
  }).toString();
  return url;
}

export const mailboxOAuthNonce = () => randomBytes(32).toString("base64url");

export async function mailboxTokens(provider: MailboxProvider, parameters: Record<string, string>) {
  const config = mailboxProviderConfig(provider);
  if (!config) throw new Error("Mailbox provider is not configured.");
  const response = await fetch(config.tokenUrl, {
    method: "POST",
    body: new URLSearchParams({ ...parameters, client_id: config.clientId, client_secret: config.clientSecret }),
    // Workers rejects the "error" redirect mode. Treat manual redirects as failed requests.
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new MailboxTokenExchangeError("provider");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const result = z.object({ error: z.string() }).safeParse(body);
    const code = result.success ? result.data.error : undefined;
    if (code === "invalid_client" || code === "unauthorized_client") throw new MailboxTokenExchangeError("client");
    if (code === "invalid_grant") throw new MailboxTokenExchangeError("grant");
    throw new MailboxTokenExchangeError("provider");
  }
  const tokens = tokenSchema.parse(await response.json());
  if (tokens.scope) {
    const scopes = tokens.scope.toLowerCase().split(/\s+/);
    const sendScope = provider === "google" ? "https://www.googleapis.com/auth/gmail.send" : "mail.send";
    if (!scopes.some((scope) => scope === sendScope || scope === `https://graph.microsoft.com/${sendScope}`)) {
      throw new MailboxSendPermissionError();
    }
  }
  return tokens;
}

export async function mailboxIdentity(provider: MailboxProvider, accessToken: string) {
  const url = provider === "google" ? "https://openidconnect.googleapis.com/v1/userinfo" : "https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName";
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Unable to confirm the mailbox address.");
  const data: unknown = await response.json();
  if (provider === "google") {
    const identity = z.object({ sub: z.string().min(1), email: z.email(), email_verified: z.literal(true) }).parse(data);
    return { subject: identity.sub, email: identity.email.toLowerCase() };
  }
  const identity = z.object({ id: z.string().min(1), mail: z.email().nullish(), userPrincipalName: z.string().optional() }).parse(data);
  if (identity.mail) return { subject: identity.id, email: identity.mail.toLowerCase() };
  const principal = z.email().parse(identity.userPrincipalName);
  if (principal.toLowerCase().includes("#ext#")) throw new Error("No sending mailbox was found for this account.");
  return { subject: identity.id, email: principal.toLowerCase() };
}
