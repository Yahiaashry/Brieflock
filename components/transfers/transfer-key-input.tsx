"use client";

import { useId, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function TransferKeyInput({ value }: { value: string }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "selected">();

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus("copied");
    } catch {
      input.current?.focus();
      input.current?.select();
      setCopyStatus("selected");
    }
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Encryption key</Label>
      <div className="flex items-center gap-2">
        <Input ref={input} id={id} type="text" value={value} readOnly autoComplete="off" spellCheck={false}
          className="min-w-0 font-mono" aria-describedby={`${id}-hint`} />
        <Button type="button" variant="secondary" className="shrink-0" onClick={copyKey} disabled={!value}>
          <Copy className="h-4 w-4" aria-hidden /> Copy key
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-xs leading-5 text-slate-600">
        BriefLock generated this key for this send and releases it to designated recipients after acceptance.
      </p>
      {copyStatus && <p role="status" className="text-xs text-slate-600">
        {copyStatus === "copied" ? "Encryption key copied." : "Key selected. Press Ctrl+C or use your device’s Copy command."}
      </p>}
    </div>
  );
}
