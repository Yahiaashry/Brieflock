import { appOrigin } from "@/lib/app-origin";

export const MAILBOX_PROVIDERS = ["google", "microsoft"] as const;
export type MailboxProvider = (typeof MAILBOX_PROVIDERS)[number];

export function isMailboxProvider(value: string): value is MailboxProvider {
  return value === "google" || value === "microsoft";
}

export function mailboxEncryptionKey() {
  const raw = process.env.MAILBOX_TOKEN_KEY;
  if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  const key = Buffer.from(raw, "base64url");
  return key.length === 32 ? key : null;
}

export function mailboxProviderConfig(provider: MailboxProvider) {
  const google = provider === "google";
  const clientId = google ? process.env.GOOGLE_MAIL_CLIENT_ID : process.env.MICROSOFT_MAIL_CLIENT_ID;
  const clientSecret = google ? process.env.GOOGLE_MAIL_CLIENT_SECRET : process.env.MICROSOFT_MAIL_CLIENT_SECRET;
  if (!clientId || !clientSecret || !mailboxEncryptionKey()) return null;
  return {
    clientId,
    clientSecret,
    authorizationUrl: google ? "https://accounts.google.com/o/oauth2/v2/auth" : "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: google ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: google ? "openid email https://www.googleapis.com/auth/gmail.send" : "offline_access User.Read Mail.Send",
    redirectUri: new URL(`/api/mailboxes/${provider}/callback`, appOrigin()).toString(),
  };
}

export function enabledMailboxProviders() {
  return MAILBOX_PROVIDERS.filter((provider) => mailboxProviderConfig(provider));
}
