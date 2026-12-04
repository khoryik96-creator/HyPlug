// One of the company's dropdowns in Settings: its options in order, each
// renamed, hidden, reordered or deleted (those that come with HyPlug too,
// 1.128.0: one records still have is kept for them, listed under the list to
// bring back), and new ones added (not to work type and work arrangement). A rename in a
// list kept on candidates (specialization, IT skills, certifications) is
// confirmed first, saying how many candidates it changes; a list a colleague
// changed meanwhile is reloaded instead of overwritten.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Schemas, unwrap } from "../api/client";
import { candidatesKey, fieldSettingsKey } from "../api/keys";
import { preferencesKey } from "../components/candidateColumns";
import { chipStyle } from "../components/companyCategory";
import { ErrorMessage } from "../components/ErrorMessage";
import { fieldErrors } from "../components/forms";
import { useSettingsAnchor } from "../components/useSettingsAnchor";
import { NOTICE_UNIT, keysOf } from "../labels";

type List = Schemas["FieldList"];
type Row = { key?: string; label: string; hint: string; color: string; hidden: boolean; builtIn: boolean };
/** A rename a save would carry over to candidates, and to how many. */
export type Renamed = { from: string; to: string; records: number; favourites?: number };

const rowOf = (o: Schemas["FieldOption"]): Row => ({ ...o, hint: o.hint ?? "", color: o.color ?? "#6b7280" });
/** The options in the list, and those deleted but kept for the records that have them. */
const live = (options: Schemas["FieldOption"][]) => options.filter((o) => !o.removed).map(rowOf);
const deletedOf = (options: Schemas["FieldOption"][]) => options.filter((o) => o.removed);
const count = (n: number) => n.toLocaleString("en");

/** Lists kept on candidates as their words: a rename carries over to them. */
export const WORD_LISTS: Schemas["FieldListName"][] = ["specialization", "it_skill", "certification"];

/** The renames a refused save reported (SETTINGS_RENAME_NOT_CONFIRMED), or null for any other error. */
export function renamesToConfirm(error: unknown): Renamed[] | null {
  if (!(error instanceof ApiError) || error.code !== "SETTINGS_RENAME_NOT_CONFIRMED") return null;
  const renamed = error.details.renamed;
  return Array.isArray(renamed) ? (renamed as Renamed[]) : [];
}

/** The question before renaming on candidates: "Rename “Golang” to “Go” on 1,240 candidates?" */
export function confirmQuestion(renamed: Renamed[]): string {
  const total = renamed.reduce((n, r) => n + r.records, 0);
  const on = `on ${count(total)} ${total === 1 ? "candidate" : "candidates"}`;
  const [only] = renamed;
  return renamed.length === 1 && only ? `Rename “${only.from}” to “${only.to}” ${on}?` : `Rename ${String(renamed.length)} words ${on}?`;
}

