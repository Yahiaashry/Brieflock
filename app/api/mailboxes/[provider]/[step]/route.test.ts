import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openMailboxValue } from "@/lib/email/mailbox-crypto";
import { mailboxTokenPurpose } from "@/lib/email/sender-mailbox";
import { GET } from "./route";

const { saveMailbox } = vi.hoisted(() => ({ saveMailbox: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ adminClient: () => ({ rpc: saveMailbox }) }));
vi.mock("@/lib/auth/server", () => ({
  getServerAuth: async () => ({
    profile: { id: "10000000-0000-4000-8000-000000000001", is_active: true },
  }),
}));

const origin = "https://brief.test";
const connectParams = { params: Promise.resolve({ provider: "google", step: "connect" }) };
const callbackParams = { params: Promise.resolve({ provider: "google", step: "callback" }) };

beforeEach(() => {
  saveMailbox.mockReset();
  saveMailbox.mockResolvedValue({ error: null });
  vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
  vi.stubEnv("GOOGLE_MAIL_CLIENT_ID", "test-client");
  vi.stubEnv("GOOGLE_MAIL_CLIENT_SECRET", "test-secret");
  vi.stubEnv("MAILBOX_TOKEN_KEY", Buffer.alloc(32, 7).toString("base64url"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function callbackRequest(query: string, withCookie = true) {
  const connect = await GET(new NextRequest(`${origin}/api/mailboxes/google/connect`), connectParams);
  const { searchParams } = new URL(connect.headers.get("location")!);
  const cookie = connect.headers.getSetCookie()[0].split(";", 1)[0];
  const callback = new URL(`${origin}/api/mailboxes/google/callback?${query}`);
  callback.searchParams.set("state", searchParams.get("state")!);

  return new NextRequest(callback, {
    headers: withCookie ? { cookie } : {},
  });
}

it.each([
  { query: "error=access_denied", withCookie: true, expected: "denied" },
  { query: "error=temporarily_unavailable", withCookie: true, expected: "authorization-failed" },
  { query: "error=access_denied", withCookie: false, expected: "expired" },
  { query: "code=example-code", withCookie: true, expected: "send-permission" },
])("reports $expected for a Gmail callback", async ({ query, withCookie, expected }) => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ access_token: "test-token", scope: "openid email" }));
  vi.stubGlobal("fetch", fetchMock);
  const response = await GET(await callbackRequest(query, withCookie), callbackParams);

  expect(new URL(response.headers.get("location")!).searchParams.get("status")).toBe(expected);
  expect(fetchMock).toHaveBeenCalledTimes(expected === "send-permission" ? 1 : 0);
});

it.each([
  ["invalid_client", "provider-config"],
  ["invalid_grant", "code-rejected"],
])("distinguishes Google's %s error", async (error, status) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error }, { status: 400 })));
  const response = await GET(await callbackRequest("code=example-code"), callbackParams);
  expect(new URL(response.headers.get("location")!).searchParams.get("status")).toBe(status);
  expect(saveMailbox).not.toHaveBeenCalled();
});

it("saves the verified Gmail address and seals the refresh token", async () => {
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh", scope: "openid email https://www.googleapis.com/auth/gmail.send" }))
    .mockResolvedValueOnce(Response.json({ sub: "google-subject", email: "Sender@example.test", email_verified: true }));
  vi.stubGlobal("fetch", fetchMock);
  const response = await GET(await callbackRequest("code=example-code"), callbackParams);
  expect(new URL(response.headers.get("location")!).searchParams.get("status")).toBe("connected");
  expect(fetchMock.mock.calls.map(([, init]) => init?.redirect)).toEqual(["manual", "manual"]);
  const [name, input] = saveMailbox.mock.calls[0];
  expect(name).toBe("save_sender_mailbox");
  expect(input.mailbox_email).toBe("sender@example.test");
  const purpose = mailboxTokenPurpose(input.owner_key, "google", "google-subject");
  expect(openMailboxValue(input.sealed_token, purpose)).toBe("refresh");
});

it("rejects a redirect from the Gmail token endpoint without making another request", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, {
    status: 307, headers: { Location: "https://redirect.example.test/token" },
  }));
  vi.stubGlobal("fetch", fetchMock);
  const response = await GET(await callbackRequest("code=example-code"), callbackParams);
  expect(new URL(response.headers.get("location")!).searchParams.get("status")).toBe("token-failed");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(saveMailbox).not.toHaveBeenCalled();
});
