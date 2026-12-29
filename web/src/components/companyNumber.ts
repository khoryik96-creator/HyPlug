// LinkedIn's number for a company, for every search and check that starts
// from it (1.254.9). It never changes, so the one HyPlug keeps for the whole
// agency is used at once; only a company without one has its LinkedIn page
// opened by the companion, in the recruiter's browser, and what it reads is
// kept for everyone. One kept over 180 days ago is read again first, and
// used as it is if that fails: a LinkedIn page the companion cannot read
// today stops nothing that was read before. So is one kept without the name
// LinkedIn shows for the company (noted before 1.254.9 by a contact's check or
// a client's pull), where that name is used too.
import { api, type Schemas, unwrap } from "../api/client";
import { companionCall, operationId } from "../companion";
import type { LinkedinAsk } from "./linkedin/linkedinAsk";
import { companyPage } from "./linkedinCompany";

/** The companion reads a company's page within 80 seconds (1.24.0); this waits 90 at most, for an older one. */
export const START_WAIT_MS = 90_000;

/** What Stop acts on: the companion's operation, and whether it was pressed. */
export interface Stoppable { operation: string; stopped: boolean }

/** kept: not read from the page now. name: as LinkedIn shows it, "" when it was not noted. */
export interface CompanyNumber { id: string; name: string; kept: boolean }

/** A read being started, that Stop can end. */
export const newStarting = (): Stoppable & { started: number } => ({ operation: operationId(), started: Date.now(), stopped: false });

export const isStopped = (run: Stoppable) => run.stopped; // Stop sets it while a read is awaited

/** This page stopped waiting for the companion (companionCall's own message). */
export const gaveUp = (e: unknown) => e instanceof Error && /^The LinkedIn companion did not answer/.test(e.message);

/** What is wrong in this browser, with the tab, or with the place or words searched ("f_C" is the company). */
const NOT_THE_NUMBER = /sign in|verification|restriction|busy|update|connect this|companion did not answer|reloaded|stopped|has ended|location|tab was closed|search changed \((?!f_C)/i;

/**
 * Whether a search by a kept number that ended with this message may do better once the company's page is read again:
 * LinkedIn did not take the company, or the page never came. The company filter's message quotes names: looked for first.
 */
export const maybeTheNumber = (why: string) => /company filter/i.test(why) || !NOT_THE_NUMBER.test(why);

/** The companion ends the read (closing its tab). */
export const cancelRead = (operation: string): Promise<unknown> => companionCall("cancel", { operation_id: operation }, 5_000).catch(() => undefined);

/** The number kept for the company's page, if any (none when HyPlug cannot be asked: the page is then read). */
export async function keptNumber(companyId: string, page: string): Promise<Schemas["CompanyLinkedinNumber"] | null> {
  try {
    const { kept } = unwrap(await api.GET("/v1/companies/{companyId}/linkedin-number", { params: { path: { companyId } } }));
    // Only for the page this search is about: it may have been changed since this screen was opened.
    return kept && kept.companyUrl.toLowerCase() === page.toLowerCase() ? kept : null;
  } catch {
    return null;
  }
}

/**
 * LinkedIn's number for the company with this LinkedIn page; null once Stop was pressed. onRead: the company's page
 * is being opened (say so). again: read it from the page even when one is kept. withName: LinkedIn's name for the
 * company is used too (Find HR and Apollo, a contact's role that links to no page), not the number alone (jobs).
 * companyId null: a page HyPlug does not have for the company, so nothing is kept. ask: how the companion is asked
 * where a person waits at a form (linkedinAsk.ts), null when they stopped it.
 */
export async function companyNumber({ companyId, linkedinUrl, run, withName, onRead, again = false, ask }: {
  companyId: string | null; linkedinUrl: string; run: Stoppable; withName: boolean; onRead?: () => void; again?: boolean; ask?: LinkedinAsk["ask"];
}): Promise<CompanyNumber | null> {
  const page = companyPage(linkedinUrl); // as the companion opens it, whatever way it was saved (1.178.1)
  if (!page) throw new Error("The LinkedIn address in HyPlug is not a company page (linkedin.com/company/…): fix it on the company's page.");
  const kept = again || companyId === null ? null : await keptNumber(companyId, page);
  if (isStopped(run)) return null;
  const known = kept && { id: kept.linkedinCompanyId, name: kept.linkedinCompanyName ?? "", kept: true };
  if (known && !kept.due && (known.name || !withName)) return known;
  onRead?.();
  let read: { company_url?: string; company_id: string; company_name?: string } | null;
  try {
    read = await (ask ? ask("companyId", { company_url: page })
      : companionCall("companyId", { operation_id: run.operation, company_url: page }, START_WAIT_MS));
  } catch (e) {
    if (!ask && gaveUp(e)) await cancelRead(run.operation); // an older companion reads on: stopped, so it is not left busy
    if (isStopped(run)) return null;
    if (known) return known;
    throw e;
  }
  if (!read || isStopped(run)) return null;
  const name = read.company_name ?? "";
  if (companyId !== null) {
    try {
      unwrap(await api.PUT("/v1/companies/{companyId}/linkedin-number", { params: { path: { companyId } }, body: {
        companyUrl: read.company_url ?? page, linkedinCompanyId: read.company_id, ...(name ? { linkedinCompanyName: name } : {}),
      } }));
    } catch { /* read, though not kept: this search goes on, the next one reads it again */ }
  }
  return isStopped(run) ? null : { id: read.company_id, name, kept: false };
}
