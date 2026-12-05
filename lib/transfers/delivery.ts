import { createCipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { appOrigin } from "@/lib/app-origin";
import { demoSignupEnabled, isDemoAccountEmail } from "@/lib/auth/demo-account";
import { env } from "@/lib/env";
import { TRANSFER_PACKET_MAGIC } from "./key-format";
import type { TransferDeliveryKey } from "./keys";

export function usesDemoDelivery(email: string) {
  const host = new URL(appOrigin()).hostname;
  return (demoSignupEnabled() && isDemoAccountEmail(email)) ||
    (["localhost", "127.0.0.1", "[::1]"].includes(host) && email.endsWith(".test"));
}

export function deliveryCode(transferId: string, recipientId: string) {
  return createHmac("sha256", env().CRON_SECRET)
    .update(`brieflock:transfer-email:v1:${transferId}:${recipientId}`)
    .digest().subarray(0, 16).toString("base64url");
}

export function encryptDelivery(source: ReadableStream<Uint8Array>, secret: string | TransferDeliveryKey, legacyIv?: Buffer) {
  const legacy = typeof secret === "string";
  const iv = (legacy ? legacyIv : undefined) ?? randomBytes(12);
  const key = legacy ? createHash("sha256").update(secret, "utf8").digest() : secret.key;
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const header = legacy ? iv : Buffer.concat([Buffer.from(TRANSFER_PACKET_MAGIC), secret.salt, iv]);
  if (!legacy) cipher.setAAD(header);
  const reader = source.getReader();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(header);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (!done) {
        controller.enqueue(cipher.update(value));
        return;
      }
      const final = cipher.final();
      if (final.length) controller.enqueue(final);
      controller.enqueue(cipher.getAuthTag());
      controller.close();
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export function attachmentIv(code: string, documentId: string, sha256: string) {
  return createHmac("sha256", code).update(`brieflock:email-attachment:v1:${documentId}:${sha256}`).digest().subarray(0, 12);
}
