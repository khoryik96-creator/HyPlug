// Whose records a list shows: anyone's, yours, some teammates', or those
// nobody owns. A dropdown of ticks that stays open while choosing, like the
// dashboard's people picker; the choice is kept in the page's address, so
// going back to the list (or sharing its link) keeps it.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { api, unwrap } from "../api/client";
import { usersKey } from "../api/keys";
import { hashParam } from "../hashQuery";

/** "me", "none" (nobody's) or user ids; none chosen: anyone's. */
export type Owners = string[];

const ORDER = (v: string) => (v === "me" ? 0 : v === "none" ? 2 : 1);

/** At most this many ticked at once (what the lists take). */
export const MAX_OWNERS = 50;

/** What the pill says: "Anyone", "Me", "Aina", "Me, Aina", "No owner", "3 people" or "2 people + no owner". */
export function ownersLabel(owners: Owners, names: Map<string, string>): string {
  if (owners.length === 0) return "Anyone";
  if (owners.length > 2) {
    const people = owners.filter((o) => o !== "none").length;
    return `${String(people)} people${people < owners.length ? " + no owner" : ""}`;
  }
  return [...owners].sort((a, b) => ORDER(a) - ORDER(b))
    .map((o) => (o === "me" ? "Me" : o === "none" ? "No owner" : names.get(o) ?? "Someone who left")).join(", ");
}

/**
 * The owners chosen for a list, read from and written to the page's address
 * (?owner=me,usr_…), with the address's other parts kept. Writing does not
 * reload the page or add a step to Back.
 */
export function useOwners(): [Owners, (o: Owners) => void] {
  const [owners, setOwners] = useState<Owners>(() => hashParam("owner").split(",").filter(Boolean));
  const choose = (next: Owners) => {
    setOwners(next);
    try {
      const hash = window.location.hash || "#/";
      const at = hash.indexOf("?");
      const params = new URLSearchParams(at < 0 ? "" : hash.slice(at + 1));
      if (next.length > 0) params.set("owner", next.join(",")); else params.delete("owner");
      const query = params.toString().replace(/%2C/g, ",");
      window.history.replaceState(window.history.state, "", `${at < 0 ? hash : hash.slice(0, at)}${query ? `?${query}` : ""}`);
    } catch { /* not kept in the address */ }
  };
  return [owners, choose];
}

/** The chosen owners with your own id (from a shared link) as "me", each once. */
function asMe(value: Owners, meId?: string): Owners {
  return [...new Set(value.map((v) => (meId && v === meId ? "me" : v)))];
}

/**
 * The teammates, and those who have left (who still own what they added), once
 * there is someone to name or to choose (not on every list's first load).
 */
function useTeam(someone: boolean) {
  const users = useQuery({ queryKey: usersKey, queryFn: async () => unwrap(await api.GET("/v1/users")).items, staleTime: 60_000, enabled: someone });
  const former = useQuery({ queryKey: [...usersKey, "former"], staleTime: 60_000, enabled: someone,
    queryFn: async () => unwrap(await api.GET("/v1/users", { params: { query: { former: true } } })).items });
  return { users, former };
}

/** What a chosen owner filter says, for its chip under the search bar ("Owner: Me, Aina"); "" when it is Anyone. */
export function useOwnersChip(given: Owners, meId?: string): string {
  const value = asMe(given, meId);
  const { users, former } = useTeam(value.some((v) => v !== "me" && v !== "none"));
  if (value.length === 0) return "";
  const names = new Map([...(former.data ?? []), ...(users.data ?? [])].map((u) => [u.id, u.name]));
  return `Owner: ${ownersLabel(value, names)}`;
}

/**
 * The owner filter. In a list's Filters panel (`field`) it is a labelled
 * dropdown like the panel's others; on its own, a pill.
 */
export function OwnerFilter({ value: given, onChange, meId, field = false }: { value: Owners; onChange: (o: Owners) => void; meId?: string; field?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  // The list opens rightwards from the pill, moved left as far as it must to stay on the screen
  // (a 16px gutter): wherever the pill sits in its bar (after Role and Status on a phone's Contacts).
  useLayoutEffect(() => {
    if (!open || !root.current || !list.current) return;
    const gutter = 16;
    const pill = root.current.getBoundingClientRect().left;
    const over = pill + list.current.offsetWidth - (window.innerWidth - gutter);
    setShift(over > 0 ? -Math.min(over, Math.max(0, pill - gutter)) : 0);
  }, [open]);
  const value = asMe(given, meId);
  const { users, former } = useTeam(open || value.some((v) => v !== "me" && v !== "none"));
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("pointerdown", outside); };
  }, [open]);
  const everyone = users.data ?? [];
  const left = former.data ?? [];
  const names = new Map([...left, ...everyone].map((u) => [u.id, u.name]));
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  // Teammates by name (yourself is "Me"); then who has left, and anyone chosen
  // no longer known, to be found or unticked.
  const mates = everyone.filter((u) => u.id !== meId).sort(byName);
  const gone = [...left, ...value.filter((v) => v !== "me" && v !== "none" && !names.has(v)).map((id) => ({ id, name: "Someone who left" }))].sort(byName);
  const chosen = new Set(value);
  const full = value.length >= MAX_OWNERS;
  const toggle = (v: string) => { onChange(chosen.has(v) ? value.filter((x) => x !== v) : [...value, v]); };
  const tick = (v: string, label: string) => (
    <label key={v}><input type="checkbox" checked={chosen.has(v)} disabled={full && !chosen.has(v)} onChange={() => { toggle(v); }} />{label}</label>
  );
  return (
    <div className={`people-picker owner-filter${field ? " multi" : ""}`} ref={root}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation(); // closes this list only, not the Filters panel around it
        setOpen(false);
        root.current?.querySelector("button")?.focus();
      }}>
      {field && <span className="multi-label" aria-hidden="true">Owner</span>}
      <button type="button" className={field ? `multi-button${value.length > 0 ? " set" : ""}` : `search-pill${value.length > 0 ? " on" : ""}`}
        aria-haspopup="true" aria-expanded={open} aria-label={`Owner: ${ownersLabel(value, names)}`} onClick={() => { setOpen(!open); }}>
        {field ? <span>{ownersLabel(value, names)}</span> : <><span className="owner-filter-what">Owner:</span> {ownersLabel(value, names)}</>}
        <span aria-hidden className={field ? "multi-caret" : undefined}>▾</span>
      </button>
      {open && (
        <div ref={list} className="people-picker-list" role="group" aria-label="Whose to show" style={shift ? { left: shift } : undefined}>
          <label className="people-picker-team">
            <input type="checkbox" checked={value.length === 0} onChange={() => { onChange([]); }} />Anyone
          </label>
          {tick("me", "Me")}
          {mates.map((u) => tick(u.id, u.name))}
          {tick("none", "No owner")}
          {gone.length > 0 && <div className="people-picker-group" role="presentation">Former teammates</div>}
          {gone.map((u) => tick(u.id, u.name))}
          {full && <p className="muted people-picker-note">Up to {MAX_OWNERS} at once.</p>}
        </div>
      )}
    </div>
  );
}
