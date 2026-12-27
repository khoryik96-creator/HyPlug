// What a view of a list is: ready-made ones (Looking out, HR...), which set
// the filters, and those a person saved, which bring back all of a search.

/** What a list is narrowed to, and in which order it stands: F is its own filters. */
export interface Shown<F> {
  q: string;
  /** The words are looked for by their meaning (candidates). */
  byMeaning: boolean;
  filters: F;
  owners: string[];
  folder: string | null;
  sort: string;
}

export interface ReadyView<F> {
  key: string;
  label: string;
  filters: F;
}

const parts = (o: object) => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]: [string, unknown]) => [k, Array.isArray(v) ? [...(v as unknown[])].sort() : v]));

/** The same filters, in whatever order they were chosen. */
export const sameFilters = (a: object, b: object): boolean => parts(a) === parts(b);

/** A ready-made view is what is shown: its filters and nothing more (the words typed look within it). */
export const isReady = <F extends object>(v: ReadyView<F>, s: Shown<F>): boolean => s.owners.length === 0 && s.folder === null && sameFilters(v.filters, s.filters);

/** Two of a list's looks find the same: the order is no part of it. */
export function sameFind<F extends object>(a: Shown<F>, b: Shown<F>): boolean {
  return a.q.trim() === b.q.trim() && (a.q.trim() === "" || a.byMeaning === b.byMeaning) && a.folder === b.folder
    && sameFilters({ owners: a.owners }, { owners: b.owners }) && sameFilters(a.filters, b.filters);
}

/** Anything typed or chosen: something to save. */
export const isNarrowed = <F extends object>(s: Shown<F>, none: F): boolean => s.q.trim() !== "" || s.owners.length > 0 || s.folder !== null || !sameFilters(s.filters, none);

type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v : "");
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * A saved view as this version of the app reads it: a filter there is no more is left out, one that came since
 * stands as when nothing is chosen (`none`; a null in it is a number that may be left out).
 */
export function readSaved<F extends object>(saved: unknown, none: F): Shown<F> {
  const raw = isRaw(saved) ? saved : {}, kept = isRaw(raw.filters) ? raw.filters : {};
  const filters = Object.fromEntries(Object.entries(none).map(([k, usual]: [string, unknown]) => {
    const v = kept[k];
    if (Array.isArray(usual)) return [k, texts(v)];
    if (usual === null) return [k, typeof v === "number" ? v : null];
    return [k, typeof v === typeof usual ? v : usual];
  })) as F;
  return { q: text(raw.q), byMeaning: raw.byMeaning === true, filters, owners: texts(raw.owners), folder: text(raw.folder) || null, sort: text(raw.sort) };
}
