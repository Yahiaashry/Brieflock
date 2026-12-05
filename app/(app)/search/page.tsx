import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ChevronRight,
  FileText,
  LockKeyhole,
  Search,
  SearchX,
} from "lucide-react";
import { formatBytes, formatDateTime } from "@/lib/format";
import { EmptyState } from "@/components/empty-state";
import { LevelBadge } from "@/components/level-badge";
import { PageHeader } from "@/components/page-header";
import { ScanChip } from "@/components/scan-chip";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { requireServerProfile } from "@/lib/auth/server";
import { serverApi } from "@/lib/api/server";
import {
  MAX_SEARCH_QUERY_LENGTH,
  searchDocumentRestriction,
  type SearchResults,
} from "@/lib/search";

export const metadata: Metadata = { title: "Search" };

type SearchParams = Promise<{ q?: string | string[] }>;

function SearchResultSection({
  title,
  count,
  emptyMessage,
  children,
}: {
  title: string;
  count: number;
  emptyMessage: string;
  children: ReactNode;
}) {
  const headingId = `search-results-${title.toLowerCase()}`;

  return (
    <section
      aria-labelledby={headingId}
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 id={headingId} className="text-[12px] font-semibold text-slate-800">
          {title}
        </h2>
        <span className="text-[10px] text-slate-500">{count}</span>
      </div>
      {count > 0 ? (
        <ul role="list" className="divide-y divide-slate-100">
          {children}
        </ul>
      ) : (
        <p className="px-4 py-3 text-[12px] text-slate-500">{emptyMessage}</p>
      )}
    </section>
  );
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { profile } = await requireServerProfile();
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  const queryTooLong = query.length > MAX_SEARCH_QUERY_LENGTH;
  const results = queryTooLong
    ? { documents: [], cases: [] }
    : await serverApi<SearchResults>(query ? `/search?q=${encodeURIComponent(query)}` : "/search?browse=1");
  const total = results.documents.length + results.cases.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Search"
        description="Find cases and documents across everything available to your account."
      />

      <form action="/search" method="get" className="relative">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden
        />
        <input
          type="search"
          name="q"
          defaultValue={query}
          maxLength={MAX_SEARCH_QUERY_LENGTH}
          aria-invalid={queryTooLong || undefined}
          aria-describedby={queryTooLong ? "search-query-error" : undefined}
          placeholder="Search by case title, reference, filename, or description."
          className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-28 text-[13px] text-slate-800 shadow-xs outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-500/15"
          aria-label="Search cases and documents"
        />
        <Button
          type="submit"
          size="sm"
          className="absolute right-1.5 top-1/2 -translate-y-1/2"
        >
          Search
        </Button>
      </form>

      {queryTooLong && (
        <p id="search-query-error" role="alert" className="text-sm text-rose-700">
          Shorten your search to {MAX_SEARCH_QUERY_LENGTH} characters or fewer.
        </p>
      )}

      {queryTooLong ? null : total === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
          <EmptyState
            icon={SearchX}
            title={query ? `No results for "${query}"` : "No cases or documents to browse"}
            description={query
              ? "Try a shorter term, a case reference, or part of a filename."
              : "Cases and documents will appear here when they’re available to your account."}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <p className="text-[11px] text-slate-400">
            {total} result{total === 1 ? "" : "s"}
            {query && <> for <span className="font-medium text-slate-600">&quot;{query}&quot;</span></>}
          </p>

          <SearchResultSection
            title="Cases"
            count={results.cases.length}
            emptyMessage={query ? "No matching cases." : "No cases to browse."}
          >
            {results.cases.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/cases/${item.id}`}
                  prefetch={false}
                  className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                    <FileText className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 break-words text-[12px] font-medium text-slate-800 group-hover:text-indigo-700">
                        {item.title}
                      </span>
                      <LevelBadge level={item.default_security_level} />
                    </span>
                    <span className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                      <span className="font-mono">
                        {item.case_reference}
                      </span>
                      <StatusChip
                        status={item.status}
                        className="px-1 py-0 text-[9px]"
                      />
                    </span>
                  </span>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500"
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </SearchResultSection>

          <SearchResultSection
            title="Documents"
            count={results.documents.length}
            emptyMessage={query ? "No matching documents." : "No documents to browse."}
          >
            {results.documents.map((document) => {
              const restriction = searchDocumentRestriction(document, profile.clearance_level);
              const openable = restriction === null;

              return (
                <li key={document.id} className="flex gap-3 px-4 py-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                    {openable ? (
                      <FileText className="h-4 w-4" aria-hidden />
                    ) : (
                      <LockKeyhole className="h-4 w-4" aria-hidden />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {openable ? (
                        <Link
                          href={`/cases/${document.case_id}/documents/${document.id}`}
                          prefetch={false}
                          className="min-w-0 break-words text-[12px] font-medium text-slate-800 hover:text-indigo-700"
                        >
                          {document.filename}
                        </Link>
                      ) : (
                        <span className="min-w-0 break-words text-[12px] font-medium text-slate-600">
                          {document.filename}
                        </span>
                      )}
                      <LevelBadge level={document.security_level} />
                      <ScanChip status={document.scan_status} />
                    </div>
                    {openable ? (
                      document.description && (
                        <p className="mt-1 break-words text-[11px] text-slate-500">
                          {document.description}
                        </p>
                      )
                    ) : (
                      <p className="mt-1 text-[11px] text-slate-500">
                        {restriction}
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <Link
                        href={`/cases/${document.case_id}`}
                        prefetch={false}
                        className="min-w-0 break-words text-slate-600 hover:text-indigo-700"
                      >
                        {document.case_title}{" "}
                        <span className="font-mono">{document.case_reference}</span>
                      </Link>
                      <span>Uploaded by {document.uploader_name}</span>
                      <span>{formatDateTime(document.uploaded_at)}</span>
                      <span>{formatBytes(document.size_bytes)}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </SearchResultSection>
        </div>
      )}
    </div>
  );
}
