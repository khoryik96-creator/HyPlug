import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { uploadOutlookDraftFile } from "../../api/files";
import { formatWhen } from "../../labels";
import { unsigned } from "../clientEmail/useStartSigned";
import { CloseIcon, IconButton, RefreshIcon, TrashIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { Field } from "../Field";
import { fieldErrors } from "../forms";
import { forgetEmail, keptEmail, useKeptKey } from "../keepOnClose";
import { KeptEmailNotice } from "../KeptEmailNotice";
import { zonedInput } from "../calendar/dates";
import { RichEditor } from "../clientEmail/RichEditor";
import { editorText, fillTokens } from "../clientEmail/richText";
import { mentionsField } from "../clientEmail/useFieldValues";
import { useCandidatePackages } from "../clientEmail/useCandidatePackages";
import { useSpokenEmail } from "../dictation/useSpokenEmail";
import { AddressInput } from "../AddressInput";
import { AiEmailHelp } from "../aiEmail/AiEmailHelp";
import { OutlookCandidateDetails } from "./OutlookCandidateDetails";
import { type ComposeContext, OutlookComposeTools, useComposeData } from "./OutlookComposeTools";
import { OutlookDialog, useOutlookDock, useWhenGone } from "./OutlookDialog";
import { maxDraftFileSize, OutlookDraftFiles, useCvViews, useDraftAttach } from "./OutlookDraftFiles";
import { hasSignature, ownPart, withOwnPart, withSignature } from "./outlookSignature";
import { useFileDrop } from "./useFileDrop";
import { emptyDraft, formOf, inputOf, keepInDrafts, keptFirst, sendTime, whileKept } from "./outlookDraftForm";

type Draft = Schemas["OutlookDraft"];

export const outlookScheduledKey = ["outlook", "scheduled"];
/** How the draft window closed; a send or a schedule names the send queued (its id, under Scheduled). */
export type DraftClose = (operation?: "send" | "schedule" | "discard", sendId?: string) => void;
const draftKey = (id: string | null) => ["outlook", "draft", id];

export function OutlookDraftEditor({ id, onClose, focusMessage = false, fresh = id === null, permissions = [], about = {}, inDock = false }: {
  id: string | null; onClose: DraftClose; focusMessage?: boolean;
  /** Just created (a new message, reply or forward): the signature goes in. */
  fresh?: boolean;
  permissions?: Permission[];
  /** The candidate (or contact) whose details fill fields, from the page it was opened on. */
  about?: ComposeContext;
  /** Opened from the docked mail: docked too, in its place (1.302.0). */
  inDock?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const close = useRef<(() => void) | null>(null); // the message's own: kept in Drafts first (1.174.0)
  const query = useQuery({
    queryKey: draftKey(id),
    queryFn: async () => { await keptFirst(id ?? ""); return unwrap(await api.GET("/v1/outlook/drafts/{messageId}", { params: { path: { messageId: id ?? "" } } })); },
    enabled: id !== null,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: "static", // nor when all mail is refreshed beside it: read again, it would replace what is being written
    gcTime: 0,
  });
  const { docked, button: dock } = useOutlookDock(inDock);
  return <OutlookDialog className="outlook-draft-dialog" dialogRef={dialog} labelledBy="outlook-draft-heading" docked={docked} inDock={inDock}
    onCancel={() => { if (!busy.current) (close.current ?? onClose)(); }}>
    {id && !query.data ? <>
      <div className="row spread outlook-draft-head">
        <h3 id="outlook-draft-heading">Outlook draft</h3>
        <span className="row">{dock}<IconButton label="Close" icon={<CloseIcon />} onClick={() => { onClose(); }} /></span>
      </div>
      <ErrorMessage error={query.error}/>
      {query.isPending && <p className="muted">Opening draft…</p>}
    </> : <DraftFields key={query.dataUpdatedAt} opened={query.data} focusMessage={focusMessage} setBusy={(pending) => { busy.current = pending; }}
      onClose={onClose} closeRef={close} fresh={fresh} permissions={permissions} about={about} dock={dock} inDock={inDock}/>}
  </OutlookDialog>;
}

type Operation = "save" | "keep" | "send" | "schedule" | "discard" | "leave"; // keep: saved in Drafts, then closed; leave: gone with the dock
type DraftAction = Operation | "reload" | { file: File | (() => Promise<File>); onAttached?: (name: string) => void } | { remove: string };

function DraftFields({ opened, onClose: closed, closeRef, setBusy, focusMessage, fresh, permissions, about, dock, inDock }: {
  /** The button that docks the window on the right. */
  dock?: ReactNode; inDock: boolean;
  /** Set to what closing does: what was written is saved in Drafts first (1.174.0). */
  closeRef: { current: (() => void) | null };
  opened?: Draft; onClose: DraftClose; setBusy: (pending: boolean) => void;
  focusMessage: boolean; fresh: boolean; permissions: Permission[]; about: ComposeContext;
}) {
  const client = useQueryClient();
  // What left with the dock when HyPlug or Outlook could not be reached is kept here (keepInDrafts): the next new message is it.
  const keptKey = useKeptKey(`outlook:${about.candidateId ?? about.contactId ?? ""}`);
  const [kept, setKept] = useState(() => (opened ? null : keptEmail(keptKey)));
  const [draft, setDraftState] = useState(opened);
  // The draft as last saved, read by files attached one after another (a drop
  // of several): each upload needs the version the one before it left.
  const latest = useRef(opened);
  const setDraft = (next: Schemas["OutlookDraft"] | undefined) => { latest.current = next; setDraftState(next); if (kept && next) forgetEmail(keptKey); }; // in Drafts now
  const over = useRef(false); // closed here (sent, kept, thrown away): nothing left to keep
  const onClose: DraftClose = (...how) => { over.current = true; closed(...how); };
  const [form, setForm] = useState(() => kept ?? formOf(opened));
  const [toFirst] = useState(() => fresh && !focusMessage && !!opened && opened.to.length === 0); // a forward just made: who it goes to first, as Outlook
  const [originalReplyText, setOriginalReplyText] = useState(() => focusMessage ? editorText(form.html).replace(/\s+/g, " ") : undefined);
  const [editorReset, setEditorReset] = useState(0);
  const [aiPanel, setAiPanel] = useState<HTMLDivElement | null>(null); // where ✦ AI opens: under the toolbar
  const [cvViews, viewOf] = useCvViews(); // CVs attached from HyPlug: their PDF, by name
  // The page's candidate is ready to have their details put in (their name shows once read).
  const packages = useCandidatePackages(about.candidateId ? [{ candidateId: about.candidateId, name: "This candidate" }] : []);
  // The first candidate under Candidate details & CVs fills the fields ([Expected salary]); none: the page's contact, if any (1.133.0).
  const tools = useComposeData(about, form, packages.people[0]?.candidateId);
  // Still to the page's candidate or contact (a client's email with candidates added stays the client's): whom the AI writes to.
  const toWhom = about.candidateId ? "candidate" : "client";
  const names = { them: tools.recipientName, others: packages.people.filter((p) => p.candidateId !== about.candidateId).map((p) => p.name) };
  // Fields in the subject show the candidate's values, as in the message (the editor fills those).
  const subject = tools.values ? fillTokens(form.subject, tools.fields, tools.values) : form.subject;
  const filled = { ...form, subject };
  /** Puts new content in the message (a template, the signature), and shows it. */
  const replaceMessage = (html: string) => { setForm((f) => ({ ...f, html })); setEditorReset((n) => n + 1); };
  const spoken = useSpokenEmail({ recipient: toWhom, names, html: form.html, // said aloud, then tidied
    subject: form.subject, insert: packages.insertLoose, replace: replaceMessage, setSubject: (s) => { setForm((f) => ({ ...f, subject: s })); }, canSpeak: permissions.includes("dictations:create") });
  // A message just started gets the signature, once (when it has loaded), as Outlook adds it.
  const [signed, setSigned] = useState(!fresh);
  if (!signed && tools.signatureLoaded) {
    setSigned(true);
    if (tools.signature && !hasSignature(form.html)) {
      const html = withSignature(form.html, tools.signature);
      if (focusMessage) setOriginalReplyText(editorText(html).replace(/\s+/g, " "));
      replaceMessage(html);
    }
  }
  const [copies, setCopies] = useState(!!(form.cc || form.bcc));
  const [later, setLater] = useState(false), [notice, setNotice] = useState("");
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [at, setAt] = useState(() => opened?.schedule ? zonedInput(new Date(opened.schedule.sendAt), zone) : "");
  const plan = draft?.schedule;
  const locked = plan?.status === "confirming" || plan?.status === "uncertain";
  const operationInFlight = useRef(false);
  const queued = useRef<string | undefined>(undefined); // the send just queued
  const action = useMutation({
    scope: { id: useId() }, // one after another: what leaves with the dock is kept once a file still going up is there
    onSettled: () => { operationInFlight.current = false; setBusy(false); },
    mutationFn: async (operation: DraftAction) => {
      if (operation === "reload") {
        if (draft) {
          const latest = unwrap(await api.GET("/v1/outlook/drafts/{messageId}", { params: { path: { messageId: draft.messageId } } }));
          setDraft(latest);
          setForm(formOf(latest));
          setEditorReset((value) => value + 1);
          setCopies(Boolean(latest.cc.length || latest.bcc.length));
          setAt(latest.schedule ? zonedInput(new Date(latest.schedule.sendAt), zone) : "");
          setLater(false);
        }
        return "files";
      }
      if (typeof operation !== "string") {
        let opened = latest.current ?? draft;
        if ("file" in operation) {
          const file = typeof operation.file === "function" ? await operation.file() : operation.file;
          if (file.size === 0 || file.size > maxDraftFileSize) {
            throw new Error("Choose a non-empty file up to 10 MB.");
          }
          if (!opened) {
            opened = unwrap(await api.POST("/v1/outlook/drafts", { body: inputOf(filled) }));
            setDraft(opened);
          }
          setDraft(await uploadOutlookDraftFile(opened.messageId, opened.version, file)); operation.onAttached?.(file.name); // then its preview, or none
          return { attached: file.name };
        } else if (opened) {
          setDraft(unwrap(await api.DELETE("/v1/outlook/drafts/{messageId}/attachments/{attachmentId}", {
            params: { path: { messageId: opened.messageId, attachmentId: operation.remove }, query: { version: opened.version } },
          })));
        }
        return "files";
      }
      if (operation === "leave") {
        if (!over.current && await keepInDrafts(filled, keptKey, latest.current) && kept) forgetEmail(keptKey);
        return "files";
      }
      if (operation === "discard" && draft) {
        unwrap(await api.DELETE("/v1/outlook/drafts/{messageId}", { params: { path: { messageId: draft.messageId }, query: { version: draft.version } } }));
        return operation;
      }
      const sendAt = operation === "schedule" ? sendTime(at, zone) : undefined;
      const changes = inputOf(filled, draft);
      let saved = draft;
      if (!saved) {
        saved = unwrap(await api.POST("/v1/outlook/drafts", { body: changes }));
      } else if ((operation === "save" || operation === "keep") && Object.keys(changes).length) {
        saved = unwrap(await api.PATCH("/v1/outlook/drafts/{messageId}", { params: { path: { messageId: saved.messageId } }, body: { ...changes, version: saved.version } }));
      }
      if (operation === "send" || operation === "schedule") {
        if (!draft) setDraft(saved);
        queued.current = unwrap(await api.PUT("/v1/outlook/drafts/{messageId}/send", {
          params: { path: { messageId: saved.messageId } },
          body: { draftVersion: saved.version, expectedVersion: saved.schedule?.version ?? 0, sendAt,
            changes: draft && Object.keys(changes).length ? changes : undefined },
        })).id;
      } else {
        setDraft(saved);
        setForm(formOf(saved));
        setEditorReset((value) => value + 1);
      }
      return operation;
    },
    onSuccess: (operation) => {
      void client.invalidateQueries({ queryKey: ["outlook", "list"] });
      void client.invalidateQueries({ queryKey: outlookScheduledKey });
      if (operation === "keep") {
        onClose(); // saved in Drafts, as Outlook keeps a message closed unsent
      } else if (operation === "save") {
        setNotice("Saved in Outlook Drafts.");
      } else if (operation === "files" || typeof operation === "object") {
        void client.invalidateQueries({ queryKey: ["outlook", "attachments"] });
        setNotice(typeof operation === "object" ? `Attached ${operation.attached}` : "");
      } else {
        onClose(operation, queued.current);
      }
    },
    onError: (_error, operation) => {
      if (typeof operation !== "string") void client.invalidateQueries({ queryKey: outlookScheduledKey });
    },
  });
  /** Files dropped on the message: attached one after another. */
  async function attachDropped(files: File[]) {
    if (operationInFlight.current || files.length === 0) return;
    for (const file of files) {
      operationInFlight.current = true;
      setBusy(true);
      setNotice("");
      try {
        await action.mutateAsync({ file });
      } catch {
        return; // the error is shown; the rest wait for another drop
      }
    }
  }
  const drop = useFileDrop(!locked, (files) => { void attachDropped(files); });
  const attach = useDraftAttach({ disabled: locked || action.isPending, onAdd: (file) => { run({ file, onAttached: (name) => { viewOf(name); } }); }, onInsert: draft?.bodyTruncated ? undefined : packages.insertLoose }); // in the toolbar
  function run(operation: DraftAction) {
    // Cover the gap before the disabled fieldset is painted, including a slow CV download.
    if (operationInFlight.current) return;
    operationInFlight.current = true;
    setBusy(true);
    setNotice("");
    action.mutate(operation);
  }
  const errors = fieldErrors(action.error);
  const errorFor = (name: string) => errors[name] ?? Object.entries(errors).find(([field]) => field.startsWith(`${name}.`) || field.startsWith(`${name}[`))?.[1];
  const update = (field: keyof typeof form, value: string) => { setForm({ ...form, [field]: value }); setNotice(""); };
  const messageText = editorText(form.html).replace(/\s+/g, " ");
  // Closed unsent: what was written is saved in Outlook's Drafts first, as Outlook does (1.174.0); a
  // message never written in (its signature alone), or a draft not changed, just closes.
  const written = !!form.to.trim() || !!form.subject.trim() || !!editorText(unsigned(form.html)).trim();
  const changed = draft ? Object.keys(inputOf(filled, draft)).length > 0 : written;
  const closeKeeping = () => { if (changed && !locked) run("keep"); else onClose(); };
  useEffect(() => { closeRef.current = closeKeeping; if (kept && !written) forgetEmail(keptKey); }); // emptied by hand: not kept any more
  useWhenGone(() => { if (inDock && !over.current && changed && !locked) whileKept(latest.current?.messageId ?? "", action.mutateAsync("leave")); });
  // A salary field whose value is still to come (asked for once it is in): never sent as [Expected salary].
  const salaryToCome = tools.withheld.filter((t) => mentionsField(`${subject}\n${messageText}`, [t]));
  const readyToSend = !spoken.tidying && !!form.to.trim() && !!subject.trim() && !!messageText && messageText !== originalReplyText && salaryToCome.length === 0;
  return <>
    <div className="row spread outlook-draft-head">
      <h3 id="outlook-draft-heading">{draft ? "Outlook draft" : "New Outlook message"}</h3>
      <span className="row">{dock}<IconButton label="Close" tip={changed ? "Close: kept in Outlook Drafts" : undefined} icon={<CloseIcon />} disabled={action.isPending} onClick={closeKeeping} /></span>
    </div>
    <form className={`form-grid outlook-draft-form${drop.dropping ? " dropping" : ""}`} onSubmit={(event) => { event.preventDefault(); run("save"); }} {...drop.handlers}>
      {kept && !draft && <KeptEmailNotice onDiscard={() => { forgetEmail(keptKey); setKept(null); setSigned(!fresh); setForm(emptyDraft); setEditorReset((n) => n + 1); }} />}
      <fieldset disabled={locked || action.isPending} className="full outlook-draft-fields">
        {!draft?.bodyTruncated && <OutlookComposeTools data={tools} html={form.html} subject={subject} permissions={permissions}
          onInsert={replaceMessage} onSubject={(s) => { update("subject", s); }}
          disabled={locked || action.isPending} />}
        <Field label="To" error={errorFor("to")}><AddressInput autoFocus={toFirst} value={form.to} onChange={(v) => { update("to", v); }}/></Field>
        {!copies && <button type="button" className="link" onClick={() => { setCopies(true); }}>Cc / Bcc</button>}
        {copies && <div className="outlook-copy-fields">
          <Field label="Cc" error={errorFor("cc")}><AddressInput value={form.cc} onChange={(v) => { update("cc", v); }}/></Field>
          <Field label="Bcc" error={errorFor("bcc")}><AddressInput value={form.bcc} onChange={(v) => { update("bcc", v); }}/></Field>
        </div>}
        <Field label="Subject" error={errorFor("subject")}><input maxLength={200} value={subject} onChange={(e) => { update("subject", e.target.value); }}/></Field>
        {!draft?.bodyTruncated && permissions.includes("candidates:read") && <OutlookCandidateDetails packages={packages} permissions={permissions} onAttach={(file, view) => { run({ file, onAttached: (name) => { viewOf(name, view?.path); } }); }} />}
      </fieldset>
      {/* The files above the message, as Outlook shows them: a reply carries the whole thread below it (1.208.4). */}
      <OutlookDraftFiles draft={draft} disabled={locked || action.isPending} views={cvViews} {...(draft?.bodyTruncated ? attach : {})} onRemove={(attachment) => { viewOf(attachment.fileName); run({ remove: attachment.id }); }} />
      <fieldset disabled={locked || action.isPending} className="full outlook-draft-fields">
        {draft?.bodyTruncated ? <Field label="Message"><textarea readOnly rows={9} value={draft.body} /></Field> :
          <div className="field">
            <span className="message-label">Message</span>
            <RichEditor compact iconTools cleanPaste focusAtStart={focusMessage || (fresh && !toFirst)} readOnly={locked || action.isPending || spoken.tidying} html={form.html} resetKey={editorReset}
              invalid={!!(errorFor("bodyHtml") ?? errorFor("body"))} onChange={(html) => { update("html", html); }}
              fields={tools.fields} values={tools.values} withheld={tools.withheld} banners={tools.banners} bannerUrls={tools.bannerUrls} inserting={packages.inserting}
              onUploadBanner={permissions.includes("emails.templates:manage") ? (file) => { tools.uploadBanner.mutate(file); } : undefined} tools={attach.tools}
              toolsPanel={<>{attach.panel}<div ref={setAiPanel} /></>} corner={spoken.mic}
              extraTools={<button type="button" className="tool" disabled={!tools.signature} title={tools.signature ? undefined : "Write your signature in Settings > Your account"}
                onClick={() => { replaceMessage(withSignature(form.html, tools.signature)); }}>Insert signature</button>}
              toolsEnd={<AiEmailHelp recipient={toWhom} subject={subject} html={ownPart(form.html)} signed={hasSignature(form.html)} names={names} panelIn={aiPanel}
                onApply={(s, h) => { if (s) update("subject", s); replaceMessage(withOwnPart(form.html, h)); }} />} />{spoken.bar}
          </div>}
      </fieldset>
      {(draft?.bodyTruncated || draft?.webUrl) && <div className="full row outlook-actions small">
        {draft.bodyTruncated && <span className="muted">Edit the full message in Outlook.</span>}
        {draft.webUrl && <a href={draft.webUrl} target="_blank" rel="noreferrer">Open in Outlook</a>}
      </div>}
      {plan && <p className="full small muted">
        {locked ? "Check the send status in Scheduled."
          : plan.status === "needs_review" ? plan.error || "Review the draft and update the schedule."
            : draft.scheduleNeedsReview ? "Outlook changed this draft. Review it and update the schedule."
            : `Scheduled for ${formatWhen(plan.sendAt)}. Saving keeps this time.`}
      </p>}
      {later && !locked && <div className="full row outlook-actions outlook-schedule-time">
        <Field label={`Send at · ${zone}`} error={errorFor("sendAt")}><input type="datetime-local" value={at} onChange={(e) => { setAt(e.target.value); }}/></Field>
        <button type="button" disabled={!at || !readyToSend || action.isPending} onClick={() => { run("schedule"); }}>{plan ? "Update schedule" : "Schedule email"}</button>
      </div>}
      {salaryToCome.length > 0 && <p className="full small muted" role="status">
        {tools.filling ? `Putting in ${salaryToCome.join(", ")}…` : `${salaryToCome.join(", ")} could not be put in yet: take it out, or try again later.`} Sending waits for it.
      </p>}
      <div className="full"><ErrorMessage error={action.error}/></div>
      {notice && <p className="full" role="status">{notice}</p>}
      {/* Kept in view at the bottom: a long reply is sent without scrolling down to it. */}
      <div className="row full outlook-actions outlook-send-bar">
        <button type="submit" className="primary" disabled={locked || action.isPending || spoken.tidying}>Save draft</button>
        {(!plan || plan.status === "needs_review") && <button type="button" disabled={!readyToSend || action.isPending} onClick={() => { run("send"); }}>Send now</button>}
        <button type="button" disabled={locked || action.isPending} aria-expanded={later} onClick={() => { setLater(!later); }}>
          {draft?.scheduleNeedsReview ? "Review schedule" : plan ? "Change time" : "Send later"}
        </button>
        {draft && <IconButton label="Reload draft" icon={<RefreshIcon />} disabled={action.isPending} onClick={() => { run("reload"); }} />}
        {draft && !plan && <IconButton label="Discard draft" icon={<TrashIcon />} danger disabled={action.isPending} onClick={() => {
          if (window.confirm("Move this draft to Outlook Deleted Items?")) run("discard");
        }} />}
      </div>
    </form>
  </>;
}
