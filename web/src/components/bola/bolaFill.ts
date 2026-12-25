// Bola's "Review and save" (1.249.0): what Bola read of a client's benefits
// or terms of business (1.270.0), handed to that company's form (which opens
// in edit mode with it filled in). Kept in this tab only, until the form
// takes it or it is put aside.
import { useSyncExternalStore } from "react";

import type { Schemas } from "../../api/client";
import type { Reading } from "./benefitsIntent";

/** Readings waiting for their company's form, one a company, newest kept. */
function waiting<T extends { companyId: string }>() {
  const fills = new Map<string, T>();
  const offered = new Map<string, number>(); // when: the form waits for what is saved since
  const listeners = new Set<() => void>();
  const tell = () => { for (const l of listeners) l(); };
  const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  return {
    offer: (reading: T) => { fills.set(reading.companyId, reading); offered.set(reading.companyId, Date.now()); tell(); },
    at: (companyId: string) => offered.get(companyId) ?? 0,
    clear: (companyId: string) => { offered.delete(companyId); if (fills.delete(companyId)) tell(); },
    use: (companyId: string): T | undefined => useSyncExternalStore(listen, () => fills.get(companyId)),
  };
}
const benefits = waiting<Reading>();
const terms = waiting<Schemas["CompanyTermsReading"]>();

/** Hands a reading to its company's Benefits form. */
export const offerFill = benefits.offer;
/** When the reading waiting for this company was handed over (0: none). */
export const offeredAt = benefits.at;
/** The form took it (saved or put aside). */
export const clearFill = benefits.clear;
/** The reading waiting for this company's Benefits form, if any. */
export const useBenefitsFill = benefits.use;

/** The same for its Terms of business form. */
export const offerTerms = terms.offer;
export const termsOfferedAt = terms.at;
export const clearTerms = terms.clear;
export const useTermsFill = terms.use;
