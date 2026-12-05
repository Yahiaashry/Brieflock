import type { CaseRecord, DocumentRecord, Profile } from "@/lib/types";

export const MAX_SEARCH_QUERY_LENGTH = 200;
export const SEARCH_PREVIEW_LIMIT = 5;

export type SearchCase = Pick<
  CaseRecord,
  "id" | "title" | "case_reference" | "default_security_level" | "status"
>;

export type SearchPreviewDocument = Pick<
  DocumentRecord,
  "id" | "case_id" | "filename" | "security_level" | "scan_status"
> & { case_title: string; case_reference: string };

export type SearchDocument = SearchPreviewDocument &
  Pick<DocumentRecord, "description" | "uploaded_at" | "size_bytes"> & {
    uploader_name: string;
  };

export type SearchResults<T = SearchDocument> = {
  cases: SearchCase[];
  documents: T[];
};

export function searchDocumentRestriction(
  document: SearchPreviewDocument,
  clearance: Profile["clearance_level"],
) {
  if (document.scan_status !== "clean") return "Unavailable until the scan is clean";
  if (document.security_level !== clearance) return `Requires L${document.security_level} clearance`;
  return null;
}
