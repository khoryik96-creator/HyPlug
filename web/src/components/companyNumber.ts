// LinkedIn's number for a company, for every search and check that starts
// from it (1.254.3). It never changes, so the one HyPlug keeps for the whole
// agency is used at once; only a company without one has its LinkedIn page
// opened by the companion, in the recruiter's browser, and what it reads is
// kept for everyone. One kept over 180 days ago is read again first, and
// used as it is if that fails: a LinkedIn page the companion cannot read
// today stops nothing that was read before.
import { api, type Schemas, unwrap } from "../api/client";
import { companionCall, operationId } from "../companion";
import { companyPage } from "./linkedinCompany";

/** The companion reads a company's page within 80 seconds (1.24.0); this waits 90 at most, for an older one. */
export const START_WAIT_MS = 90_000;

/** What Stop acts on: the companion's operation, and whether it was pressed. */
export interface Stoppable { operation: string; stopped: boolean }

/** kept: not read from the page now. name: as LinkedIn shows it, "" when it was not noted. */
export interface CompanyNumber { id: string; name: string; kept: boolean }

/** A read being started, that Stop can end. */
export const newStarting = (): Stoppable & { started: number } => ({ operation: operationId(), started: Date.now(), stopped: false });

const isStopped = (run: Stoppable) => run.stopped; // Stop sets it while a read is awaited

/** This page stopped waiting for the companion (companionCall's own message). */
export const gaveUp = (e: unknown) => e instanceof Error && /^The LinkedIn companion did not answer/.test(e.message);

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
 * is being opened (say so). again: read it from the page even when one is kept.
 */
export async function companyNumber({ companyId, linkedinUrl, run, onRead, again = false }: {
  companyId: string; linkedinUrl: string; run: Stoppable; onRead?: () => void; again?: boolean;
}): Promise<CompanyNumber | null> {
  const page = companyPage(linkedinUrl); // as the companion opens it, whatever way it was saved (1.178.1)
  if (!page) throw new Error("The LinkedIn address in HyPlug is not a company page (linkedin.com/company/…): fix it on the company's page.");
  const kept = again ? null : await keptNumber(companyId, page);
  if (isStopped(run)) return null;
  const known = kept && { id: kept.linkedinCompanyId, name: kept.linkedinCompanyName ?? "", kept: true };
  if (known && !kept.due) return known;
  onRead?.();
  let read: { company_url?: string; company_id: string; company_name?: string };
  try {
    read = await companionCall("companyId", { operation_id: run.operation, company_url: page }, START_WAIT_MS);
  } catch (e) {
    if (gaveUp(e)) await cancelRead(run.operation); // an older companion reads on: stopped, so it is not left busy
    if (isStopped(run)) return null;
    if (known) return known;
    throw e;
  }
  if (isStopped(run)) return null;
  const name = read.company_name ?? "";
  try {
    unwrap(await api.PUT("/v1/companies/{companyId}/linkedin-number", { params: { path: { companyId } }, body: {
      companyUrl: read.company_url ?? page, linkedinCompanyId: read.company_id, ...(name ? { linkedinCompanyName: name } : {}),
    } }));
  } catch { /* read, though not kept: this search goes on, the next one reads it again */ }
  return isStopped(run) ? null : { id: read.company_id, name, kept: false };
}
