// WhatsApp: a message to a candidate or a contact, from a template or blank,
// opened in the recruiter's own WhatsApp (a wa.me chat link) and kept as a
// WhatsApp note on their timeline. Their details can be put in at the cursor,
// a private link to a job's original JD or blind JD (WhatsApp carries no
// files), the message saved as a template, and templates changed from the
// window. The templates are the recruiter's own: nobody else sees them.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { loadApplications } from "../api/applications";
import { api, unwrap } from "../api/client";
import { candidateApplicationsKey, lastContactsKey, notesKey, whatsAppDraftsKey } from "../api/keys";
import { CloseIcon, IconButton, LinkIcon, PlusIcon, TextIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";
import { jobFileLink, JobFilePicker } from "./JobFilePicker";
import { useCan } from "./useCan";
import { useWhatsAppTemplates } from "./useWhatsAppTemplates";
import { WhatsAppInsertField } from "./WhatsAppInsertField";
import { WhatsAppSaveTemplate } from "./WhatsAppSaveTemplate";
import { WhatsAppTemplateManager } from "./WhatsAppTemplateManager";
import { templateKeys, unfilledKeys, useInsertAtCursor } from "./whatsAppText";

type Subject = { kind: "candidate" | "contact"; id: string; name: string };

/** The chat link that opens WhatsApp (app or web) with the message typed in. */
export const chatLink = (chatNumber: string, text: string) =>
  `https://wa.me/${chatNumber}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

export function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 19.5l1.1-3.6A8 8 0 1 1 8.3 18.6z" />
      <path d="M9 9.2c0 2.6 2.2 5 4.9 5.6l1.2-1.2-1.7-.8-.7.7c-.9-.4-1.7-1.2-2.1-2.1l.7-.7-.8-1.7-1.2 1.2z" fill="currentColor" strokeWidth="0.6" />
    </svg>
  );
}

/** What a WhatsApp button needs when there is no number: it is shown all the same, so it can be found. */
export const NO_NUMBER_TIP = "Add their phone number, with the country code (+60...), to WhatsApp them";

/** A WhatsApp button for a candidate or contact: opens the message dialog. */
export function WhatsAppButton({ subject, hasNumber, className }: { subject: Subject; hasNumber: boolean;
  /** Its word beside its icon, in this look (over a CV); else the icon alone. */
  className?: string;
}) {
  const canSend = useCan("emails:send");
  const canNote = useCan("notes:create");
  const [open, setOpen] = useState(false);
  if (!canSend || !canNote) return null;
  const tip = hasNumber ? `WhatsApp ${subject.name}` : NO_NUMBER_TIP;
  return (
    <>
      {className
        ? <button type="button" className={className} title={tip} disabled={!hasNumber} onClick={() => { setOpen(true); }}><WhatsAppIcon />WhatsApp</button>
        : <IconButton label="WhatsApp" tip={tip} icon={<WhatsAppIcon />} className="whatsapp-button" disabled={!hasNumber} onClick={() => { setOpen(true); }} />}
      {open && <WhatsAppDialog subject={subject} onClose={() => { setOpen(false); }} />}
    </>
  );
}

/** The window; Escape calls onEscape (by default, closing it). */
function Dialog({ title, onClose, onEscape = onClose, children }: { title: string; onClose: () => void; onEscape?: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    const previous = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return (
    <dialog ref={dialog} className="panel whatsapp-dialog" aria-labelledby="whatsapp-title" onCancel={(e) => { e.preventDefault(); onEscape(); }}>
      <div className="row spread"><h3 id="whatsapp-title">{title}</h3><IconButton label="Close" icon={<CloseIcon />} onClick={onClose} /></div>
      {children}
    </dialog>
  );
}

/**
 * start: a message to begin with instead of a blank one (the bell's Tell, 1.184.0), for the job of applicationId.
 * reachOut: a first message to a candidate about that job. Nothing HyPlug puts in it says whose job it is (1.306.0).
 */
export function WhatsAppDialog({ subject, start, applicationId: forApplication, reachOut = false, onClose }: {
  subject: Subject; start?: string; applicationId?: string; reachOut?: boolean; onClose: () => void;
}) {
  const cache = useQueryClient();
  const canPipeline = useCan("pipeline:read");
  const canEditTemplates = useCan("emails.templates:create"); // their own: without it they use their starters
  const [view, setView] = useState<"message" | "save" | "templates">("message");
  const [saved, setSaved] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const templatesButton = useRef<HTMLButtonElement>(null);
  const openedFrom = useRef<"save" | "templates" | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [applicationId, setApplicationId] = useState(forApplication ?? "");
  const [edited, setEdited] = useState<string | null>(start ?? null);
  const [numberIndex, setNumberIndex] = useState(0);
  const templates = useWhatsAppTemplates();
  const jobs = useQuery({
    queryKey: candidateApplicationsKey(subject.id), enabled: subject.kind === "candidate" && canPipeline,
    queryFn: ({ signal }) => loadApplications("candidate", subject.id, signal),
  });
  const draft = useQuery({
    queryKey: [...whatsAppDraftsKey, subject.kind, subject.id, templateId, applicationId, reachOut],
    staleTime: Infinity, gcTime: 0,
    queryFn: async () => unwrap(await api.POST("/v1/whatsapp-drafts", { body: {
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kuala_Lumpur",
      ...(subject.kind === "candidate" ? { candidateId: subject.id } : { contactId: subject.id }),
      ...(templateId && { templateId }), ...(applicationId && { applicationId }), ...(reachOut && { reachOut }),
    } })),
  });
  const text = edited ?? draft.data?.text ?? "";
  const source = templates.data?.items.find((t) => t.id === templateId);
  // A template deleted (here or in another tab) sets the dropdown back to
  // Blank message once the list loads without it; the message stays as it is.
  if (templateId && templates.data && !source) {
    setTemplateId("");
    setEdited(edited ?? draft.data?.text ?? null);
  }
  const fields = draft.data?.fields ?? [];
  // What the message itself still has unfilled ("[job.title]"), however it came to be.
  const missing = unfilledKeys(text, [...fields.map((f) => f.key), ...(draft.data?.missing ?? [])]);
  // A field's value goes in where the cursor is; the message then counts as typed.
  const insert = useInsertAtCursor(box, text, setEdited);
  // A private link to the job's JD, put in at the cursor: it opens for at least
  // 90 days, longer while it is used (a message saved as a template keeps it).
  const [pickingJd, setPickingJd] = useState(false);
  const jdLink = useMutation({
    mutationFn: jobFileLink,
    onSuccess: (link) => { setPickingJd(false); insert(`Job description: ${link.url}`, true); },
  });
  const appJob = jobs.data?.items.find((a) => a.id === applicationId)?.jobId;
  const numbers = draft.data?.numbers ?? [];
  const chosen = numbers.length > 0 ? numbers[Math.min(numberIndex, numbers.length - 1)] : undefined;
  const log = useMutation({
    mutationFn: async (body: string) => unwrap(await api.POST("/v1/notes", { body: { subjectType: subject.kind, subjectId: subject.id, kind: "whatsapp", body } })),
    onSuccess: async () => {
      void cache.invalidateQueries({ queryKey: lastContactsKey(subject.kind) }); // beside them in a list
      await cache.invalidateQueries({ queryKey: notesKey(subject.kind, subject.id) });
      onClose();
    },
  });
  // A new template or job fills the message again.
  const choose = (apply: () => void) => { apply(); setEdited(null); };

  const send = () => {
    if (!chosen?.chatNumber) return;
    // A blank message (spaces only too) opens the chat to type in WhatsApp itself.
    window.open(chatLink(chosen.chatNumber, text.trim() ? text : ""), "_blank", "noopener,noreferrer"); // before anything async: not a blocked pop-up
    log.mutate(text.trim() ? `WhatsApp to ${chosen.number}:\n${text}` : `WhatsApp chat opened with ${chosen.number} (no message typed).`);
  };

  // Focus follows the pane shown: its name box or heading, and back at the
  // message, the button that opened it (or the message itself).
  useLayoutEffect(() => {
    if (view !== "message") {
      pane.current?.querySelector<HTMLElement>(view === "save" ? "input" : "h4")?.focus();
      return;
    }
    const from = openedFrom.current;
    openedFrom.current = null;
    if (!from) return;
    const opener = (from === "save" ? saveButton : templatesButton).current;
    (opener && !opener.disabled ? opener : box.current)?.focus();
  }, [view]);
  const open = (next: "save" | "templates") => { setSaved(""); openedFrom.current = next; setView(next); };
  const back = () => { setView("message"); };
  if (view !== "message") {
    // Escape here goes back to the message rather than losing it.
    return (
      <Dialog title={`WhatsApp ${subject.name}`} onClose={onClose} onEscape={back}>
        <div ref={pane}>
          {view === "save" ? (
            <WhatsAppSaveTemplate text={text} fields={fields} sourceKeys={source ? templateKeys(source.body) : []} onCancel={back}
              // Saved after the pane was left: the confirmation still shows, without changing the pane.
              onSaved={(name) => { setSaved(name); setView((v) => (v === "save" ? "message" : v)); }} />
          ) : (
            <WhatsAppTemplateManager onBack={back} />
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={`WhatsApp ${subject.name}`} onClose={onClose}>
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <label className="field">Template
          <select value={templateId} onChange={(e) => { choose(() => { setTemplateId(e.target.value); }); }}>
            <option value="">{reachOut ? "First message about the job" : "Blank message"}</option>
            {templates.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        {subject.kind === "candidate" && (jobs.data?.items.length ?? 0) > 0 && (
          <label className="field">Job
            <select value={applicationId} onChange={(e) => { choose(() => { setApplicationId(e.target.value); }); }}>
              {!reachOut && <option value="">No job</option>}
              {jobs.data?.items.map((a) => <option key={a.id} value={a.id}>{a.jobTitle} · {a.companyName}</option>)}
            </select>
          </label>
        )}
        {numbers.length > 1 && (
          <label className="field">Number
            <select value={numberIndex} onChange={(e) => { setNumberIndex(Number(e.target.value)); }}>
              {numbers.map((n, i) => <option key={`${n.label}-${n.number}`} value={i} disabled={!n.chatNumber}>{n.label}: {n.number}{n.chatNumber ? "" : " (not a valid number)"}</option>)}
            </select>
          </label>
        )}
        {numbers.length === 1 && chosen && <p className="field muted small">To {chosen.label.toLowerCase()} {chosen.number}</p>}
        <label className="field full">Message
          <textarea ref={box} className="whatsapp-text" rows={7} value={text} disabled={draft.isPending} onChange={(e) => { setEdited(e.target.value); }} />
        </label>
        <div className="row full whatsapp-tools">
          <WhatsAppInsertField fields={fields} disabled={draft.isPending} onInsert={insert} />
          {canEditTemplates && <button ref={saveButton} type="button" className="doc-btn" disabled={!text.trim()} onClick={() => { open("save"); }}><PlusIcon /> Save as template</button>}
          {canEditTemplates && <button ref={templatesButton} type="button" className="doc-btn" onClick={() => { open("templates"); }}><TextIcon /> Templates</button>}
          <button type="button" className="doc-btn" aria-expanded={pickingJd} disabled={draft.isPending} onClick={() => { setPickingJd(!pickingJd); }}><LinkIcon /> JD link</button>
        </div>
        {pickingJd && <div className="full"><JobFilePicker jobId={appJob} action="Link to" blind={reachOut} busy={jdLink.isPending} error={jdLink.error}
          onPick={(choice) => {
            if (choice.kind === "original") { jdLink.mutate(choice); return; }
            setPickingJd(false);
            jdLink.reset(); // no longer about an earlier private link
            insert(`${choice.title}: ${choice.url}`, true); // the ad on the careers page: a lasting link
          }} onClose={() => { setPickingJd(false); }} /></div>}
        {jdLink.data && <p className="full muted small" role="status">
          Link to {jdLink.data.fileName} put in: it opens until {new Date(jdLink.data.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, and longer while people keep opening it.
        </p>}
        {saved && <p className="full muted small" role="status">Saved as the &ldquo;{saved}&rdquo; template.</p>}
        {missing.length > 0 && (
          <p className="full warning small" role="status">Not filled in: {missing.map((m) => `[${m}]`).join(", ")}. Change them before sending.</p>
        )}
        {draft.data && !chosen?.chatNumber && <p className="full warning small" role="status">No valid phone number: save it with its country code (e.g. +60 12 345 6789).</p>}
        <ErrorMessage error={templates.error ?? draft.error ?? log.error} />
        <div className="row full">
          <button type="submit" className="whatsapp-send" disabled={!chosen?.chatNumber || draft.isPending || log.isPending}>Open in WhatsApp</button>
          <span className="muted small">Kept as a WhatsApp note.</span>
        </div>
      </form>
    </Dialog>
  );
}
