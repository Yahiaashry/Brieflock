import type { ComposerDocument } from "@/lib/types";

export interface TransferComposerOptions {
  cases: {
    id: string;
    title: string;
    case_reference: string;
    documents: ComposerDocument[];
  }[];
  firms: {
    id: string;
    name: string;
    members: {
      id: string;
      full_name: string;
      delivery: "email" | "demo" | "unavailable";
    }[];
  }[];
}
