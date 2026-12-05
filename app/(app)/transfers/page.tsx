import type { Metadata } from "next";
import { TransfersView } from "@/components/transfers/transfers-view";
import { requireServerProfile } from "@/lib/auth/server";
import { serverApi } from "@/lib/api/server";
import type { TransferWithMeta } from "@/lib/types";

export const metadata: Metadata = { title: "Transfers" };

type SearchParams = Promise<{ compose?: string | string[]; tab?: string | string[] }>;

export default async function TransfersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireServerProfile();
  const { compose, tab } = await searchParams;

  const [incomingResult, outgoingResult] =
    await Promise.allSettled([
      serverApi<{ data: TransferWithMeta[] }>(
        "/transfers?direction=incoming&limit=100",
      ),
      serverApi<{ data: TransferWithMeta[] }>(
        "/transfers?direction=outgoing&limit=100",
      ),
    ]);

  return (
    <TransfersView
      incoming={incomingResult.status === "fulfilled" ? incomingResult.value.data : null}
      outgoing={outgoingResult.status === "fulfilled" ? outgoingResult.value.data : null}
      composeCaseId={typeof compose === "string" ? compose : null}
      requestedTab={tab === "incoming" || tab === "outgoing" ? tab : undefined}
    />
  );
}
