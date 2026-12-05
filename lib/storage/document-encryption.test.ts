import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import { openKey, sealKey } from "@/lib/crypto/envelope";
import { decryptStoredDocument, documentStorageKey } from "./document-encryption";
import { encryptDocumentUpload } from "./document-encryption-browser";

afterEach(() => vi.unstubAllEnvs());

it("wraps each firm's key and opens browser-encrypted PDFs only with the matching document key", async () => {
  vi.stubEnv("BRIEFLOCK_ENCRYPTION_MASTER_KEY", randomBytes(32).toString("hex"));
  const firmKeys = {
    first: sealKey(randomBytes(32), "firm-documents:first"),
    second: sealKey(randomBytes(32), "firm-documents:second"),
  };
  expect(() => openKey(firmKeys.first, "firm-documents:second")).toThrow();
  const supabase = { from: () => ({ select: () => ({ eq: (_: string, firm: keyof typeof firmKeys) => ({
    maybeSingle: async () => ({ data: { wrapped_key: firmKeys[firm] }, error: null }),
  }) }) }) } as unknown as SupabaseClient;
  const key = await documentStorageKey(supabase, "first", "document");
  const wrongFirm = await documentStorageKey(supabase, "second", "document");
  const wrongDocument = await documentStorageKey(supabase, "first", "another-document");
  const pdf = new TextEncoder().encode("%PDF-1.7\nSynthetic case file\n%%EOF");
  const encrypt = async () => Buffer.from(await (await encryptDocumentUpload(pdf, key.toString("hex"))).arrayBuffer());
  const ciphertext = await encrypt();
  expect(ciphertext.subarray(0, 12)).not.toEqual((await encrypt()).subarray(0, 12));
  expect(ciphertext.includes(Buffer.from(pdf))).toBe(false);
  expect(decryptStoredDocument(ciphertext, key)).toEqual(Buffer.from(pdf));
  expect(() => decryptStoredDocument(ciphertext, wrongFirm)).toThrow();
  expect(() => decryptStoredDocument(ciphertext, wrongDocument)).toThrow();
  ciphertext[ciphertext.length - 1] ^= 1;
  expect(() => decryptStoredDocument(ciphertext, key)).toThrow();
});
