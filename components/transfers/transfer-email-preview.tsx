"use client";

import { useEffect, useId, useState } from "react";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { TransferSelection } from "@/lib/transfers/selection";

type EmailPreview = {
  from: string | null;
  recipients: { id: string; name: string; email: string; demo: boolean; subject: string; text: string }[];
};

export function TransferEmailPreview({ input }: { input: TransferSelection }) {
  const recipientSelectId = useId();
  const body = JSON.stringify(input);
  const [result, setResult] = useState<{ body: string; preview?: EmailPreview; error?: string }>();
  const [selectedId, setSelectedId] = useState("");
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/v1/transfers/preview", {
          method: "POST", headers: { "Content-Type": "application/json" }, body, signal: controller.signal,
        });
        if (!response.ok) {
          const failure = await response.json().catch(() => null);
          if (!controller.signal.aborted) {
            setResult({ body, error: failure?.error?.message });
          }
          return;
        }
        const preview: EmailPreview = await response.json();
        if (!controller.signal.aborted) setResult({ body, preview });
      } catch {
        if (!controller.signal.aborted) setResult({ body });
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [body, attempt]);

  const current = result?.body === body ? result : undefined;
  const preview = current?.preview;
  const selected = preview?.recipients.find((person) => person.id === selectedId) ?? preview?.recipients[0];

  return (
    <section aria-labelledby={`${recipientSelectId}-heading`} className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
      <h3 id={`${recipientSelectId}-heading`} className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Mail className="h-4 w-4 text-indigo-600" aria-hidden /> Email preview
      </h3>
      {!current && <p role="status" className="text-xs text-slate-500">Loading email preview…</p>}
      {current && !selected && (
        <div className="flex items-center justify-between gap-2">
          <p role="alert" className="text-xs text-rose-700">{current.error ?? "The email preview is unavailable."}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => { setResult(undefined); retry(attempt + 1); }}>Retry preview</Button>
        </div>
      )}
      {preview && selected && (
        <>
          <dl className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-baseline gap-x-2 gap-y-1.5 text-xs text-slate-700">
            <dt className="font-semibold">From</dt>
            <dd className="break-all">{preview.from ?? "No sending mailbox connected"}</dd>
            <dt className="font-semibold">
              {preview.recipients.length > 1 ? <Label htmlFor={recipientSelectId} className="text-xs">To</Label> : "To"}
            </dt>
            <dd className="break-all">
              {preview.recipients.length > 1 ? (
                <Select id={recipientSelectId} value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
                  {preview.recipients.map((person) => <option key={person.id} value={person.id}>{person.name} ({person.email})</option>)}
                </Select>
              ) : <>{selected.name} &lt;{selected.email}&gt;</>}
            </dd>
            <dt className="font-semibold">Subject</dt>
            <dd>{selected.subject}</dd>
          </dl>
          {selected.demo && <p className="text-xs text-slate-600">This demo recipient uses in-app delivery.</p>}
          <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-700">{selected.text}</div>
        </>
      )}
    </section>
  );
}
