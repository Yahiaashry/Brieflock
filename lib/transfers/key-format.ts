export const MIN_TRANSFER_KEY_LENGTH = 16;
export const MAX_TRANSFER_KEY_LENGTH = 128;
export const TRANSFER_KEY_ITERATIONS = 600_000;
export const TRANSFER_KEY_SALT_BYTES = 16;
export const TRANSFER_PACKET_MAGIC = "BriefLock-AES-v2";
export const TRANSFER_PACKET_OVERHEAD = TRANSFER_PACKET_MAGIC.length + TRANSFER_KEY_SALT_BYTES + 12 + 16;

export type TransferKeyMaterial = { key: string; salt: string };

export function validTransferKey(value: string) {
  return value.trim().length >= MIN_TRANSFER_KEY_LENGTH && value.length <= MAX_TRANSFER_KEY_LENGTH &&
    !/[\p{Cc}\p{Cs}]/u.test(value);
}
