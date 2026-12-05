import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import { sealMailboxValue } from "./mailbox-crypto";
import { mailboxConsentUrl } from "./mailbox-oauth";
import { mailboxTokenPurpose, sendFromMailbox } from "./sender-mailbox";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each(["google", "microsoft"] as const)("sends through %s using the connected mailbox and keeps the attachment", async (provider) => {
  vi.stubEnv("MAILBOX_TOKEN_KEY", Buffer.alloc(32, 7).toString("base64url"));
  vi.stubEnv("GOOGLE_MAIL_CLIENT_ID", "test-client");
  vi.stubEnv("GOOGLE_MAIL_CLIENT_SECRET", "test-secret");
  vi.stubEnv("MICROSOFT_MAIL_CLIENT_ID", "test-client");
  vi.stubEnv("MICROSOFT_MAIL_CLIENT_SECRET", "test-secret");
  const authUrl = mailboxConsentUrl(provider, "state-value", "pkce-verifier");
  expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
  expect(authUrl.searchParams.get("state")).toBe("state-value");

  const mailbox = { id: "mailbox-1", user_id: "owner-1", provider, provider_subject: "provider-user", email: "sender@example.test", refresh_token: "", disconnected_at: null };
  const purpose = mailboxTokenPurpose(mailbox.user_id, provider, mailbox.provider_subject);
  mailbox.refresh_token = sealMailboxValue("stored-refresh", purpose);
  expect(mailbox.refresh_token).not.toContain("stored-refresh");
  const supabase = { from: (table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === "profiles" ? { is_active: true } : mailbox, error: null }) }) }),
  }) } as unknown as SupabaseClient;
  const accepted = provider === "google" ? Response.json({ id: "gmail-message-id" }) : new Response(null, { status: 202 });
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ access_token: "actor-access-token" })).mockResolvedValueOnce(accepted);
  vi.stubGlobal("fetch", fetchMock);

  await sendFromMailbox(supabase, mailbox.id, {
    to: "recipient@another-provider.test", subject: "Sample delivery", text: "Review the attachment.", noticeId: "notice-1",
    attachments: [{ filename: "sample.pdf.brieflock", content: Buffer.from("encrypted test bytes") }],
  });
  const [, refresh] = fetchMock.mock.calls[0];
  expect(refresh?.redirect).toBe("manual");
  expect(new URLSearchParams(String(refresh?.body)).get("refresh_token")).toBe("stored-refresh");
  const [url, send] = fetchMock.mock.calls[1];
  expect(send?.redirect).toBe("manual");
  expect(new Headers(send?.headers).get("Authorization")).toBe("Bearer actor-access-token");
  const encoded = provider === "google" ? JSON.parse(String(send?.body)).raw : String(send?.body);
  const mime = Buffer.from(encoded, provider === "google" ? "base64url" : "base64").toString("utf8");
  expect(String(url)).toContain(provider === "google" ? "gmail.googleapis.com" : "graph.microsoft.com");
  expect(mime).toContain("From: sender@example.test");
  expect(mime).toContain("To: recipient@another-provider.test");
  expect(mime).toContain("sample.pdf.brieflock");
});
