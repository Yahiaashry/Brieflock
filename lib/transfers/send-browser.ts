import { transitionTransferAction } from "@/app/(app)/transfers/actions";
import { deriveTransferKeyMaterial } from "./delivery-browser";

export async function sendTransferFromBrowser(transferId: string, encryptionKey: string) {
  try {
    const material = await deriveTransferKeyMaterial(encryptionKey);
    return await transitionTransferAction(transferId, "send", encryptionKey, material);
  } catch {
    return { ok: false, error: "Unable to prepare the encryption key. Try again in a secure browser session." };
  }
}
