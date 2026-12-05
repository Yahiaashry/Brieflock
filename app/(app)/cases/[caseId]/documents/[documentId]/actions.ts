"use server";

import { serverApi, ApiClientError } from "@/lib/api/server";

type ContentAuthorization = { signed_url: string } | { encrypted_transfer_id: string };

export async function requestDownloadAction(
  documentId: string,
): Promise<{ ok: true; url: string } | { ok: false; code: string }> {
  try {
    const result = await serverApi<ContentAuthorization>(
      `/documents/${documentId}/content?disposition=download`,
    );
    if ("encrypted_transfer_id" in result) return { ok: false, code: "UNLOCK_REQUIRED" };
    return { ok: true, url: result.signed_url };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof ApiClientError ? error.code : "INTERNAL",
    };
  }
}
