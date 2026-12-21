// Bola's "Review and save" (1.249.0): what Bola read of a client's benefits,
// handed to its Benefits form (which opens in edit mode with it filled in).
// Kept in this tab only, until the form takes it or it is put aside.
import { useSyncExternalStore } from "react";

import type { Reading } from "./benefitsIntent";

const fills = new Map<string, Reading>();
const offered = new Map<string, number>(); // when: the form waits for the benefits as saved since
const listeners = new Set<() => void>();
const tell = () => { for (const l of listeners) l(); };

/** Hands a reading to its company's Benefits form. */
export function offerFill(reading: Reading) { fills.set(reading.companyId, reading); offered.set(reading.companyId, Date.now()); tell(); }

/** When the reading waiting for this company was handed over (0: none). */
export const offeredAt = (companyId: string) => offered.get(companyId) ?? 0;

/** The form took it (saved or put aside). */
export function clearFill(companyId: string) { offered.delete(companyId); if (fills.delete(companyId)) tell(); }

/** The reading waiting for this company's Benefits form, if any. */
export function useBenefitsFill(companyId: string): Reading | undefined {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => fills.get(companyId));
}
