// Whose records a list shows: anyone's, yours, some teammates', or those
// nobody owns. A dropdown of ticks that stays open while choosing, like the
// dashboard's people picker; the choice is kept in the page's address, so
// going back to the list (or sharing its link) keeps it.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, unwrap } from "../api/client";
import { usersKey } from "../api/keys";
import { hashParam } from "../hashQuery";

/** "me", "none" (nobody's) or user ids; none chosen: anyone's. */
export type Owners = string[];

const ORDER = (v: string) => (v === "me" ? 0 : v === "none" ? 2 : 1);

/** What the pill says: "Anyone", "Me", "Aina", "Me, Aina", "No owner" or "3 people". */
export function ownersLabel(owners: Owners, names: Map<string, string>): string {
  if (owners.length === 0) return "Anyone";
  if (owners.length > 2) return `${String(owners.length)} people`;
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

export function OwnerFilter({ value, onChange, meId }: { value: Owners; onChange: (o: Owners) => void; meId?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // The teammates once there is someone to name or to choose (not on every list's first load).
  const users = useQuery({ queryKey: usersKey, queryFn: async () => unwrap(await api.GET("/v1/users")).items, staleTime: 60_000,
    enabled: open || value.some((v) => v !== "me" && v !== "none") });
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("pointerdown", outside); };
  }, [open]);
  const everyone = users.data ?? [];
  const names = new Map(everyone.map((u) => [u.id, u.name]));
  // Teammates by name (yourself is "Me"); someone chosen who has left stays, to be unticked.
  const mates = [...everyone.filter((u) => u.id !== meId), ...value.filter((v) => v !== "me" && v !== "none" && !names.has(v)).map((id) => ({ id, name: "Someone who left" }))]
    .sort((a, b) => a.name.localeCompare(b.name));
  const chosen = new Set(value);
  const toggle = (v: string) => { onChange(chosen.has(v) ? value.filter((x) => x !== v) : [...value, v]); };
  const tick = (v: string, label: string) => (
    <label key={v}><input type="checkbox" checked={chosen.has(v)} onChange={() => { toggle(v); }} />{label}</label>
  );
  return (
    <div className="people-picker owner-filter" ref={root}
      onKeyDown={(e) => { if (e.key === "Escape") { setOpen(false); root.current?.querySelector("button")?.focus(); } }}>
      <button type="button" className={`search-pill${value.length > 0 ? " on" : ""}`} aria-haspopup="true" aria-expanded={open}
        aria-label={`Owner: ${ownersLabel(value, names)}`} onClick={() => { setOpen(!open); }}>
        <span className="owner-filter-what">Owner:</span> {ownersLabel(value, names)} <span aria-hidden>▾</span>
      </button>
      {open && (
        <div className="people-picker-list" role="group" aria-label="Whose to show">
          <label className="people-picker-team">
            <input type="checkbox" checked={value.length === 0} onChange={() => { onChange([]); }} />Anyone
          </label>
          {tick("me", "Me")}
          {mates.map((u) => tick(u.id, u.name))}
          {tick("none", "No owner")}
        </div>
      )}
    </div>
  );
}
