"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { decryptDeliveryPacket, deriveDeliveryKey } from "@/lib/transfers/delivery-browser";
import { ENCRYPTED_ATTACHMENT_EXTENSION, MAX_TRANSFER_ATTACHMENT_BYTES } from "@/lib/transfers/attachment-format";
import { MAX_TRANSFER_KEY_LENGTH } from "@/lib/transfers/key-format";

export function UnlockAttachment() {
  const [file, setFile] = useState<File>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    if (file.size > MAX_TRANSFER_ATTACHMENT_BYTES || !file.name.toLowerCase().endsWith(ENCRYPTED_ATTACHMENT_EXTENSION)) {
      setError("Choose a .brieflock attachment from your transfer email.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const packet = await file.arrayBuffer();
      const bytes = await decryptDeliveryPacket(packet, await deriveDeliveryKey(code, packet));
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new Error();
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name.slice(0, -ENCRYPTED_ATTACHMENT_EXTENSION.length);
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCode("");
    } catch {
      setError("This key didn’t unlock the attachment. Check that you’re using the key for this file.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={open} className="w-full max-w-md space-y-5 rounded-xl border border-line bg-white p-6 sm:p-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold text-content">Unlock an attachment</h1>
        <p className="text-sm leading-6 text-muted">Choose the encrypted attachment and enter its encryption key or unlock code. Check your transfer page or key email. Your file stays in this browser.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="encrypted-attachment">Encrypted attachment</Label>
        <Input id="encrypted-attachment" type="file" accept={ENCRYPTED_ATTACHMENT_EXTENSION} required onChange={(event) => setFile(event.target.files?.[0])} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="attachment-code">Encryption key or unlock code</Label>
        <Input id="attachment-code" type="password" value={code} maxLength={MAX_TRANSFER_KEY_LENGTH} autoComplete="off" onChange={(event) => setCode(event.target.value)} required />
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? "Unlocking…" : "Unlock and download PDF"}</Button>
    </form>
  );
}
