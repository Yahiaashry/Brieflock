export async function encryptDocumentUpload(bytes: BufferSource, hexKey: string) {
  if (!/^[0-9a-f]{64}$/i.test(hexKey)) throw new Error("Invalid document upload key.");
  const keyBytes = Uint8Array.from(hexKey.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes);
  return new Blob([iv, encrypted], { type: "application/octet-stream" });
}
