import { createHash, webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encryptDelivery } from "./delivery";

async function decrypt(packet: ArrayBuffer, code: string) {
  const key = await webcrypto.subtle.importKey(
    "raw", createHash("sha256").update(code).digest(), "AES-GCM", false, ["decrypt"],
  );
  return webcrypto.subtle.decrypt({ name: "AES-GCM", iv: packet.slice(0, 12) }, key, packet.slice(12));
}

describe("encrypted transfer delivery", () => {
  it("streams ciphertext that rejects the wrong code and modified bytes", async () => {
    const contents = "%PDF-1.7\nSynthetic transfer test.";
    const code = "a-recipient-specific-code";
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Buffer.from(contents.slice(0, 9)));
        controller.enqueue(Buffer.from(contents.slice(9)));
        controller.close();
      },
    });
    const packet = await new Response(encryptDelivery(source, code)).arrayBuffer();
    expect(new TextDecoder().decode(packet)).not.toContain(contents);
    await expect(decrypt(packet, "incorrect-code")).rejects.toThrow();
    expect(new TextDecoder().decode(await decrypt(packet, code))).toBe(contents);
    const changed = new Uint8Array(packet.slice(0));
    changed[15] ^= 1;
    await expect(decrypt(changed.buffer, code)).rejects.toThrow();
  });
});
