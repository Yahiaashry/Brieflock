import { pbkdf2, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openKey, openPassphrase, sealKey, sealPassphrase } from "@/lib/crypto/envelope";
import { TRANSFER_KEY_ITERATIONS, TRANSFER_KEY_SALT_BYTES, type TransferKeyMaterial } from "./key-format";

const deriveKey = promisify(pbkdf2);

export type TransferDeliveryKey = { key: Buffer; salt: Buffer };

export async function prepareTransferKey(transferId: string, passphrase: string, material?: TransferKeyMaterial) {
  const salt = material ? Buffer.from(material.salt, "hex") : randomBytes(TRANSFER_KEY_SALT_BYTES);
  const key = material
    ? Buffer.from(material.key, "hex")
    : await deriveKey(passphrase.trim(), salt, TRANSFER_KEY_ITERATIONS, 32, "sha256");
  return {
    wrapped: sealKey(key, `transfer:${transferId}`),
    salt: salt.toString("base64url"),
    wrappedPassphrase: sealPassphrase(passphrase, transferId),
  };
}

export async function loadTransferPassphrase(supabase: SupabaseClient, transferId: string) {
  const { data, error } = await supabase.from("transfer_delivery_keys").select("wrapped_passphrase")
    .eq("transfer_id", transferId).single<{ wrapped_passphrase: string | null }>();
  if (error || !data?.wrapped_passphrase) throw new Error("Unable to load the transfer passphrase.");
  return openPassphrase(data.wrapped_passphrase, transferId);
}

export async function loadTransferKey(supabase: SupabaseClient, transferId: string): Promise<TransferDeliveryKey> {
  const { data, error } = await supabase.from("transfer_delivery_keys").select("wrapped_key, salt")
    .eq("transfer_id", transferId).single<{ wrapped_key: string; salt: string }>();
  if (error || !data) throw new Error("Unable to load the transfer encryption key.");
  const salt = Buffer.from(data.salt, "base64url");
  if (salt.length !== TRANSFER_KEY_SALT_BYTES) throw new Error("Invalid transfer key salt.");
  return { key: openKey(data.wrapped_key, `transfer:${transferId}`), salt };
}
