// The views of a list as chips over it, each with how many it finds: the
// ready-made ones, the person's own, and saving what the list shows as one
// more. Beside the CVs, where the column is narrow, the rest are in a menu.
import { type ReactNode, type SubmitEvent, useState } from "react";

import { MoreIcon, PlusIcon } from "../../ActionIcons";
import { ErrorMessage } from "../../ErrorMessage";
import { Menu } from "../../Menu";
import type { ListViews, ViewChip } from "./useListViews";
import "./view-chips.css";

/** The longest name (SavedViewCreate). */
const NAME_MAX = 60;

const Count = ({ n }: { n: number | undefined }) => n === undefined ? null : <>{" "}<span className="view-count">{n.toLocaleString("en-US")}</span></>;

function Chip({ view }: { view: ViewChip }) {
  return (
    <button type="button" className={`view-chip${view.on ? " on" : ""}${view.changed ? " changed" : ""}`} aria-current={view.on ? "true" : undefined}
      disabled={view.gone !== undefined} title={view.gone} onClick={view.open}>
      <span className="view-name">{view.label}</span><Count n={view.count} />
    </button>
  );
}

/** A name to type, for a new view or a view's new name. */
function Naming({ usual = "", label, does, busy, onName, onClose }: { usual?: string; label: string; does: string; busy: boolean; onName: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(usual);
  const send = (e: SubmitEvent) => { e.preventDefault(); if (name.trim()) onName(name.trim()); };
  return (
    <form className="view-naming" onSubmit={send}>
      <input aria-label={label} placeholder="Name of the view" maxLength={NAME_MAX} autoFocus value={name} onChange={(e) => { setName(e.target.value); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }} />
      <button type="submit" className="pill-btn primary" disabled={!name.trim() || busy}>{does}</button>
      <button type="button" className="link small" onClick={onClose}>Cancel</button>
    </form>
  );
}

/** Saving what the list shows: a button, then the view's name. */
function useSaving(views: ListViews) {
  const [step, setStep] = useState<"" | "name" | "nothing">("");
  const start = () => { views.save.reset(); setStep(views.narrowed ? "name" : "nothing"); };
  const close = () => { views.save.reset(); setStep(""); };
  return {
    start, close, naming: step === "name",
    form: <Naming label="Name of the new view" does="Save" busy={views.save.isPending} onName={(name) => { views.keep(name, close); }} onClose={close} />,
    says: step === "nothing" && !views.narrowed
      ? <p className="view-says small" role="status">Search or choose filters first: a view keeps them, so that they are one press away.</p>
      : <ErrorMessage error={views.save.error} fields />,
  };
}

export function ViewChips({ views, tools }: { views: ListViews; /** The list's view tools, at the row's end. */ tools?: ReactNode }) {
  const saving = useSaving(views);
  const [renaming, setRenaming] = useState<string | null>(null);
  const hasOwn = views.chips.some((v) => v.saved);
  const named = views.chips.find((v) => v.key === renaming);
  const { change, remove } = views;
  // Whoever has saved one knows what the plus is for: it is all there is then, beside the last of theirs.
  const add = (
    <button type="button" className={`view-add${hasOwn ? " plus" : ""}`} aria-label="Save a view" title="Keep this search and its filters as a view of your own"
      onClick={() => { setRenaming(null); saving.start(); }}><PlusIcon />{!hasOwn && "Save a view"}</button>
  );
  return (
    <div className="views">
      <div className="views-row">
        <nav className="view-strip" aria-label="Views">
          {views.chips.map((v) => !v.saved ? <Chip key={v.key} view={v} /> : (
            <span key={v.key} className="view-own">
              <Chip view={v} />
              {v.changed && <button type="button" className="view-add" disabled={change.isPending} title={`Keep what the list shows now as ${v.label}`} onClick={() => { change.mutate({ id: v.key }); }}>Save changes</button>}
              {(v.on || v.changed || v.gone !== undefined) && (
                <Menu className="view-more" ariaLabel={`Change ${v.label}`} label={<MoreIcon />}>
                  {(close) => (
                    <>
                      <button type="button" onClick={() => { close(); change.reset(); saving.close(); setRenaming(v.key); }}>Rename</button>
                      <button type="button" className="danger-link" onClick={() => { close(); if (window.confirm(`Delete the view "${v.label}"? What it shows stays in HyPlug.`)) remove.mutate(v.key); }}>Delete</button>
                    </>
                  )}
                </Menu>
              )}
              {v === views.chips.at(-1) && add}
            </span>
          ))}
          {!hasOwn && add}
        </nav>
        {tools && <span className="list-tools">{tools}</span>}
      </div>
      {saving.naming && saving.form}
      {named && (
        <Naming key={named.key} usual={named.label} label={`New name of ${named.label}`} does="Rename" busy={change.isPending}
          onName={(name) => { change.mutate({ id: named.key, name }, { onSuccess: () => { setRenaming(null); } }); }} onClose={() => { change.reset(); setRenaming(null); }} />
      )}
      {saving.says}
      <ErrorMessage error={views.error ?? change.error ?? remove.error} fields />
    </div>
  );
}

/** The first two views as chips, the rest in a menu, which says the one that is on. */
export function ViewsBeside({ views }: { views: ListViews }) {
  const saving = useSaving(views);
  const first = views.chips.slice(0, 2), rest = views.chips.slice(2);
  const on = rest.find((v) => v.on);
  return (
    <>
      <nav className="view-strip beside" aria-label="Views">
        {first.map((v) => <Chip key={v.key} view={v} />)}
        <Menu className={`view-chip${on ? " on" : ""}`} label={<><span className="view-name">{on?.label ?? "More views"}</span><Count n={on?.count} /><span className="view-down" aria-hidden="true">▾</span></>}>
          {(close) => (
            <>
              {rest.map((v) => (
                <button key={v.key} type="button" aria-current={v.on ? "true" : undefined} disabled={v.gone !== undefined} title={v.gone} onClick={() => { close(); v.open(); }}>
                  {v.label}<Count n={v.count} />
                </button>
              ))}
              <button type="button" onClick={() => { close(); saving.start(); }}>+ Save a view</button>
            </>
          )}
        </Menu>
      </nav>
      {saving.naming && saving.form}
      {saving.says}
      <ErrorMessage error={views.error} />
    </>
  );
}
