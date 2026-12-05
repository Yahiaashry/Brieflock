"use client";

import * as React from "react";
import Link from "next/link";
import { LinkOpening } from "@/components/ui/link-opening";
import { useRouter } from "next/navigation";
import { ChevronRight, Inbox, Mail, Send } from "lucide-react";
import type { TransferWithMeta } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { LevelBadge } from "@/components/level-badge";
import { StatusChip } from "@/components/status-chip";
import { TransferWizard } from "@/components/transfers/transfer-wizard";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function TransfersView({
  incoming: incomingResult,
  outgoing: outgoingResult,
  composeCaseId,
  requestedTab,
}: {
  incoming: TransferWithMeta[] | null;
  outgoing: TransferWithMeta[] | null;
  composeCaseId: string | null;
  requestedTab?: "incoming" | "outgoing";
}) {
  const incoming = incomingResult ?? [];
  const outgoing = outgoingResult ?? [];
  const [open, setOpen] = React.useState(Boolean(composeCaseId));
  const [tab, setTab] = React.useState(
    requestedTab ?? (incoming.length > 0 ? "incoming" : "outgoing"),
  );
  const router = useRouter();
  const completedRef = React.useRef(false);

  React.useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);

  React.useEffect(() => {
    if (composeCaseId) setOpen(true);
  }, [composeCaseId]);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      completedRef.current = false;
      return;
    }
    if (composeCaseId && !completedRef.current) {
      router.replace(`/transfers?tab=${tab}`);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transfers"
        actions={
          <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary"><Link href="/settings/mailbox" prefetch={false}><Mail className="h-4 w-4" aria-hidden /> Sending mailbox</Link></Button>
          <Button
            onClick={() => setOpen(true)}
          >
            <Send className="h-4 w-4" aria-hidden />
            New transfer
          </Button>
          </div>
        }
      />

      <Tabs defaultValue="incoming" value={tab} onValueChange={(value) => {
        if (value !== "incoming" && value !== "outgoing") return;
        setTab(value);
        const url = new URL(window.location.href);
        url.searchParams.set("tab", value);
        window.history.replaceState(null, "", url);
      }}>
        <TabsList className="h-10">
          <TabsTrigger value="incoming">
            <Inbox className="h-3.5 w-3.5" aria-hidden />
            Incoming
            <span className="rounded bg-slate-100 px-1 text-[10px] text-slate-500">
              {incoming.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="outgoing">
            <Send className="h-3.5 w-3.5" aria-hidden />
            Outgoing
            <span className="rounded bg-slate-100 px-1 text-[10px] text-slate-500">
              {outgoing.length}
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="incoming" className="mt-4">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            {incomingResult === null ? (
              <div className="flex items-center justify-between gap-3 p-4 text-sm" role="alert">
                Incoming transfers couldn’t load.
                <Button variant="secondary" onClick={() => router.refresh()}>Try again</Button>
              </div>
            ) : incoming.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No incoming transfers"
                description="Transfers sent to you will appear here."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Transfer</TableHead>
                    <TableHead>From firm</TableHead>
                    <TableHead>Case</TableHead>
                    <TableHead>Documents</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden sm:table-cell">Sent</TableHead>
                    <TableHead className="w-8" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {incoming.map((transfer) => (
                    <TableRow
                      key={transfer.id}
                      className="group cursor-pointer"
                    >
                      <TableCell>
                        <Link
                          href={`/transfers/${transfer.id}`}
                          className="text-[12px] font-medium text-slate-700 group-hover:text-indigo-700"
                        >
                          Transfer · {transfer.case_reference}
                          <LinkOpening label="Opening transfer" />
                        </Link>
                        <p className="mt-0.5 max-w-[200px] truncate text-[10px] text-slate-400">
                          {transfer.recipients
                            .map((recipient) => recipient.full_name)
                            .join(", ")}
                        </p>
                      </TableCell>
                      <TableCell className="text-[12px] text-slate-600">
                        {transfer.from_firm_name}
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/transfers/${transfer.id}`}
                          className="block max-w-[200px] truncate text-[12px] text-slate-700 hover:text-indigo-700"
                        >
                          {transfer.case_title}
                          <LinkOpening label="Opening transfer" />
                        </Link>
                        <p className="font-mono text-[10px] text-slate-400">
                          {transfer.case_reference}
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-medium text-slate-600">
                            {transfer.items.length}
                          </span>
                          {Array.from(
                            new Set(
                              transfer.items.map(
                                (item) => item.security_level,
                              ),
                            ),
                          ).map((level) => (
                            <LevelBadge key={level} level={level} />
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusChip status={transfer.status} />
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-[11px] text-slate-400 sm:table-cell">
                        {formatDate(transfer.sent_at ?? transfer.created_at)}
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/transfers/${transfer.id}`}
                          aria-label={`Open transfer ${transfer.id}`}
                        >
                          <ChevronRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500" />
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </TabsContent>

        <TabsContent value="outgoing" className="mt-4">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            {outgoingResult === null ? (
              <div className="flex items-center justify-between gap-3 p-4 text-sm" role="alert">
                Outgoing transfers couldn’t load.
                <Button variant="secondary" onClick={() => router.refresh()}>Try again</Button>
              </div>
            ) : outgoing.length === 0 ? (
              <EmptyState
                icon={Send}
                title="No outgoing transfers"
                description="Transfers you send and drafts you save will appear here."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Transfer</TableHead>
                    <TableHead>To firm</TableHead>
                    <TableHead>Case</TableHead>
                    <TableHead>Documents</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden sm:table-cell">Sent</TableHead>
                    <TableHead className="w-8" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {outgoing.map((transfer) => (
                    <TableRow
                      key={transfer.id}
                      className="group cursor-pointer"
                    >
                      <TableCell>
                        <Link
                          href={`/transfers/${transfer.id}`}
                          className="text-[12px] font-medium text-slate-700 group-hover:text-indigo-700"
                        >
                          Transfer · {transfer.case_reference}
                          <LinkOpening label="Opening transfer" />
                        </Link>
                        <p className="mt-0.5 max-w-[200px] truncate text-[10px] text-slate-400">
                          {transfer.recipients
                            .map((recipient) => recipient.full_name)
                            .join(", ")}
                        </p>
                      </TableCell>
                      <TableCell className="text-[12px] text-slate-600">
                        {transfer.to_firm_name}
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/transfers/${transfer.id}`}
                          className="block max-w-[200px] truncate text-[12px] text-slate-700 hover:text-indigo-700"
                        >
                          {transfer.case_title}
                          <LinkOpening label="Opening transfer" />
                        </Link>
                        <p className="font-mono text-[10px] text-slate-400">
                          {transfer.case_reference}
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-medium text-slate-600">
                            {transfer.items.length}
                          </span>
                          {Array.from(
                            new Set(
                              transfer.items.map(
                                (item) => item.security_level,
                              ),
                            ),
                          ).map((level) => (
                            <LevelBadge key={level} level={level} />
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusChip status={transfer.status} />
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-[11px] text-slate-400 sm:table-cell">
                        {formatDate(transfer.sent_at ?? transfer.created_at)}
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/transfers/${transfer.id}`}
                          aria-label={`Open transfer ${transfer.id}`}
                        >
                          <ChevronRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500" />
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </TabsContent>
      </Tabs>


      {open && <TransferWizard
        open={open}
        onOpenChange={handleOpenChange}
        onCompleted={() => {
          completedRef.current = true;
        }}
        initialCaseId={composeCaseId}
      />}
    </div>
  );
}
