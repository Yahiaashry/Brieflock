"use server";

import { redirect } from "next/navigation";
import { requireServerProfile } from "@/lib/auth/server";
import { adminClient } from "@/lib/supabase/admin";

export async function disconnectSenderMailbox() {
  const { profile } = await requireServerProfile();
  const { error } = await adminClient().from("sender_mailboxes")
    .update({ disconnected_at: new Date().toISOString(), refresh_token: null })
    .eq("user_id", profile.id).is("disconnected_at", null);
  redirect(`/settings/mailbox?status=${error ? "failed" : "disconnected"}`);
}
