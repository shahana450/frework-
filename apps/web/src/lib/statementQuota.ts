// Bank-statement pages read by the AI cost 2 AI credits each (see credits.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkCredits, addCredits, CREDIT_COST, type CreditCheck } from "./credits";

export type QuotaCheck = CreditCheck;

export function checkStatementPages(sb: SupabaseClient, businessId: string | null, userEmail: string | null | undefined, pages: number): Promise<QuotaCheck> {
  return checkCredits(sb, businessId, userEmail, pages * CREDIT_COST.statementPage, `this ${pages}-page statement`);
}

export async function addStatementPages(sb: SupabaseClient, ownerId: string | null, pages: number) {
  await addCredits(sb, ownerId, pages * CREDIT_COST.statementPage);
}
