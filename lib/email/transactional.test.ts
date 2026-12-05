import { afterEach, describe, expect, it, vi } from "vitest";
import { createTransport } from "nodemailer";
import { emailIsConfigured, sendTransactionalEmail } from "./transactional";
import { transferDeliveryEmail } from "./transfer-template";

const sendMail = vi.hoisted(() => vi.fn());
vi.mock("nodemailer", () => ({ createTransport: vi.fn(() => ({ sendMail })) }));

const note = {
  to: "recipient@example.test",
  subject: "Test invitation",
  text: "Sign in to view your invitation.",
  idempotencyKey: "test-invitation",
};

describe("transactional email", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("sends through the configured SMTP sender when Resend is absent", async () => {
    vi.stubEnv("RESEND_API_KEY", undefined);
    vi.stubEnv("BRIEFLOCK_EMAIL_FROM", "sender@example.test");
    vi.stubEnv("BRIEFLOCK_SMTP_HOST", "smtp.example.test");
    vi.stubEnv("BRIEFLOCK_SMTP_PORT", "465");
    vi.stubEnv("BRIEFLOCK_SMTP_USER", "sender@example.test");
    vi.stubEnv("BRIEFLOCK_SMTP_PASSWORD", "test-password");
    sendMail.mockResolvedValue({ accepted: [note.to] });

    expect(emailIsConfigured()).toBe(true);
    expect(await sendTransactionalEmail(note)).toBe("sent");
    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: "smtp.example.test", port: 465, secure: true,
    }));
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: note.to }));
  });

  it("reports missing mail configuration without opening a connection", async () => {
    vi.stubEnv("RESEND_API_KEY", undefined);
    vi.stubEnv("BRIEFLOCK_EMAIL_FROM", undefined);
    expect(emailIsConfigured()).toBe(false);
    expect(await sendTransactionalEmail(note)).toBe("unconfigured");
    expect(createTransport).not.toHaveBeenCalled();
  });

  it("sends the formatted transfer email and its plain-text version through SMTP", async () => {
    vi.stubEnv("RESEND_API_KEY", undefined);
    vi.stubEnv("BRIEFLOCK_EMAIL_FROM", "sender@example.test");
    vi.stubEnv("BRIEFLOCK_SMTP_HOST", "smtp.example.test");
    vi.stubEnv("BRIEFLOCK_SMTP_USER", "sender@example.test");
    vi.stubEnv("BRIEFLOCK_SMTP_PASSWORD", "test-password");
    sendMail.mockResolvedValue({ accepted: [note.to] });
    const message = transferDeliveryEmail("https://example.test/transfers/demo", "example-code", "Smith & Partners");
    expect(await sendTransactionalEmail({ ...note, ...message })).toBe("sent");
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining("example-code"),
      html: expect.stringContaining("Smith &amp; Partners"),
    }));
  });

  it("sends the formatted email to Resend with a stable retry identifier", async () => {
    vi.stubEnv("RESEND_API_KEY", "resend-test-key");
    vi.stubEnv("BRIEFLOCK_EMAIL_FROM", "sender@example.test");
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", request);
    const message = transferDeliveryEmail("https://example.test/transfers/demo", null, "Smith & Partners", {
      note: "Please review <section A>.", attachmentNames: ["case.pdf.brieflock"],
    });
    const attachments = [{ filename: "case.pdf.brieflock", content: Buffer.from("test ciphertext") }];
    expect(await sendTransactionalEmail({ ...note, ...message, attachments })).toBe("sent");
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(new Headers(init?.headers).get("idempotency-key")).toBe(note.idempotencyKey);
    const body = JSON.parse(String(init?.body));
    expect(body.to).toEqual([note.to]);
    expect(body.html).toContain("Please review &lt;section A&gt;.");
    expect(body.html).not.toContain(">Unlock code<");
    expect(body.text).toContain("https://example.test/transfers/demo");
    expect(body.attachments).toEqual([{
      filename: "case.pdf.brieflock", content: attachments[0].content.toString("base64"), content_type: "application/octet-stream",
    }]);
    const unlocked = transferDeliveryEmail("https://example.test/transfers/demo", "example-code", "Smith & Partners", { unlockEmail: true });
    expect(unlocked.text).toContain("Unlock code: example-code");
    expect(unlocked.html).toContain("https://example.test/unlock-attachment");
  });
});
