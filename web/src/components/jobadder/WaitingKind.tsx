// One kind of the Waiting list (1.254.0): what waits and what was left out,
// its search (name or email), contacts by bucket with why each is there,
// which would stay in the archive, 50 a page, a record's details on a click,
// and making live, leaving out or putting back one, those ticked or all that match.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type CSSProperties, type SyntheticEvent, useEffect, useRef, useState } from "react";

import { ApiError, type Schemas } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { useTabHidden } from "../tabHidden";
import { useUnderBars } from "../useUnderBars";
import { BUCKET, BUCKETS } from "./buckets";
import { LeaveOutDialog } from "./LeaveOutDialog";
import { MakeLiveDialog } from "./MakeLiveDialog";
import type { Item } from "./WaitingBucket";
import {
  type Chosen, countOf, type Entity, ENTITY_LABEL, ofView, usePutBack, type View, type WaitingFilter, waitingKey, waitingQuery,
} from "./waitingQuery";
import { WaitingDetails } from "./WaitingDetails";
import { SelectionBar, useTicks } from "./WaitingSelection";
import { WaitingTable } from "./WaitingTable";

const PAGE = 50;

const SEARCH_HINT: Record<Entity, string> = {
  companies: "Search companies by name", contacts: "Search contacts by name or email",
  jobs: "Search jobs by title or company", placements: "Search placements by candidate, job or company",
};

/** What is asked to be made live or left out, before it is. name: the one record pressed. */
interface Asked { chosen: Chosen; count: number; name?: string }
/** What the last change did, with its Undo (a leave-out's own id). */
interface Said { text: string; undo: string | null }

