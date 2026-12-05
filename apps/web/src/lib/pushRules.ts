// Which entries still need to go to Tally. A cancelled entry (deleted or corrected) that never reached Tally — and its
// cancellation — have nothing to send. A cancellation of an entry that IS in Tally must be sent, to cancel it there too.
export type PushRow = { id: string; reversed_by?: string | null; reversal_of?: string | null };

/** True for a cancelled pair that has no business in Tally. */
export function cancelledSkip(j: PushRow, isPushed: (id: string) => boolean): boolean {
  if (j.reversed_by && !isPushed(j.id)) return true;
  if (j.reversal_of && !isPushed(j.reversal_of)) return true;
  return false;
}

/** A cancellation waiting to cancel its entry in Tally — kept in view even while cancelled entries are hidden. */
export const cancelsInTally = (j: PushRow, isPushed: (id: string) => boolean) => !!j.reversal_of && isPushed(j.reversal_of) && !isPushed(j.id);
