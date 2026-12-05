import { createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openKey, sealKey } from "@/lib/crypto/envelope";
import { createReadUrl, downloadObject } from "@/lib/storage";
import type { DocumentRecord } from "@/lib/types";

export async function documentStorageKey(supabase: SupabaseClient, firmId: string, documentId: string, initialize = false) {
  const context = `firm-documents:${firmId}`;
  const lookup = () => supabase.from("firm_document_keys").select("wrapped_key")
    .eq("firm_id", firmId).maybeSingle<{ wrapped_key: string }>();
  let result = await lookup();
  if (result.error) throw new Error("Unable to load the firm document key.");
  if (!result.data && initialize) {
    const { error } = await supabase.from("firm_document_keys").insert({
      firm_id: firmId, wrapped_key: sealKey(randomBytes(32), context),
    });
    if (error && error.code !== "23505") throw new Error("Unable to create the firm document key.");
    result = await lookup();
  }
  if (result.error || !result.data) throw new Error("Unable to load the firm document key.");
  const firmKey = openKey(result.data.wrapped_key, context);
  return Buffer.from(hkdfSync("sha256", firmKey, documentId, "BriefLock document storage v1", 32));
}

export function decryptStoredDocument(packet: Buffer, key: Buffer) {
  if (packet.length < 28) throw new Error("Invalid encrypted PDF.");
  const decipher = createDecipheriv("aes-256-gcm", key, packet.subarray(0, 12));
  decipher.setAuthTag(packet.subarray(-16));
  const bytes = decipher.update(packet.subarray(12, -16));
  decipher.final();
  return bytes;
}

export async function openDocumentSource(supabase: SupabaseClient, document: DocumentRecord) {
  if (document.storage_encrypted) {
    const key = await documentStorageKey(supabase, document.firm_id, document.id);
    const bytes = decryptStoredDocument(await downloadObject(supabase, document.storage_path), key);
    if (bytes.length !== document.size_bytes || createHash("sha256").update(bytes).digest("hex") !== document.sha256) {
      throw new Error("Document failed its integrity check.");
    }
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  }
  const { signedUrl } = await createReadUrl(supabase, {
    storagePath: document.storage_path, disposition: "view", filename: document.filename,
  });
  const response = await fetch(signedUrl, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!response.ok || !response.body) throw new Error("Unable to read the document.");
  return response.body;
}