/** `waiting` and `leftOut`: how many of the kind there are of each. `saidAbove`: an error the list shows above its tabs, not said again here (the contacts' first page is the counts' own reading). */
export function WaitingKind({ entity, waiting, leftOut, running, saidAbove }: { entity: Entity; waiting: number; leftOut: number; running: boolean; saidAbove: Error | null }) {
  const client = useQueryClient();
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [bucket, setBucket] = useState<WaitingFilter>("");
  const [view, setView] = useState<View>("waiting");
  const [after, setAfter] = useState(0);
  const [open, setOpen] = useState<Item | null>(null);
  const [leaving, setLeaving] = useState<Asked | null>(null);
  const [making, setMaking] = useState<Asked | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const list = useQuery({ ...waitingQuery(entity, view, bucket, q, after), placeholderData: (before, of) => (ofView(of?.queryKey, view) ? before : undefined) });
  const l = list.data;
  const loading = list.isPlaceholderData; // the rows shown are still those asked for before
  const ticks = useTicks(l?.items.map((it) => it.id) ?? []);
  const hidden = useTabHidden();
  if (hidden && ticks.any) ticks.clear(); // another tab was opened: ticks nobody sees are not kept
  const put = usePutBack();
  const top = useUnderBars(); // the bar of what is ticked, and what was just done, stay in sight under the page's own bars

  /** Another search, bucket or view: its first page, nothing ticked. */
  const show = (set: () => void) => { set(); setAfter(0); ticks.clear(); };
  const search = (e: SyntheticEvent) => { e.preventDefault(); show(() => { setQ(typed.trim()); }); };

  const chosen = (): Chosen => (ticks.all
    ? { match: { ...(bucket ? { bucket } : {}), ...(q ? { q } : {}), matched: l?.matched ?? 0 } }
    : { ids: [...ticks.ids] });
  /** After a change: nothing ticked, no record open, and never past the last page. */
  const done = (now: Said, of: Chosen) => {
    setSaid(now);
    setOpen(null);
    setLeaving(null);
    setMaking(null);
    ticks.clear();
    const gone = new Set(of.ids);
    if (of.match) setAfter(0);
    else if (l?.next === null && l.items.every((it) => gone.has(it.id))) setAfter(Math.max(0, after - PAGE));
  };
  const putBack = (body: Schemas["JobadderPutBack"]) => {
    put.mutate(body, {
      onSuccess: ({ count }) => {
        done({ text: body.change ? `Put back: ${countOf(count, entity)}.` : `${countOf(count, entity)} put back on the waiting list.`, undo: null }, body);
      },
      onError: (e) => { // one of them is put back already: look again, then tick again
        if (!(e instanceof ApiError) || e.code !== "JOBADDER_NOT_WAITING") return;
        ticks.clear();
        if (body.change) setSaid(null); // nothing left to undo
      },
    });
  };
  const leaveOut = (of: Chosen, count: number, name?: string) => { put.reset(); setLeaving({ chosen: of, count, ...(name ? { name } : {}) }); };
  const makeLive = (it: Item) => { setMaking({ chosen: { ids: [it.id] }, count: 1, name: it.name }); };
  const act = (it: Item) => { if (it.leftOut) putBack({ entity, ids: [it.id] }); else leaveOut({ ids: [it.id] }, 1, it.name); };

  const plural = ENTITY_LABEL[entity].toLowerCase();
  const views: { id: View; label: string; count: number }[] = [{ id: "waiting", label: "Waiting", count: waiting }, { id: "left_out", label: "Left out", count: leftOut }];
  const filters: { id: WaitingFilter; label: string; count: number | undefined }[] = [
    { id: "", label: "All", count: view === "waiting" ? waiting : leftOut },
    ...BUCKETS.map((b) => ({ id: b, label: BUCKET[b].label, count: l?.buckets[b] })),
    { id: "unsorted", label: "Not sorted yet", count: l?.buckets.unsorted },
  ];
  const none = view === "left_out"
    ? q ? `No left out ${plural} match “${q}”.` : "Nothing left out here."
    : q ? `No ${plural} waiting match “${q}”.` : `No ${plural} waiting here.`;
  return (
    <div className="jobadder-waiting-kind" style={top === null ? undefined : { "--waiting-top": `${top + 4}px` } as CSSProperties}>
      <div className="segmented jobadder-waiting-view" role="group" aria-label={`${ENTITY_LABEL[entity]} waiting or left out`}>
        {views.map((v) => (
          <button key={v.id} type="button" className={view === v.id ? "on" : undefined} aria-pressed={view === v.id}
            onClick={() => { if (view !== v.id) show(() => { setView(v.id); }); }}>
            {v.label} <span className="count-chip">{v.count}</span>
          </button>
        ))}
      </div>
      {entity === "contacts" && (
        <div className="jobadder-waiting-buckets" role="group" aria-label="Contacts by bucket">
          {filters.map((f) => (
            <button key={f.id || "all"} type="button" aria-pressed={bucket === f.id} title={f.id && f.id !== "unsorted" ? BUCKET[f.id].hint : undefined}
              onClick={() => { show(() => { setBucket(f.id); }); }}>
              {f.label} <span className="count-chip">{f.count ?? "…"}</span>
            </button>
          ))}
        </div>
      )}
      <form className="jobadder-waiting-search" role="search" onSubmit={search}>
        <input type="search" aria-label={SEARCH_HINT[entity]} placeholder={SEARCH_HINT[entity]} value={typed} maxLength={200}
          onChange={(e) => { setTyped(e.target.value); if (!e.target.value) show(() => { setQ(""); }); }} />
        <button type="submit">Search</button>
      </form>
      {said && <DoneLine said={said} busy={put.isPending || running} onUndo={(change) => { putBack({ change }); }} />}
      <ErrorMessage error={(list.error === saidAbove ? null : list.error) ?? (open ? null : put.error)} />
      <SelectionBar selection={ticks} matched={l?.matched ?? 0} view={view} busy={put.isPending || running || loading}
        onMakeLive={() => { setMaking({ chosen: chosen(), count: ticks.all ? l?.matched ?? 0 : ticks.ids.size }); }}
        onAct={() => {
          if (view === "left_out") putBack({ entity, ...chosen() });
          else leaveOut(chosen(), ticks.all ? l?.matched ?? 0 : ticks.ids.size);
        }} />
      {list.isPending && <p className="muted">Loading…</p>}
      {l && (l.items.length === 0 ? loading ? <p className="muted">Loading…</p> : (
        after > 0 ? ( // fewer wait now than when this page was asked for (a Make live ran)
          <p className="muted">Nothing more here. <button type="button" className="link"
            onClick={() => { setAfter(0); void client.invalidateQueries({ queryKey: waitingKey }); }}>Back to the first page</button></p>
        ) : <p className="muted">{none}</p>
      ) : (
        <>
          {/* Another page, bucket or search starts at its first row, not where the last one was scrolled to. */}
          <div key={`${view}|${bucket}|${after}|${q}`} className={loading ? "table-scroll loading" : "table-scroll"} aria-busy={loading}>
            <WaitingTable entity={entity} view={view} items={l.items} selection={ticks} busy={put.isPending} running={running} onOpen={setOpen} onAct={act} onMakeLive={makeLive} />
          </div>
          <div className="jobadder-waiting-pages">
            <span className="muted small" role="status">{loading ? "Loading…" : `${after + 1}–${after + l.items.length} of ${l.matched}`}</span>
            <button type="button" disabled={after === 0} onClick={() => { setAfter(Math.max(0, after - PAGE)); }}>Previous</button>
            <button type="button" disabled={l.next === null} aria-disabled={loading} onClick={() => { if (l.next !== null && !loading) setAfter(l.next); }}>Next</button>
          </div>
        </>
      ))}
      {open && <WaitingDetails item={open} running={running} busy={put.isPending} error={put.error} onClose={() => { put.reset(); setOpen(null); }} onMakeLive={makeLive} onLeaveOut={act} onPutBack={act} />}
      {making && (
        <MakeLiveDialog entity={entity} {...making} running={running}
          onClose={(refused) => { setMaking(null); if (refused) { ticks.clear(); setOpen(null); } }}
          onStarted={(what) => { done({ text: `Going live: ${what}. Its progress shows under Runs, below.`, undo: null }, { ids: [] }); }} />
      )}
      {leaving && (
        <LeaveOutDialog entity={entity} {...leaving} running={running}
          onClose={(refused) => { setLeaving(null); if (refused) { ticks.clear(); setOpen(null); } }}
          onDone={({ count, change }) => { done({ text: `${countOf(count, entity)} left out.`, undo: change }, leaving.chosen); }} />
      )}
    </div>
  );
}

/** What was just done, and its Undo. The row pressed is gone, so focus comes here. */
function DoneLine({ said, busy, onUndo }: { said: Said; busy: boolean; onUndo: (change: string) => void }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => { line.current?.focus(); }, [said]);
  return (
    <p ref={line} className="jobadder-waiting-said" role="status" tabIndex={-1}>
      {said.text}{said.undo && <> <button type="button" className="link" disabled={busy} onClick={() => { if (said.undo) onUndo(said.undo); }}>Undo</button></>}
    </p>
  );
}
