"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function RecipientTransferKey({ transferId }: { transferId: string }) {
  const [key, setKey] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function reveal() {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(`/api/v1/transfers/${transferId}/key`, { cache: "no-store" });
      if (!response.ok) throw new Error("Transfer key unavailable.");
      const { encryption_key } = await response.json();
      setKey(encryption_key);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-sm text-slate-700">Use this key to open the encrypted files in this transfer.</p>
      {key !== undefined && (
        <output aria-label="Transfer encryption key" aria-live="off" className="block select-all whitespace-pre-wrap break-all font-mono text-sm text-slate-900">
          {key}
        </output>
      )}
      <Button type="button" size="sm" variant="secondary" disabled={busy}
        onClick={() => key === undefined ? reveal() : setKey(undefined)}>
        {busy ? "Loading…" : key === undefined ? "Show encryption key" : "Hide encryption key"}
      </Button>
      {error && <p role="alert" className="text-sm text-rose-700">The key is unavailable. Check your transfer access and try again.</p>}
    </div>
  );
}
