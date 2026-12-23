import { useQuery } from "@tanstack/react-query";
import { type FocusEvent, type KeyboardEvent, useState } from "react";

export interface Picked {
  id: string;
  name: string;
}
type Found = Picked & { detail?: string | null };

/**
 * Choose a record by typing part of its name: shows up to `search` results as
 * buttons, then the choice with a "Change" button. `id` labels the search
 * input (for Field). `queryKey` identifies the search in the cache. With
 * `add`, the last choice adds a record by what is typed (`add.label(text)`).
 * `over`: the results lie over what is below instead of pushing it down, until
 * you go elsewhere on the page or press Escape. A search that finds more than
 * it gives says so with `more`. `start` is what the search begins with, as if
 * it had been typed. `browse`: a few are listed before anything is typed
 * (`search("")`), for a short list nobody knows by heart (a company's
 * contacts). Enter while they are listed chooses the only one, and never
 * submits the form around with nothing chosen. `onTyped` is told what is typed
 * and not chosen from yet.
 */
export function SearchPicker({ id, value, onChange, search, queryKey, placeholder, noMatch, add, over = false, start = "", browse = false, onTyped, ...aria }: {
  id?: string;
  value: Picked | null;
  onChange: (picked: Picked | null) => void;
  search: (text: string) => Promise<Found[] | { items: Found[]; more: boolean }>;
  queryKey: readonly unknown[];
  placeholder: string;
  noMatch: string;
  add?: { label: (text: string) => string; onAdd: (text: string) => void } | undefined;
  over?: boolean;
  start?: string | undefined;
  browse?: boolean;
  onTyped?: (text: string) => void;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [q, setQ] = useState(start);
  const [away, setAway] = useState(false); // over: gone elsewhere on the page, so its results are out of the way
  const text = q.trim();
  const listed = text !== "" || browse;
  const results = useQuery({
    queryKey: [...queryKey, "picker", text],
    queryFn: () => search(text),
    enabled: value === null && listed,
  });

  const found = Array.isArray(results.data) ? results.data : results.data?.items;
  const more = !Array.isArray(results.data) && results.data?.more;
  const choose = (r: Picked) => { setQ(""); onChange({ id: r.id, name: r.name }); };

  if (value) {
    return (
      <div className="row">
        <span id={id}>{value.name}</span>
        <button type="button" className="link" onClick={() => { onChange(null); setQ(""); }}>Change</button>
      </div>
    );
  }
  const hides = over && {
    className: "picker-over",
    onFocus: () => { setAway(false); },
    onBlur: (e: FocusEvent<HTMLDivElement>) => { setAway(!e.currentTarget.contains(e.relatedTarget)); },
    onKeyDown: (e: KeyboardEvent) => { if (e.key === "Escape" && q !== "") { e.stopPropagation(); setQ(""); } },
  };
  return (
    <div {...hides}>
      <input id={id} {...aria} placeholder={placeholder} value={q} onChange={(e) => { setQ(e.target.value); setAway(false); onTyped?.(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !listed) return;
          e.preventDefault();
          const only = found?.length === 1 && !add && !e.nativeEvent.isComposing ? found[0] : undefined;
          if (only) choose(only);
        }} />
      {listed && !away && (
        // Can have the focus: a click between the results, or on their scrollbar, is not one elsewhere.
        <div className="picker-results" tabIndex={over ? -1 : undefined}>
          {found?.map((r) => (
            <button key={r.id} type="button" className="link" onClick={() => { choose(r); }}>
              {r.name}{r.detail ? <span className="muted"> · {r.detail}</span> : null}
            </button>
          ))}
          {found?.length === 0 && <span className="muted">{noMatch}</span>}
          {more && <span className="muted small">More match: type more words to find them.</span>}
          {add && found && (
            <button type="button" className="link picker-add" onClick={() => { add.onAdd(text); }}>+ {add.label(text)}</button>
          )}
        </div>
      )}
    </div>
  );
}
