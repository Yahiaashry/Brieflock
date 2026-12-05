import { beforeEach, expect, it, vi } from "vitest";
import { processWorkspaceNotices } from "./outbox";

const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  send: vi.fn(),
  sendFromMailbox: vi.fn(),
  attachments: vi.fn(),
  loadKey: vi.fn(),
  loadPassphrase: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ adminClient: mocks.client }));
vi.mock("@/lib/email/transactional", () => ({ emailIsConfigured: () => true, sendTransactionalEmail: mocks.send }));
vi.mock("@/lib/email/sender-mailbox", () => ({ sendFromMailbox: mocks.sendFromMailbox }));
vi.mock("@/lib/email/transfer-attachments", async (importOriginal) => ({
  ...await importOriginal<typeof import("./transfer-attachments")>(),
  buildTransferAttachments: mocks.attachments,
}));
vi.mock("@/lib/transfers/delivery", () => ({ usesDemoDelivery: () => false, deliveryCode: () => "sample-unlock-code" }));
vi.mock("@/lib/transfers/keys", () => ({ loadTransferKey: mocks.loadKey, loadTransferPassphrase: mocks.loadPassphrase }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.send.mockResolvedValue("sent");
  mocks.attachments.mockResolvedValue({ attachments: [{ filename: "test.pdf.brieflock", content: Buffer.from("ciphertext") }], portalOnly: 0 });
});

it.each(["legacy", "manual", "delivered"])("emails encrypted attachments in %s mode", async (mode) => {
  const person = { id: "recipient", email: "recipient@example.test", is_active: true, firm_id: "receiver-firm", clearance_level: 2 };
  const notice = { id: "823fc724-bfaa-4e9a-9919-8927668bf212", topic: "sent", reference_id: "83c12bea-c363-46a7-a48c-30d49a37d2e5", attempts: 1, email: person.email };
  const transfer = { status: "sent", message: "Review section A.", to_firm_id: person.firm_id, recipient_user_ids: [person.id], email_protected: true, attachment_delivery: true, sender_key_required: mode !== "legacy", recipient_key_delivery: mode === "delivered", sender_mailbox_id: mode === "delivered" ? "connected-mailbox" : null, sender_mailbox_required: mode === "delivered", sender: { name: "Example Firm" }, matter: { id: "matter" } };
  const key = { key: Buffer.alloc(32, 42), salt: Buffer.alloc(16, 24) };
  mocks.loadKey.mockResolvedValue(key);
  const passphrase = "Sender  key with <&>";
  mocks.loadPassphrase.mockResolvedValue(passphrase);
  const acknowledge = vi.fn();
  const query = (value: object) => {
    const data = { data: value, error: null };
    const chain = { select: vi.fn(), eq: vi.fn(), update: vi.fn(), maybeSingle: vi.fn(), single: vi.fn(), then: (resolve: (result: typeof data) => unknown) => Promise.resolve(data).then(resolve) };
    chain.select.mockReturnValue(chain);
    chain.eq.mockReturnValue(chain);
    chain.update.mockImplementation(() => { acknowledge(); return chain; });
    chain.maybeSingle.mockResolvedValue(data);
    chain.single.mockResolvedValue(data);
    return chain;
  };
  mocks.client.mockReturnValue({ rpc: async () => ({ data: [notice], error: null }), from: (table: string) => query(table === "transfers" ? transfer : { profile: person }) });
  const transport = mode === "delivered" ? mocks.sendFromMailbox : mocks.send;
  const messageAt = (index: number) => transport.mock.calls[index][mode === "delivered" ? 2 : 0];

  if (mode === "delivered") {
    transport.mockRejectedValueOnce(new Error("Mailbox provider rejected the request."));
    expect(await processWorkspaceNotices()).toEqual({ delivered: 0, failed: 1, skipped: 0 });
    expect(acknowledge).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    transport.mockClear();
  }
  expect(await processWorkspaceNotices()).toEqual({ delivered: 1, failed: 0, skipped: 0 });
  expect(messageAt(0)).toMatchObject({
    to: person.email, text: expect.stringContaining("Review section A."), attachments: expect.arrayContaining([expect.objectContaining({ filename: "test.pdf.brieflock" })]),
  });
  expect(messageAt(0).text).not.toContain("sample-unlock-code");
  if (mode !== "legacy") {
    expect(mocks.attachments).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ code: key }));
    for (const body of [messageAt(0).text, messageAt(0).html]) {
      expect(body).toContain("AES-256-GCM");
      expect(body).toContain(mode === "delivered" ? "separate email" : "separate channel");
      expect(body).toContain(`/transfers/${notice.reference_id}`);
      expect(body).toContain("/unlock-attachment");
      expect(body).not.toContain(key.key.toString("hex"));
      expect(body).not.toContain(passphrase);
    }
  }

  notice.topic = "unlock_code";
  expect(await processWorkspaceNotices()).toEqual({ delivered: 0, failed: 0, skipped: 1 });
  expect(transport).toHaveBeenCalledTimes(1);
  transfer.status = "accepted";
  await processWorkspaceNotices();
  if (mode === "legacy") {
    expect(messageAt(1).text).toContain("sample-unlock-code");
    expect(messageAt(1).attachments).toBeUndefined();
  }
  if (mode === "delivered") {
    expect(transport.mock.calls[1][1]).toBe("connected-mailbox");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(messageAt(1)).toMatchObject({
      to: person.email, subject: "Your BriefLock encryption key",
      text: expect.stringContaining(passphrase),
      html: expect.stringContaining("Sender  key with &lt;&amp;&gt;"),
    });
    expect(messageAt(1).attachments).toBeUndefined();
  }
  transfer.status = "revoked";
  await processWorkspaceNotices();
  expect(transport).toHaveBeenCalledTimes(mode === "manual" ? 1 : 2);
  expect(mocks.loadPassphrase).toHaveBeenCalledTimes(mode === "delivered" ? 1 : 0);
});
