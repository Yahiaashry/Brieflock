import { expect, it, vi } from "vitest";
import { POST } from "./route";

const fixtures = vi.hoisted(() => ({
  from: vi.fn(),
  activeMailbox: vi.fn(),
  caseId: "d87adfab-aec4-42e0-9e83-24b76b70d5bd",
  toFirmId: "65a38039-d584-44a0-82b5-b8424c38d121",
  recipientId: "f887acb6-467b-401f-8eda-39f436f400bf",
  documentId: "c63f0e36-ce75-4a83-99ba-7715cb0c5af4",
}));

vi.mock("@/lib/auth/server", () => ({
  getServerAuth: async () => ({ profile: { id: "sender", is_active: true, firm_id: "sender-firm", clearance_level: 2 } }),
}));
vi.mock("@/lib/access/cases", () => ({
  loadCaseAccess: async () => ({
    caseRecord: { id: fixtures.caseId, firm_id: "sender-firm", status: "active" }, membership: { role: "lead" },
  }),
}));
vi.mock("@/lib/email/mailbox-config", () => ({ enabledMailboxProviders: () => [] }));
vi.mock("@/lib/email/sender-mailbox", () => ({ activeSenderMailbox: fixtures.activeMailbox }));
vi.mock("@/lib/supabase/admin", () => ({ adminClient: () => ({ from: fixtures.from }) }));

it("previews a real recipient and the attachment with no provider configured", async () => {
  const recipient = { id: fixtures.recipientId, email: "recipient@example.com", full_name: "Recipient", clearance_level: 2 };
  const document = {
    id: fixtures.documentId, filename: "sample.pdf", case_id: fixtures.caseId, firm_id: "sender-firm",
    security_level: 2, scan_status: "clean", size_bytes: 100, sha256: "sample-hash",
  };
  fixtures.from.mockImplementation((table: string) => {
    const rows = table === "profiles" ? [recipient] : [document];
    const query = {
      select: () => query, in: () => query, eq: () => query, is: () => query, order: () => query,
      returns: async () => ({ data: rows, error: null }),
      single: async () => ({ data: { name: "Sender Firm" }, error: null }),
    };
    return query;
  });
  const response = await POST(new Request("https://example.com/api/v1/transfers/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      case_id: fixtures.caseId, to_firm_id: fixtures.toFirmId, recipient_user_ids: [fixtures.recipientId],
      document_ids: [fixtures.documentId], message: "Review the sample.",
    }),
  }));

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    from: null,
    recipients: [expect.objectContaining({ email: recipient.email, text: expect.stringContaining("sample.pdf.brieflock") })],
  });
  expect(fixtures.activeMailbox).not.toHaveBeenCalled();
});
