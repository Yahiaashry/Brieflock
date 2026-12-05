import { z } from "zod";

export const transferSelection = z.object({
  case_id: z.string().uuid(),
  to_firm_id: z.string().uuid(),
  recipient_user_ids: z.array(z.string().uuid()).min(1).max(10),
  document_ids: z.array(z.string().uuid()).min(1).max(50),
  message: z.string().trim().max(1000).nullable().optional(),
});

export type TransferSelection = z.infer<typeof transferSelection>;
