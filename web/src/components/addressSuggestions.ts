// The addresses every email box (To, Cc, Bcc, an invite's attendees)
// suggests as part of an address or a name is typed, as Outlook does: the
// people the person wrote to or heard from (their own Outlook mail and the
// emails they sent from HyPlug), the people on their own appointments, and
// the client contacts in HyPlug who still work there; each source only for
// those allowed it, and never anyone else's mail or calendar.
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api, unwrap } from "../api/client";
import { useCan } from "./useCan";
import { useDebounced } from "./useDebounced";

export type AddressSuggestion = {
  address: string;
  name: string | null;
  /** A contact's company, to tell two people of the same name apart. */
  detail: string | null;
};

/** Whether text is a whole email address (not part of one being typed). */
export function completeAddress(text: string): boolean {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(text);
}

/** What is being typed: the part after the last comma or semicolon. */
export function typedAddress(value: string): string {
  return value.split(/[,;]/).pop()?.trim() ?? "";
}

/** The value with what is being typed replaced by the chosen address. */
export function withAddress(value: string, address: string): string {
  const cut = Math.max(value.lastIndexOf(","), value.lastIndexOf(";"));
  const before = cut < 0 ? "" : `${value.slice(0, cut + 1).trimEnd()} `;
  return `${before}${address}, `;
}

/** The suggestions for typed: the address typed exactly first, then those
 * whose address or a word of whose name starts with it, then the rest (each
 * group in the order given: most used first). */
export function ranked<T extends { address: string; name: string | null }>(items: T[], typed: string): T[] {
  const t = typed.trim().toLowerCase();
  const rank = (s: T) => {
    if (s.address === t) return 0;
    const words = (s.name ?? "").toLowerCase().split(/\s+/);
    return s.address.startsWith(t) || words.some((w) => w.startsWith(t)) ? 1 : 2;
  };
  return items.map((s, i) => ({ s, i, r: rank(s) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.s);
}

/** The suggestions from every source, once each (in lower case; the first
 * source's name kept, a missing name or company filled from a later one),
 * without those already in the box and those that do not hold what is typed
 * in their address or name; ranked, at most eight. */
export function mergeSuggestions(sources: AddressSuggestion[][], typed: string, already: string[]): AddressSuggestion[] {
  const t = typed.trim().toLowerCase();
  const taken = new Set(already.map((e) => e.trim().toLowerCase()));
  const byAddress = new Map<string, AddressSuggestion>();
  for (const source of sources) {
    for (const s of source) {
      const address = s.address.trim().toLowerCase();
      if (!address || (taken.has(address) && address !== t)) continue;
      if (!address.includes(t) && !(s.name ?? "").toLowerCase().includes(t)) continue;
      const had = byAddress.get(address);
      byAddress.set(address, had ? { address, name: had.name ?? s.name, detail: had.detail ?? s.detail } : { address, name: s.name, detail: s.detail });
    }
  }
  return ranked([...byAddress.values()], t).slice(0, 8);
}

/** The suggestions for what is typed (asked once typing pauses), while open. */
export function useAddressSuggestions(typed: string, open: boolean, already: string[]): AddressSuggestion[] {
  const asked = useDebounced(typed.trim(), 200);
  const key = asked.toLowerCase();
  const on = open && asked.length > 0;
  const canMail = useCan("emails:send");
  const canCalendar = useCan("calendars:use");
  const canContacts = useCan("contacts:read");
  const mail = useQuery({
    queryKey: ["addresses", "mail", key],
    queryFn: async ({ signal }) => unwrap(await api.GET("/v1/outlook/addresses", { params: { query: { q: asked } }, signal })).items,
    enabled: on && canMail, staleTime: 5 * 60_000, placeholderData: keepPreviousData,
  });
  const calendar = useQuery({
    queryKey: ["addresses", "calendar", key],
    queryFn: async ({ signal }) => unwrap(await api.GET("/v1/calendar/attendees", { params: { query: { q: asked } }, signal })).items,
    enabled: on && canCalendar, staleTime: 60_000, placeholderData: keepPreviousData,
  });
  const contacts = useQuery({
    queryKey: ["addresses", "contacts", key],
    queryFn: async ({ signal }) => unwrap(await api.GET("/v1/contacts", { params: { query: { q: asked, status: "active", limit: 8 } }, signal })).items,
    enabled: on && canContacts, staleTime: 60_000, placeholderData: keepPreviousData,
  });
  if (!open || typed.trim() === "") return [];
  return mergeSuggestions([
    (mail.data ?? []).map((a) => ({ address: a.address, name: a.name, detail: null })),
    (calendar.data ?? []).map((p) => ({ address: p.email, name: p.name, detail: null })),
    (contacts.data ?? [])
      .filter((c) => c.email && c.emailCheckStatus !== "invalid" && c.mailboxStatus !== "invalid") // a known bounce is not offered
      .map((c) => ({ address: c.email ?? "", name: c.fullName, detail: c.companyName })),
  ], typed, already);
}
