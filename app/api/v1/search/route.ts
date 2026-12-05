import { authenticate, requireActiveProfile } from "@/lib/auth";
import { getServerAuth } from "@/lib/auth/server";
import { acceptedTransferDocumentIds } from "@/lib/access/transfers";
import { ApiError, apiRoute, jsonResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/ratelimit";
import { MAX_SEARCH_QUERY_LENGTH, SEARCH_PREVIEW_LIMIT } from "@/lib/search";
import { adminClient } from "@/lib/supabase/admin";
import type {
  CaseRecord,
  DocumentRecord,
  Profile,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type DocumentSearchRow = Pick<
  DocumentRecord,
  | "id"
  | "case_id"
  | "firm_id"
  | "filename"
  | "security_level"
  | "description"
  | "uploaded_at"
  | "uploaded_by"
  | "size_bytes"
  | "scan_status"
>;

type CaseSearchRow = Pick<
  CaseRecord,
  | "id"
  | "firm_id"
  | "title"
  | "case_reference"
  | "default_security_level"
  | "status"
>;

async function acceptedDocumentIdsForCases(
  supabase: Parameters<typeof acceptedTransferDocumentIds>[0],
  profile: Profile,
  caseIds: string[],
) {
  const map = new Map<string, Set<string>>();
  await Promise.all(
    caseIds.map(async (caseId) => {
      map.set(
        caseId,
        await acceptedTransferDocumentIds(supabase, profile, caseId),
      );
    }),
  );
  return map;
}

export async function GET(request: Request) {
  return apiRoute(request, async () => {
    const params = new URL(request.url).searchParams;
    const preview = params.get("preview") === "1";
    const profile = preview && !request.headers.has("authorization")
      ? (await getServerAuth()).profile
      : requireActiveProfile(await authenticate(request));
    if (!profile?.is_active) throw ApiError.unauthenticated();
    enforceRateLimit(`user:${profile.id}`, "standard");
    const supabase = adminClient();

    const browse = preview || params.get("browse") === "1";
    const rawQuery = (params.get("q") ?? "").trim();
    if ((!browse && rawQuery.length === 0) || rawQuery.length > MAX_SEARCH_QUERY_LENGTH) {
      throw ApiError.validation(`q must be between 1 and ${MAX_SEARCH_QUERY_LENGTH} characters.`);
    }
    const query = rawQuery.toLowerCase();
    const level = params.get("level");
    if (level && !["1", "2", "3"].includes(level)) {
      throw ApiError.validation("level must be 1, 2, or 3.");
    }

    const caseIdFilter = params.get("case_id");
    const from = params.get("from");
    const to = params.get("to");

    const { data: memberships, error: membershipsError } = await supabase
      .from("case_members")
      .select("case_id")
      .eq("user_id", profile.id);
    if (membershipsError) throw new Error("Unable to load search case scope.");

    const accessibleIds = new Set(
      (memberships ?? []).map((row) => row.case_id),
    );

    if (profile.role === "firm_admin") {
      const { data: ownFirmCases, error: firmCasesError } = await supabase
        .from("cases")
        .select("id")
        .eq("firm_id", profile.firm_id);
      if (firmCasesError) throw new Error("Unable to load search case scope.");
      for (const caseRecord of ownFirmCases ?? []) {
        accessibleIds.add(caseRecord.id);
      }
    }

    let accessibleCaseIds = [...accessibleIds];
    if (caseIdFilter) {
      accessibleCaseIds = accessibleCaseIds.filter(
        (id) => id === caseIdFilter,
      );
    }
    if (accessibleCaseIds.length === 0) {
      return jsonResponse(
        { documents: [], cases: [], page: { next_cursor: null } },
        request,
      );
    }

    const { data: caseRows, error: casesError } = await supabase
      .from("cases")
      .select(
        "id, title, case_reference, default_security_level, status, firm_id",
      )
      .in("id", accessibleCaseIds)
      .order("title")
      .order("id")
      .returns<CaseSearchRow[]>();

    if (casesError) throw new Error("Unable to search cases.");

    const cases = caseRows ?? [];
    const matchingCaseIds = new Set(
      cases
        .filter(
          (caseRecord) =>
            caseRecord.title.toLowerCase().includes(query) ||
            caseRecord.case_reference.toLowerCase().includes(query),
        )
        .map((caseRecord) => caseRecord.id),
    );

    const caseIds = cases.map((item) => item.id);
    if (caseIds.length === 0) {
      return jsonResponse(
        { documents: [], cases: [], page: { next_cursor: null } },
        request,
      );
    }

    let documentsQuery = supabase
      .from("documents")
      .select(
        "id, case_id, firm_id, filename, security_level, description, uploaded_at, uploaded_by, size_bytes, scan_status",
      )
      .in("case_id", caseIds)
      .eq("superseded", false)
      .order("filename")
      .order("id");

    if (level) documentsQuery = documentsQuery.eq("security_level", Number(level));
    if (from) documentsQuery = documentsQuery.gte("uploaded_at", from);
    if (to) documentsQuery = documentsQuery.lte("uploaded_at", to);

    const { data: documentRows, error: documentsError } =
      await documentsQuery.returns<DocumentSearchRow[]>();
    if (documentsError) throw new Error("Unable to search documents.");

    const matchingDocuments = (documentRows ?? []).filter((document) => {
      const canSeeMetadata =
        document.security_level === profile.clearance_level ||
        (document.firm_id === profile.firm_id && profile.role === "firm_admin");
      return canSeeMetadata && (
        matchingCaseIds.has(document.case_id) ||
        document.filename.toLowerCase().includes(query) ||
        (document.description ?? "").toLowerCase().includes(query)
      );
    });

    const externalCaseIds = [...new Set(
      matchingDocuments
        .filter((document) => document.firm_id !== profile.firm_id)
        .map((document) => document.case_id),
    )];
    const acceptedMap = await acceptedDocumentIdsForCases(supabase, profile, externalCaseIds);

    const casesById = new Map(
      cases.map((caseRecord) => [caseRecord.id, caseRecord]),
    );

    const documents = matchingDocuments.filter((document) =>
      document.firm_id === profile.firm_id ||
      acceptedMap.get(document.case_id)?.has(document.id),
    );
    const resultCaseIds = new Set([
      ...matchingCaseIds,
      ...documents.map((document) => document.case_id),
    ]);
    const matchingCases = cases.filter((caseRecord) => resultCaseIds.has(caseRecord.id));
    const documentCase = (document: DocumentSearchRow) => ({
      case_title: casesById.get(document.case_id)?.title ?? "",
      case_reference: casesById.get(document.case_id)?.case_reference ?? "",
    });

    if (preview) {
      return jsonResponse({
        cases: matchingCases.slice(0, SEARCH_PREVIEW_LIMIT).map(({
          id, title, case_reference, default_security_level, status,
        }) => ({ id, title, case_reference, default_security_level, status })),
        documents: documents.slice(0, SEARCH_PREVIEW_LIMIT).map((document) => ({
          id: document.id,
          case_id: document.case_id,
          filename: document.filename,
          security_level: document.security_level,
          scan_status: document.scan_status,
          ...documentCase(document),
        })),
        page: { next_cursor: null },
      }, request);
    }

    const uploaderIds = [...new Set(documents.map((item) => item.uploaded_by))];
    const { data: uploaders, error: uploadersError } =
      uploaderIds.length === 0
        ? { data: [], error: null }
        : await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", uploaderIds);
    if (uploadersError) throw new Error("Unable to load document owners.");

    const uploaderNames = new Map(
      ((uploaders ?? []) as Pick<Profile, "id" | "full_name">[]).map(
        (uploader) => [uploader.id, uploader.full_name],
      ),
    );

    return jsonResponse(
      {
        documents: documents.map((document) => ({
          ...document,
          ...documentCase(document),
          uploader_name:
            uploaderNames.get(document.uploaded_by) ?? "Unknown member",
        })),
        cases: matchingCases,
        page: { next_cursor: null },
      },
      request,
    );
  });
}
