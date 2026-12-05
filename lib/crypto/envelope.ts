import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

function masterKey() {
  const encoded = process.env.BRIEFLOCK_ENCRYPTION_MASTER_KEY;
  if (!encoded || !/^[a-f0-9]{64}$/i.test(encoded)) {
    throw new Error("BRIEFLOCK_ENCRYPTION_MASTER_KEY must be a 32-byte hex key.");
  }
  return Buffer.from(encoded, "hex");
}

function sealEnvelope(value: Buffer, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  cipher.setAAD(Buffer.from(context));
  return Buffer.concat([iv, cipher.update(value), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

function openEnvelope(wrapped: string, context: string) {
  const packet = Buffer.from(wrapped, "base64url");
  if (packet.length < 28) throw new Error("Invalid encrypted envelope.");
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), packet.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(packet.subarray(-16));
  return Buffer.concat([decipher.update(packet.subarray(12, -16)), decipher.final()]);
}

export function sealKey(key: Buffer, context: string) {
  return sealEnvelope(key, context);
}

export function openKey(wrapped: string, context: string) {
  const key = openEnvelope(wrapped, context);
  if (key.length !== 32) throw new Error("Invalid wrapped key.");
  return key;
}

export function sealPassphrase(passphrase: string, transferId: string) {
  return sealEnvelope(Buffer.from(passphrase, "utf8"), `transfer-passphrase:${transferId}`);
}

export function openPassphrase(wrapped: string, transferId: string) {
  return openEnvelope(wrapped, `transfer-passphrase:${transferId}`).toString("utf8");
}

export function signDocumentUrl(documentId: string, disposition: string, expires: number) {
  const key = Buffer.from(hkdfSync("sha256", masterKey(), Buffer.alloc(0), "BriefLock content URL signing v1", 32));
  return createHmac("sha256", key).update(`${documentId}:${disposition}:${expires}`).digest();
}
