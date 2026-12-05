import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CaseDetail } from "@/components/cases/case-detail";
import { loadCaseAccess, loadCaseMembers } from "@/lib/access/cases";
import { requireServerProfile } from "@/lib/auth/server";
import { serverApi } from "@/lib/api/server";
import { enforceRateLimit } from "@/lib/ratelimit";
import { adminClient } from "@/lib/supabase/admin";
import type { DocumentRecord, TransferWithMeta } from "@/lib/types";

type Params = { params: Promise<{ caseId: string }>; searchParams: Promise<{ tab?: string | string[] }> };

interface TransferList {
  data: TransferWithMeta[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const loadOverview = cache(async (caseId: string) => {
  if (!UUID_RE.test(caseId)) return null;
  const { profile } = await requireServerProfile();
  enforceRateLimit(`user:${profile.id}`, "standard");
  const supabase = adminClient();
  const access = await loadCaseAccess(supabase, profile, caseId);
  if (!access) return null;
  const members = await loadCaseMembers(supabase, [caseId]);
  return { profile, caseItem: access.caseRecord, ownFirmAdmin: access.adminMetadata, members };
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { caseId } = await params;
  try {
    const overview = await loadOverview(caseId);
    return { title: overview?.caseItem.title ?? "Case not found" };
  } catch {
    return { title: "Case not found" };
  }
}

export default async function CaseDetailPage({ params, searchParams }: Params) {
  const [{ caseId }, { tab }] = await Promise.all([params, searchParams]);
  const overview = await loadOverview(caseId);
  if (!overview) notFound();
  const { profile, caseItem, ownFirmAdmin, members } = overview;
  const caseLead = members.some(
    (member) => member.user_id === profile.id && member.role === "lead",
  );
  const documents = serverApi<{ data: DocumentRecord[] }>(
    `/cases/${caseId}/documents?scope=${ownFirmAdmin ? "firm" : "mine"}`,
  ).then(({ data }) => data, () => null);
  const transfers = serverApi<TransferList>(
    `/transfers?direction=${caseItem.firm_id === profile.firm_id ? "outgoing" : "incoming"}&case_id=${caseId}`,
  ).then(({ data }) => data, () => null);
  const firmMembers = (ownFirmAdmin || caseLead) && caseItem.status !== "archived"
    ? serverApi<{ data: { id: string; full_name: string; email?: string }[] }>("/firms/members?status=active")
      .then(({ data }) => data, () => null)
    : Promise.resolve([]);
  const uploaderNames = Object.fromEntries(
    members.map((member) => [member.user_id, member.profile.full_name]),
  );

  return (
    <CaseDetail
      caseItem={caseItem}
      documents={documents}
      members={members}
      transfers={transfers}
      firmMembers={firmMembers}
      uploaderNames={uploaderNames}
      user={profile}
      initialTab={tab === "documents" ? "documents" : "overview"}
    />
  );
}
