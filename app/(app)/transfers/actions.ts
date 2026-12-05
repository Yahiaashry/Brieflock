"use server";

import { revalidatePath } from "next/cache";
import { serverApi, ApiClientError } from "@/lib/api/server";
import type { CaseWithMeta, TransferWithMeta } from "@/lib/types";
import { requireServerProfile } from "@/lib/auth/server";
import type { TransferComposerOptions } from "@/lib/transfers/composer";
import type { TransferKeyMaterial } from "@/lib/transfers/key-format";

export interface TransferActionResult {
  ok: boolean;
  error?: string;
  id?: string;
  emailQueued?: boolean;
}

function failure(error: unknown): TransferActionResult {
  return {
    ok: false,
    error:
      error instanceof ApiClientError
        ? error.message
        : "The request could not be completed.",
  };
}

export async function loadTransferComposer(): Promise<TransferComposerOptions | null> {
  const { profile } = await requireServerProfile();
  try {
    const [cases, firms] = await Promise.all([
      serverApi<{ data: CaseWithMeta[] }>(`/cases?scope=${profile.role === "firm_admin" ? "firm" : "mine"}&limit=100&include=documents`),
      serverApi<{ data: TransferComposerOptions["firms"] }>("/firms/directory"),
    ]);
    return {
      cases: cases.data.filter((item) => item.firm_id === profile.firm_id && item.status !== "archived" &&
        item.members.some((member) => member.user_id === profile.id && member.role !== "external"))
        .map(({ id, title, case_reference, documents }) => ({ id, title, case_reference, documents: documents ?? [] })),
      firms: firms.data,
    };
  } catch (error) {
    console.error("Unable to load transfer setup.", error);
    return null;
  }
}

export async function createTransferAction(input: {
  case_id: string;
  to_firm_id: string;
  recipient_user_ids: string[];
  document_ids: string[];
  message: string | null;
}): Promise<TransferActionResult> {
  try {
    const transfer = await serverApi<TransferWithMeta>("/transfers", {
      method: "POST",
      body: JSON.stringify(input),
    });
    revalidatePath("/transfers");
    revalidatePath(`/cases/${input.case_id}`);
    return { ok: true, id: transfer.id };
  } catch (error) {
    return failure(error);
  }
}

export async function updateTransferAction(
  transferId: string,
  patch: {
    recipient_user_ids?: string[];
    document_ids?: string[];
    message?: string | null;
  },
): Promise<TransferActionResult> {
  try {
    const transfer = await serverApi<TransferWithMeta>(
      `/transfers/${transferId}`,
      { method: "PATCH", body: JSON.stringify(patch) },
    );
    revalidatePath("/transfers");
    revalidatePath(`/transfers/${transferId}`);
    return { ok: true, id: transfer.id };
  } catch (error) {
    return failure(error);
  }
}

export async function transitionTransferAction(
  transferId: string,
  transition: "send" | "accept" | "reject" | "cancel" | "revoke",
  encryptionKey?: string,
  keyMaterial?: TransferKeyMaterial,
): Promise<TransferActionResult> {
  try {
    const transfer = await serverApi<TransferWithMeta>(
      `/transfers/${transferId}/${transition}`,
      { method: "POST", body: transition === "send" ? JSON.stringify({ encryption_key: encryptionKey, key_material: keyMaterial }) : undefined },
    );
    revalidatePath("/transfers");
    revalidatePath(`/transfers/${transferId}`);
    revalidatePath("/cases");
    revalidatePath(`/cases/${transfer.case_id}`);
    return { ok: true, id: transfer.id, emailQueued: transition === "send" && Boolean(transfer.sender_mailbox_id) };
  } catch (error) {
    return failure(error);
  }
}
