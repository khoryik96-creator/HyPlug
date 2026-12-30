// A record of the Waiting list (1.254.0), opened from its row: what the list
// shows, what was changed here, then every field of JobAdder's record in its
// order. Never pay or fees, nor anything about a candidate deleted for good:
// the server leaves them out. Edit changes what Make live writes; Make live
// brings it alone (with what it hangs off); Leave out keeps it in the archive.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { api, unwrap } from "../../api/client";
import { formatDay } from "../../labels";
import { ErrorMessage } from "../ErrorMessage";
import { fileSize } from "../fileKind";
import { QuickAddDialog } from "../QuickAddDialog";
import { CategoryChip, useCategories } from "./companyCategories";
import { archiveDay, fieldPath } from "./jobadder";
import { BucketCell, doneBy, history, type Item, Notes } from "./WaitingBucket";
import { WaitingEdit } from "./WaitingEdit";
import { FIELD_LABEL, type FieldName, inWordsOf, type WaitingRecord } from "./waitingForm";
import { recordKey, RUN_GOING } from "./waitingQuery";
import "./archive.css";

const KIND: Record<Item["entity"], string> = { companies: "Company", contacts: "Contact", jobs: "Job", placements: "Placement" };

export function WaitingDetails({ item, running, busy, error, onClose, onMakeLive, onLeaveOut, onPutBack }: {
  item: Item; running: boolean;
  /** Putting it back: on its way, or why it was refused. */
  busy: boolean; error: unknown;
  onClose: () => void; onMakeLive: (it: Item) => void; onLeaveOut: (it: Item) => void; onPutBack: (it: Item) => void;
}) {
  const client = useQueryClient();
  const detail = useQuery({
    queryKey: recordKey(item.id),
    queryFn: async ({ signal }) => unwrap(await api.GET("/v1/jobadder/transfer/waiting/{recordId}", { signal, params: { path: { recordId: item.id } } })),
  });
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const dirty = useRef(false);
  const onDirty = useCallback((d: boolean) => { dirty.current = d; }, []);
  const shut = useRef<HTMLButtonElement>(null);
  useEffect(() => { shut.current?.focus(); }, []); // not Leave out, the first button while the record is read
  const edit = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => { // back from the form: focus goes back to Edit
    if (wasEditing.current && !editing) edit.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const close = () => { if (!dirty.current || window.confirm("Close without saving what you changed?")) onClose(); };
  const d = detail.data;
  const it = d?.item ?? item;
  return (
    <QuickAddDialog title={`${KIND[it.entity]}: ${it.name}`} onClose={close}>
      <div className="jobadder-waiting-details">
        {it.entity === "contacts" && <p><BucketCell item={it} /></p>}
        {(it.stays ?? it.forgotten) && <p><Notes item={{ ...it, leftOut: null }} /></p>}
        {it.leftOut && <p className="jobadder-waiting-note">{doneBy("Left out", it.leftOut.by, it.leftOut.at)}. Put it back to edit it.</p>}
        {d?.editedAt && d.editable.some((f) => f.changed) && <p className="muted small">{doneBy("Edited", d.editedBy, d.editedAt)}.</p>}
        {d?.inHyplug && <InHyPlug entity={it.entity} match={d.inHyplug} withFiles={d.files.length > 0} />}
        {editing && d ? (
          <WaitingEdit record={d} running={running} onDirty={onDirty} onCancel={() => { setEditing(false); }}
            onReopen={() => { setEditing(false); void detail.refetch(); }}
            onSaved={(now) => { client.setQueryData(recordKey(item.id), now); setSaved(true); setEditing(false); }} />
        ) : (
          <>
            {saved && <p className="jobadder-waiting-said" role="status">Saved.</p>}
            <Facts item={it} />
            {d && <Changed record={d} />}
            {d && d.files.length > 0 && <Files entity={it.entity} files={d.files} />}
            <h4>Every field in JobAdder’s record</h4>
            <p className="muted small">As JobAdder sent it. Pay and fees are never shown here{it.forgotten ? ", nor anything about a candidate deleted for good" : ""}.</p>
            <ErrorMessage error={detail.error} />
            {detail.isPending && <p className="muted">Loading…</p>}
            {d && (
              <dl className="archive-fields">
                {d.fields.map((f, i) => <div key={i} style={{ display: "contents" }}><dt>{fieldPath(f.path) || "(the record)"}</dt><dd>{f.value || "—"}</dd></div>)}
              </dl>
            )}
            <div className="jobadder-waiting-foot">
              <ErrorMessage error={error} />
              {running && <p className="muted small">{RUN_GOING}</p>}
              <div className="row">
                {it.leftOut ? <button type="button" disabled={busy || running} onClick={() => { onPutBack(it); }}>Put back</button> : (
                  <>
                    <button type="button" className="primary" disabled={running || it.stays !== null} onClick={() => { onMakeLive(it); }}>Make live</button>
                    {d && d.editable.length > 0 && <button type="button" ref={edit} disabled={running} onClick={() => { setSaved(false); setEditing(true); }}>Edit</button>}
                    <button type="button" disabled={running} onClick={() => { onLeaveOut(it); }}>Leave out</button>
                  </>
                )}
                <button type="button" ref={shut} onClick={close}>Close</button>
              </div>
            </div>
          </>
        )}
      </div>
    </QuickAddDialog>
  );
}

/** What the list shows of it, as a sheet. */
function Facts({ item: it }: { item: Item }) {
  const facts: [string, ReactNode][] = [
    ...(it.entity === "companies" ? companyFacts(it) : []),
    ["Company", it.company], ["Position", it.position], ["Job", it.job], ["Email", it.email], ["Phone", it.phone],
    ["Website", it.website], ["Industry", it.industry], ["Location", it.location], ["Status", it.status],
    [it.entity === "placements" ? "Starts" : "Made", it.date ? archiveDay(it.date) : null],
    ["Last active", it.lastActive ? formatDay(it.lastActive) : null], ["Jobs", history(it) || null],
    ["JobAdder id", it.jobadderId],
  ];
  return (
    <dl className="jobadder-import-facts">
      {facts.filter(([, v]) => v !== null && v !== "").map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

/** What a company goes into HyPlug with: said even when there is none. */
const companyFacts = (it: Item): [string, ReactNode][] => [
  ["Category", it.category ? <CategoryChip category={it.category} /> : <span className="muted">None: press Edit to choose one</span>],
  ["LinkedIn page", it.linkedinUrl ? <a href={it.linkedinUrl} target="_blank" rel="noreferrer">{it.linkedinUrl.replace(/^https?:\/\/(www\.)?/, "")}</a>
    : <span className="muted">None: press Edit to find it on LinkedIn</span>],
];

type Goes = WaitingRecord["files"][number]["section"];
const GOES_TO: Record<Exclude<Goes, "files">, string> = { terms: "Terms of business", benefits: "Benefits", other: "Other files" };
/** Where the files of a contact, a job or a placement go (1.303.0). */
const FILES_OF: Record<Item["entity"], string> = { companies: "Other files", contacts: "Files", jobs: "Job details, Other files", placements: "the placement’s Files" };
const goesTo = (entity: Item["entity"], section: Goes) => (section === "files" ? FILES_OF[entity] : GOES_TO[section]);

/** The record's files in JobAdder, and where on its page in HyPlug each goes. */
function Files({ entity, files }: { entity: Item["entity"]; files: WaitingRecord["files"] }) {
  return (
    <>
      <h4>Files that come with it</h4>
      <ul className="jobadder-waiting-files" aria-label="Files that come with it">
        {files.map((f, i) => <li key={i}>{f.name} <span className="muted small">{fileSize(f.sizeBytes)} · goes under {goesTo(entity, f.section)}</span></li>)}
      </ul>
    </>
  );
}

/** What was changed here, each beside what JobAdder sent. */
function Changed({ record }: { record: WaitingRecord }) {
  const { entity } = record.item;
  const categories = useCategories(record.item.category);
  const changed = record.editable.filter((f) => f.changed);
  if (changed.length === 0) return null;
  const long = (field: FieldName) => field === "description" || field === "about";
  return (
    <>
      <h4>Changed here</h4>
      <dl className="jobadder-import-facts" aria-label="Changed here">
        {changed.map((f) => {
          const sent = inWordsOf(entity, f.field, f.sent, f.sentShown, categories);
          return (
            <div key={f.field} style={{ display: "contents" }}>
              <dt>{FIELD_LABEL[f.field]}</dt>
              <dd>{long(f.field) && f.value ? "Another text" : inWordsOf(entity, f.field, f.value, f.shown, categories) || "Emptied"}
                {!long(f.field) && <span className="muted small"> · {sent ? `JobAdder sent: ${sent}` : "JobAdder sent nothing"}</span>}</dd>
            </div>
          );
        })}
      </dl>
    </>
  );
}

const SAME: Record<NonNullable<WaitingRecord["inHyplug"]>["by"], string> = { website: "website", linkedin: "LinkedIn page", name: "name", email: "email" };

/** Make live uses the company or contact HyPlug has already: a contact as it is (JobAdder’s files added), a company with its empty fields filled in and the files added. */
function InHyPlug({ entity, match, withFiles }: { entity: Item["entity"]; match: NonNullable<WaitingRecord["inHyplug"]>; withFiles: boolean }) {
  return (
    <p className="small">
      <a href={`#/${entity}/${match.id}`} target="_blank" rel="noreferrer">Already in HyPlug</a> (same {SAME[match.by]}). {entity === "companies"
        ? "Make live uses the one in HyPlug: only its empty fields are filled in, and JobAdder’s files are added."
        : `Make live uses the one in HyPlug and changes nothing in it${withFiles ? ", but adds JobAdder’s files" : ""}.`}
    </p>
  );
}
