import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mailboxEncryptionKey } from "@/lib/email/mailbox-config";

export function sealMailboxValue(value: string, purpose: string) {
  const key = mailboxEncryptionKey();
  if (!key) throw new Error("Mailbox encryption is unavailable.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(purpose));
  return Buffer.concat([iv, cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

export function openMailboxValue(value: string, purpose: string) {
  const key = mailboxEncryptionKey();
  if (!key) throw new Error("Mailbox encryption is unavailable.");
  const packet = Buffer.from(value, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", key, packet.subarray(0, 12));
  cipher.setAAD(Buffer.from(purpose));
  cipher.setAuthTag(packet.subarray(-16));
  return Buffer.concat([cipher.update(packet.subarray(12, -16)), cipher.final()]).toString("utf8");
}
