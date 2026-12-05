"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Download, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DocumentViewer } from "@/components/viewer/document-viewer";
import { decryptDeliveryPacket, deriveDeliveryKey } from "@/lib/transfers/delivery-browser";
import { MAX_TRANSFER_KEY_LENGTH } from "@/lib/transfers/key-format";

export function EncryptedDocument({ documentId, transferId, filename, level, viewer, viewOnly, demoCode, senderKey }: {
  documentId: string;
  transferId: string;
  filename: string;
  level: 1 | 2 | 3;
  viewer: string;
  viewOnly: boolean;
  demoCode?: string;
  senderKey?: boolean;
}) {
  const [code, setCode] = useState("");
  const [key, setKey] = useState<CryptoKey>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [document, setDocument] = useState<{ data: ArrayBuffer; issued: string; marked: boolean }>();

  async function retrieve(secret: CryptoKey | string, disposition: "view" | "download") {
    const response = await fetch(`/api/v1/documents/${documentId}/encrypted?transfer_id=${transferId}&disposition=${disposition}`, { cache: "no-store" });
    if (!response.ok) throw new Error(response.status >= 500 ? "The file is temporarily unavailable. Try again." : "This file is no longer available to your account.");
    const packet = await response.arrayBuffer();
    const keyToUse = typeof secret === "string" ? await deriveDeliveryKey(secret, packet) : secret;
    let data: ArrayBuffer;
    try {
      data = await decryptDeliveryPacket(packet, keyToUse);
    } catch {
      throw new Error(senderKey ? "The key didn’t unlock this file. Check it with the sender and try again." : "The code didn’t unlock this file. Copy the code from your transfer email and try again.");
    }
    return { key: keyToUse, data, issued: response.headers.get("X-Document-Issued-At") ?? new Date().toISOString(), marked: response.headers.get("X-Document-Watermark") === "true" };
  }

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const result = await retrieve(code, "view");
      setDocument(result);
      setKey(result.key);
      setCode("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The file could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    if (!key) return;
    setBusy(true);
    setError(undefined);
    try {
      const { data } = await retrieve(key, "download");
      const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
      const link = window.document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The download could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <Link href={`/transfers/${transferId}`} prefetch={false} className="text-sm font-medium text-indigo-700 hover:underline">Back to transfer</Link>
      {document ? (
        <>
          {!viewOnly && <Button variant="secondary" disabled={busy} onClick={download}><Download className="h-4 w-4" aria-hidden /> Download PDF</Button>}
          <DocumentViewer filename={filename} fileData={document.data} level={level} watermark={{ required: document.marked, name: viewer, issued: document.issued }} className="h-[70dvh] min-h-96 overflow-hidden rounded-xl" />
        </>
      ) : (
        <form onSubmit={unlock} className="max-w-lg space-y-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900"><LockKeyhole className="h-5 w-5 text-indigo-700" aria-hidden /> Unlock this file</h2>
          <p className="text-sm leading-6 text-slate-600">{senderKey ? "Enter the encryption key for this transfer. Check the transfer page, your key email, or the key shared by the sender." : "Enter the code from your BriefLock transfer email to open this file."}</p>
          {demoCode && <Button type="button" variant="secondary" onClick={() => setCode(demoCode)}>Use demo inbox code</Button>}
          <div className="space-y-2">
            <Label htmlFor="delivery-code">{senderKey ? "Encryption key" : "Unlock code"}</Label>
            <Input id="delivery-code" type="password" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" spellCheck={false} maxLength={MAX_TRANSFER_KEY_LENGTH} required />
          </div>
          <Button type="submit" disabled={busy}>{busy ? "Opening…" : "Unlock and open"}</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    </section>
  );
}
