"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Briefcase, FileText, LockKeyhole, Search } from "lucide-react";
import {
  MAX_SEARCH_QUERY_LENGTH,
  searchDocumentRestriction,
  type SearchPreviewDocument,
  type SearchResults,
} from "@/lib/search";
import type { Profile } from "@/lib/types";

type Clearance = Profile["clearance_level"];
type Preview = SearchResults<SearchPreviewDocument>;

const resultLink =
  "flex min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-indigo-500";

function SearchSuggestions({
  id,
  query,
  clearance,
  href,
  onNavigate,
}: {
  id: string;
  query: string;
  clearance: Clearance;
  href: string;
  onNavigate: () => void;
}) {
  const [response, setResponse] = useState<{ query: string; results?: Preview }>();

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ preview: "1", q: query });
        const result = await fetch(`/api/v1/search?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!result.ok) throw new Error("Search unavailable");
        const results: Preview = await result.json();
        if (!controller.signal.aborted) setResponse({ query, results });
      } catch {
        if (!controller.signal.aborted) setResponse({ query });
      }
    }, query ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const current = response?.query === query ? response : undefined;
  const results = current?.results;

  return (
    <section
      id={id}
      aria-label="Search suggestions"
      className="absolute inset-x-4 top-full mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg sm:inset-x-0"
    >
      <div className="max-h-[min(24rem,60dvh)] overflow-y-auto overscroll-contain p-2">
        {!current && <p role="status" className="px-2.5 py-2 text-sm text-slate-500">Loading results…</p>}
        {current && !results && (
          <p role="status" className="px-2.5 py-2 text-sm text-slate-600">Search suggestions are unavailable.</p>
        )}
        {results && (
          <>
            <h2 className="px-2.5 py-1 text-xs font-semibold text-slate-600">Cases</h2>
            {results.cases.length ? (
              <ul role="list">
                {results.cases.map((item) => (
                  <li key={item.id}>
                    <Link href={`/cases/${item.id}`} prefetch={false} onClick={onNavigate} className={resultLink}>
                      <Briefcase className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-800">{item.title}</span>
                        <span className="block truncate text-xs text-slate-500">{item.case_reference}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-2.5 py-1.5 text-xs text-slate-500">{query ? "No matching cases." : "No cases to browse."}</p>
            )}

            <h2 className="mt-2 border-t border-slate-100 px-2.5 pb-1 pt-2 text-xs font-semibold text-slate-600">Documents</h2>
            {results.documents.length ? (
              <ul role="list">
                {results.documents.map((item) => {
                  const restriction = searchDocumentRestriction(item, clearance);
                  return (
                    <li key={item.id}>
                      {restriction ? (
                        <div className="flex min-w-0 items-center gap-2.5 px-2.5 py-2">
                          <LockKeyhole className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                          <span className="min-w-0">
                            <span className="block truncate text-sm text-slate-700">{item.filename}</span>
                            <span className="block text-xs text-slate-500">{restriction}</span>
                          </span>
                        </div>
                      ) : (
                        <Link
                          href={`/cases/${item.case_id}/documents/${item.id}`}
                          prefetch={false}
                          onClick={onNavigate}
                          className={resultLink}
                        >
                          <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-slate-800">{item.filename}</span>
                            <span className="block truncate text-xs text-slate-500">{item.case_title}</span>
                          </span>
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-2.5 py-1.5 text-xs text-slate-500">{query ? "No matching documents." : "No documents to browse."}</p>
            )}
          </>
        )}
      </div>
      <Link
        href={href}
        prefetch={false}
        onClick={onNavigate}
        className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 focus-visible:bg-indigo-50 focus-visible:outline-indigo-500"
      >
        {query ? "View all results" : "Browse all cases and documents"}
        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
      </Link>
    </section>
  );
}

export function WorkspaceSearch({ clearance }: { clearance: Clearance }) {
  const router = useRouter();
  const suggestionsId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const href = trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search";

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const target = event.target;
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey ||
          (target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable))) return;
      event.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  useEffect(() => {
    if (!open) return;
    function closeOnOutsideClick(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false);
    }
    window.addEventListener("pointerdown", closeOnOutsideClick);
    return () => window.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [open]);

  return (
    <div
      ref={containerRef}
      className="min-w-0 max-w-md flex-1 sm:relative"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(false);
      }}
    >
      <form
        role="search"
        aria-label="Workspace search"
        className="relative"
        onSubmit={(event) => {
          event.preventDefault();
          setOpen(false);
          router.push(href);
        }}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          type="search"
          ref={inputRef}
          value={query}
          maxLength={MAX_SEARCH_QUERY_LENGTH}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
          placeholder="Search cases and documents…"
          className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/80 pl-9 pr-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-500/15 sm:pr-12"
          aria-label="Search the workspace"
          aria-controls={open ? suggestionsId : undefined}
        />
        <kbd aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:block">
          /
        </kbd>
      </form>
      {open && (
        <SearchSuggestions id={suggestionsId} query={trimmed} clearance={clearance} href={href} onNavigate={() => setOpen(false)} />
      )}
    </div>
  );
}
