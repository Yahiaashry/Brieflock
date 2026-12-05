import { TRANSFER_KEY_ITERATIONS, TRANSFER_KEY_SALT_BYTES, TRANSFER_PACKET_MAGIC, type TransferKeyMaterial } from "./key-format";

export function generateTransferKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
}

const magic = new TextEncoder().encode(TRANSFER_PACKET_MAGIC);

function packetHeaderLength(packet: ArrayBuffer) {
  const prefix = new Uint8Array(packet, 0, Math.min(packet.byteLength, magic.length));
  return prefix.length === magic.length && magic.every((byte, index) => prefix[index] === byte)
    ? magic.length + TRANSFER_KEY_SALT_BYTES + 12 : 0;
}

export async function deriveDeliveryKey(code: string, packet?: ArrayBuffer) {
  const password = new TextEncoder().encode(code.trim());
  if (packet && packetHeaderLength(packet)) {
    const salt = packet.slice(magic.length, magic.length + TRANSFER_KEY_SALT_BYTES);
    const seed = await crypto.subtle.importKey("raw", password, "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations: TRANSFER_KEY_ITERATIONS },
      seed, { name: "AES-GCM", length: 256 }, false, ["decrypt"],
    );
  }
  const hash = await crypto.subtle.digest("SHA-256", password);
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["decrypt"]);
}

export async function deriveTransferKeyMaterial(code: string): Promise<TransferKeyMaterial> {
  const salt = crypto.getRandomValues(new Uint8Array(TRANSFER_KEY_SALT_BYTES));
  const password = new TextEncoder().encode(code.trim());
  const seed = await crypto.subtle.importKey("raw", password, "PBKDF2", false, ["deriveBits"]);
  const key = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: TRANSFER_KEY_ITERATIONS }, seed, 256,
  );
  const hex = (bytes: Uint8Array) => Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return { salt: hex(salt), key: hex(new Uint8Array(key)) };
}

export async function decryptDeliveryPacket(packet: ArrayBuffer, key: CryptoKey) {
  const headerLength = packetHeaderLength(packet);
  if (headerLength) {
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: packet.slice(headerLength - 12, headerLength),
      additionalData: packet.slice(0, headerLength) }, key, packet.slice(headerLength));
  }
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: packet.slice(0, 12) }, key, packet.slice(12));
}
