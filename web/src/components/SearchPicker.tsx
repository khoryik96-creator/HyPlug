import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

export interface Picked {
  id: string;
  name: string;
}

/**
 * Choose a record by typing part of its name: shows up to `search` results as
 * buttons, then the choice with a "Change" button. `id` labels the search
 * input (for Field). `queryKey` identifies the search in the cache. With
 * `add`, the last choice adds a record by what is typed (`add.label(text)`).
 * `browse`: a few are listed before anything is typed (`search("")`), for a
 * short list nobody knows by heart (a company's contacts). Enter while they are
 * listed chooses the only one, and never submits the form around with nothing
 * chosen. `onTyped` is told what is typed and not chosen from yet.
 */
export function SearchPicker({ id, value, onChange, search, queryKey, placeholder, noMatch, add, browse = false, onTyped, ...aria }: {
  id?: string;
  value: Picked | null;
  onChange: (picked: Picked | null) => void;
  search: (text: string) => Promise<(Picked & { detail?: string | null })[]>;
  queryKey: readonly unknown[];
  placeholder: string;
  noMatch: string;
  add?: { label: (text: string) => string; onAdd: (text: string) => void } | undefined;
  browse?: boolean;
  onTyped?: (text: string) => void;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [q, setQ] = useState("");
  const text = q.trim();
  const listed = text !== "" || browse;
  const results = useQuery({
    queryKey: [...queryKey, "picker", text],
    queryFn: () => search(text),
    enabled: value === null && listed,
  });

  const choose = (r: Picked) => { setQ(""); onChange({ id: r.id, name: r.name }); };

  if (value) {
    return (
      <div className="row">
        <span id={id}>{value.name}</span>
        <button type="button" className="link" onClick={() => { onChange(null); setQ(""); }}>Change</button>
      </div>
    );
  }
  return (
    <div>
      <input id={id} {...aria} placeholder={placeholder} value={q} onChange={(e) => { setQ(e.target.value); onTyped?.(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !listed) return;
          e.preventDefault();
          const only = results.data?.length === 1 && !add && !e.nativeEvent.isComposing ? results.data[0] : undefined;
          if (only) choose(only);
        }} />
      {listed && (
        <div className="picker-results">
          {results.data?.map((r) => (
            <button key={r.id} type="button" className="link" onClick={() => { choose(r); }}>
              {r.name}{r.detail ? <span className="muted"> · {r.detail}</span> : null}
            </button>
          ))}
          {results.data?.length === 0 && <span className="muted">{noMatch}</span>}
          {add && results.data && (
            <button type="button" className="link picker-add" onClick={() => { add.onAdd(text); }}>+ {add.label(text)}</button>
          )}
        </div>
      )}
    </div>
  );
}