export function ListEditor({ list }: { list: List }) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Row[]>(() => live(list.options));
  const [deleted, setDeleted] = useState(() => deletedOf(list.options));
  // The list as loaded: a list a colleague changed since is not overwritten.
  const [version, setVersion] = useState(list.version);
  const [adding, setAdding] = useState({ label: "", hint: "", color: "#2563eb", value: "1", unit: "month" });
  const save = useMutation({
    mutationFn: async ({ send, confirmRenames }: { send: Row[]; confirmRenames: boolean }) => unwrap(await api.PUT("/v1/settings/fields/lists/{fieldList}", {
      params: { path: { fieldList: list.name } },
      body: { options: send.map((r) => ({ ...(r.key ? { key: r.key } : {}), label: r.label, hidden: r.hidden, ...(list.hints ? { hint: r.hint } : {}),
        ...(list.colors ? { color: r.color } : {}) })), version, ...(confirmRenames ? { confirmRenames } : {}) },
    })),
    onSuccess: (saved) => {
      setRows(live(saved.options));
      setDeleted(deletedOf(saved.options));
      setVersion(saved.version);
      void queryClient.invalidateQueries({ queryKey: fieldSettingsKey });
      if (WORD_LISTS.includes(list.name)) {
        // A rename reaches candidates (and their versions) and everyone's favourites.
        void queryClient.invalidateQueries({ queryKey: candidatesKey });
        void queryClient.invalidateQueries({ queryKey: ["candidate"] });
        void queryClient.invalidateQueries({ queryKey: preferencesKey });
      }
    },
  });
  const toConfirm = renamesToConfirm(save.error);
  const stale = save.error instanceof ApiError && save.error.code === "CONFLICT_STALE_VERSION";
  const errors = fieldErrors(save.error);
  const update = (i: number, change: Partial<Row>) => { setRows(rows.map((r, j) => (j === i ? { ...r, ...change } : r))); };
  const move = (i: number, by: number) => {
    const next = [...rows];
    const [r] = next.splice(i, 1);
    if (r) next.splice(i + by, 0, r);
    setRows(next);
  };
  // The words renamed changed in the list only: each new word added, its old one removed.
  const listOnly = (renamed: Renamed[]) => rows.map((r) => (renamed.some((x) => x.from === r.key) ? { ...r, key: undefined } : r));
  const reload = async () => {
    const fresh = await queryClient.query({ queryKey: fieldSettingsKey, queryFn: async () => unwrap(await api.GET("/v1/settings/fields")), staleTime: 0 });
    const now = fresh.lists.find((l) => l.name === list.name);
    if (now) {
      setRows(live(now.options));
      setDeleted(deletedOf(now.options));
      setVersion(now.version);
    }
    save.reset();
  };
  const notice = list.name === "notice_period";
  const noticeId = notice ? "notice-period" : undefined;
  const target = useSettingsAnchor(noticeId);
  const add = () => {
    if (notice) {
      const n = Number(adding.value);
      const unit = NOTICE_UNIT[adding.unit as Schemas["NoticePeriodUnit"]];
      setRows([...rows, { key: `${String(n)}_${adding.unit}`, label: n === 0 ? "Immediately" : `${String(n)} ${n === 1 ? unit.one : unit.many}`, hint: "", color: "", hidden: false, builtIn: false }]);
    } else if (adding.label.trim()) {
      setRows([...rows, { label: adding.label.trim(), hint: adding.hint.trim(), color: adding.color, hidden: false, builtIn: false }]);
    }
    setAdding({ ...adding, label: "", hint: "" });
  };
  return (
    <section className="panel" aria-label={list.label} id={noticeId} ref={target} tabIndex={notice ? -1 : undefined}>
      <h4>{list.label}</h4>
      {WORD_LISTS.includes(list.name) && <p className="muted small">Renaming a word renames it on the candidates who have it. A word removed stays on the candidates who have it.</p>}
      <div className="table-scroll">
        <table>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key ?? `new-${String(i)}`}>
                <td>
                  {list.colors && (
                    <input type="color" className="color-input" aria-label={`Colour of ${r.label || `option ${String(i + 1)}`}`} value={r.color}
                      onChange={(e) => { update(i, { color: e.target.value }); }} />
                  )}
                  <input className="option-label" aria-label={`${list.label} option ${String(i + 1)}`} value={r.label} onChange={(e) => { update(i, { label: e.target.value }); }} />
                  {list.colors && <span className="category-chip" style={chipStyle(r.color)}>{r.label || "…"}</span>}
                  {list.hints && (
                    <input className="hint-input" aria-label={`Hint for ${r.label || `option ${String(i + 1)}`}`} placeholder="Hint: what to write (optional)"
                      maxLength={300} value={r.hint} onChange={(e) => { update(i, { hint: e.target.value }); }} />
                  )}
                  {errors[`options[${String(i)}].label`] && <small className="error">{errors[`options[${String(i)}].label`]}</small>}
                  {errors[`options[${String(i)}].hint`] && <small className="error">{errors[`options[${String(i)}].hint`]}</small>}
                  {errors[`options[${String(i)}].key`] && <small className="error">{errors[`options[${String(i)}].key`]}</small>}
                  {errors[`options[${String(i)}].color`] && <small className="error">{errors[`options[${String(i)}].color`]}</small>}
                </td>
                <td>
                  <label className="check"><input type="checkbox" checked={r.hidden} onChange={(e) => { update(i, { hidden: e.target.checked }); }} /> Hidden</label>
                </td>
                <td>
                  <span className="row">
                  <button type="button" className="link" aria-label={`Move ${r.label} up`} disabled={i === 0} onClick={() => { move(i, -1); }}>↑</button>
                  <button type="button" className="link" aria-label={`Move ${r.label} down`} disabled={i === rows.length - 1} onClick={() => { move(i, 1); }}>↓</button>
                  <button type="button" className="link" aria-label={`Delete ${r.label}`}
                    title={r.builtIn ? "Comes with HyPlug: records that have it keep it, and it can be brought back" : "Records that have it keep it"}
                    onClick={() => { setRows(rows.filter((_, j) => j !== i)); }}>Delete</button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {deleted.some((d) => !rows.some((r) => r.key === d.key)) && (
        <p className="muted small list-deleted">
          Deleted, kept for the records that have them:{" "}
          {deleted.filter((d) => !rows.some((r) => r.key === d.key)).map((d, i) => (
            <span key={d.key}>{i > 0 && " · "}{d.label.replace(/ \(removed\)$/, "")}{" "}
              <button type="button" className="link" aria-label={`Bring back ${d.label.replace(/ \(removed\)$/, "")}`}
                onClick={() => { setRows([...rows, { ...rowOf(d), label: d.label.replace(/ \(removed\)$/, ""), hidden: false }]); }}>Bring back</button>
            </span>
          ))}
        </p>
      )}
      {list.kind === "fixed" && <p className="muted small">Job boards need these: rename, hide or delete them; no new ones.</p>}
      {list.kind === "open" && (
        <div className="row">
          {notice ? (
            <>
              <input aria-label="Number" type="number" min={0} max={365} value={adding.value} onChange={(e) => { setAdding({ ...adding, value: e.target.value }); }} />
              <select aria-label="Unit" value={adding.unit} onChange={(e) => { setAdding({ ...adding, unit: e.target.value }); }}>
                {keysOf(NOTICE_UNIT).map((u) => <option key={u} value={u}>{NOTICE_UNIT[u].many}</option>)}
              </select>
            </>
          ) : (
            <>
              <input aria-label={`New ${list.label.toLowerCase()} option`} placeholder={list.hints ? "New item" : list.name === "contact_role" ? "New role" : list.name === "claim_receipt_type" ? "New receipt type" : list.colors ? "New category" : "New option"} value={adding.label}
                onChange={(e) => { setAdding({ ...adding, label: e.target.value }); }} />
              {list.colors && (
                <input type="color" className="color-input" aria-label="Colour of the new category" value={adding.color}
                  onChange={(e) => { setAdding({ ...adding, color: e.target.value }); }} />
              )}
              {list.hints && (
                <input aria-label={`Hint for the new ${list.label.toLowerCase()} item`} placeholder="Hint (optional)" maxLength={300} value={adding.hint}
                  onChange={(e) => { setAdding({ ...adding, hint: e.target.value }); }} />
              )}
            </>
          )}
          <button type="button" className="link" onClick={add}>Add</button>
        </div>
      )}
      {errors.options && <p className="error">{errors.options}</p>}
      {toConfirm ? (
        <div className="panel warning-panel" role="alertdialog" aria-label="Confirm the rename">
          <p><strong>{confirmQuestion(toConfirm)}</strong></p>
          <ul className="small">
            {toConfirm.map((r) => (
              <li key={r.from}>“{r.from}” becomes “{r.to}” on {count(r.records)} {r.records === 1 ? "candidate" : "candidates"}, whoever owns them
                {r.favourites ? `, and in ${count(r.favourites)} ${r.favourites === 1 ? "person's" : "people's"} favourites` : ""}.</li>
            ))}
          </ul>
          <p className="muted small">Or change the list only: the new word is added and the old one removed, and the candidates keep the old word.</p>
          <div className="row">
            <button type="button" className="primary" disabled={save.isPending} onClick={() => { save.mutate({ send: rows, confirmRenames: true }); }}>Rename on candidates</button>
            <button type="button" disabled={save.isPending} onClick={() => { save.mutate({ send: listOnly(toConfirm), confirmRenames: false }); }}>Change the list only</button>
            <button type="button" className="link" disabled={save.isPending} onClick={() => { save.reset(); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={save.isPending} onClick={() => { save.mutate({ send: rows, confirmRenames: false }); }}>Save {list.label.toLowerCase()}</button>
      )}
      {save.isSuccess && <span className="muted" role="status"> Saved.</span>}
      {stale ? (
        <p className="error" role="alert">
          A colleague changed this list since you opened it. <button type="button" className="link" onClick={() => { void reload(); }}>Reload the list</button> (your
          changes here are dropped) and make them again.
        </p>
      ) : !toConfirm && <ErrorMessage error={save.error} />}
    </section>
  );
}
