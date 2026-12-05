"use client";

import { Loader2 } from "lucide-react";
import { useLinkStatus } from "next/link";

export function LinkOpening({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;

  return (
    <span role="status" className="ml-1.5 inline-flex align-middle text-muted">
      <Loader2 aria-hidden className="size-3 motion-safe:animate-spin" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
