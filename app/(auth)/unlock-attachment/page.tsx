import type { Metadata } from "next";
import { UnlockAttachment } from "@/components/transfers/unlock-attachment";

export const metadata: Metadata = { title: "Unlock an attachment" };
export const dynamic = "force-dynamic";

export default function UnlockAttachmentPage() {
  return <UnlockAttachment />;
}
