import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import { buildTransferAttachments } from "./transfer-attachments";
import { decryptDeliveryPacket, deriveDeliveryKey, deriveTransferKeyMaterial } from "@/lib/transfers/delivery-browser";
import { loadTransferKey, loadTransferPassphrase, prepareTransferKey } from "@/lib/transfers/keys";

vi.mock("@/lib/storage", () => ({
  createReadUrl: vi.fn(async () => ({ signedUrl: "https://storage.example.test/document" })),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("attaches only matching downloadable PDFs and unlocks new and legacy packets", async () => {
  const pdf = "%PDF-1.7\nSynthetic test";
  const row = {
    id: "document-3", case_id: "case-1", firm_id: "firm-1", filename: "case.pdf",
    storage_path: "private.pdf", security_level: 3, scan_status: "clean",
    size_bytes: Buffer.byteLength(pdf), sha256: createHash("sha256").update(pdf).digest("hex"),
  };
  const items = [{ document: row }, { document: { ...row, id: "document-2", security_level: 2 } }];
  const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), returns: vi.fn() };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockReturnValue(query);
  query.returns.mockResolvedValue({ data: items, error: null });
  const supabase = { from: () => query } as unknown as SupabaseClient;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(pdf)));

  const input = { transferId: "transfer-1", caseItem: { id: "case-1", firm_id: "firm-1", allow_l3_download: false }, clearance: 3 as const, code: "test-case-code" };
  expect(await buildTransferAttachments(supabase, input)).toEqual({ attachments: [], portalOnly: 1 });
  input.caseItem.allow_l3_download = true;
  const { attachments } = await buildTransferAttachments(supabase, input);
  const [file] = attachments;
  expect(attachments).toHaveLength(1);
  expect(file.filename).toBe("case.pdf.brieflock");
  expect(file.content.toString()).not.toContain(pdf);
  const packet = Uint8Array.from(file.content).buffer;
  expect(new TextDecoder().decode(await decryptDeliveryPacket(packet, await deriveDeliveryKey(input.code)))).toBe(pdf);
  expect(await buildTransferAttachments(supabase, input)).toEqual({ attachments, portalOnly: 0 });

  const passphrase = " the sender’s  synthetic 🔑 passphrase ";
  vi.stubEnv("BRIEFLOCK_ENCRYPTION_MASTER_KEY", randomBytes(32).toString("hex"));
  const material = await deriveTransferKeyMaterial(passphrase);
  const { wrapped, salt, wrappedPassphrase } = await prepareTransferKey(input.transferId, passphrase, material);
  const keyQuery = {
    select: () => keyQuery, eq: () => keyQuery,
    single: async () => ({ data: { wrapped_key: wrapped, salt, wrapped_passphrase: wrappedPassphrase }, error: null }),
  };
  const keyStore = { from: () => keyQuery } as unknown as SupabaseClient;
  const keyedInput = { ...input, code: await loadTransferKey(keyStore, input.transferId) };
  const [keyed] = (await buildTransferAttachments(supabase, keyedInput)).attachments;
  const [retry] = (await buildTransferAttachments(supabase, keyedInput)).attachments;
  expect(keyed.content).not.toEqual(retry.content);
  expect(keyed.content.toString()).not.toContain(pdf);
  const keyedPacket = Uint8Array.from(keyed.content).buffer;
  const recoveredPassphrase = await loadTransferPassphrase(keyStore, input.transferId);
  expect(recoveredPassphrase).toBe(passphrase);
  await expect(loadTransferPassphrase(keyStore, "a different transfer")).rejects.toThrow();
  const rightKey = await deriveDeliveryKey(recoveredPassphrase, keyedPacket);
  const wrongKey = await deriveDeliveryKey("a different synthetic passphrase", keyedPacket);
  expect(new TextDecoder().decode(await decryptDeliveryPacket(keyedPacket, rightKey))).toBe(pdf);
  await expect(decryptDeliveryPacket(keyedPacket, wrongKey)).rejects.toThrow();
  new Uint8Array(keyedPacket)[keyedPacket.byteLength - 1] ^= 1;
  await expect(decryptDeliveryPacket(keyedPacket, rightKey)).rejects.toThrow();
});
