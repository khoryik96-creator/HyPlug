import { MailDeliveryNotice } from "./MailDeliveryNotice";
import { EmailRecipients } from "./EmailRecipients";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { AiEmailHelp } from "./aiEmail/AiEmailHelp";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { candidateEmailsKey, contactEmailsKey, emailTemplatesKey } from "../api/keys";
import { BookingLinkForm } from "./CandidateBookings";
import { LocalLinkWarning } from "./LocalLinkWarning";
import { AttachedFiles, attachmentProblem, useEmailAttach } from "./clientEmail/Attachments";
import { type Shortlisted, ShortlistPanel, useShortlist } from "./clientEmail/Shortlist";
import { useCandidatePackages } from "./clientEmail/useCandidatePackages";
import { useSpokenEmail } from "./dictation/useSpokenEmail";
import { CvContactWarnings } from "./shortlists/CvContactWarnings";
import { RichEditor } from "./clientEmail/RichEditor";
import { unsigned, useStartSigned, withUnsigned } from "./clientEmail/useStartSigned";
import { hasSignature } from "./outlook/outlookSignature";
import { SaveAsTemplate } from "./clientEmail/SaveAsTemplate";
import { TemplateOptions } from "./clientEmail/TemplateOptions";
import { atCursor, editorText as textOf, fillTokens, plainToHtml, showBanners, withoutCaretMarks } from "./clientEmail/richText";
import { useBanners } from "./clientEmail/useBanners";
import { useFieldValues } from "./clientEmail/useFieldValues";
import { EditIcon, IconLink } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";
import { emailFieldErrors } from "./clientEmail/emailFieldErrors";
import { SaveError } from "./SaveError";
import { forgetEmail, keptEmail, useKeepOnClose } from "./keepOnClose";

import { addresses } from "./emailAddresses";

export { addresses };

/** The sender's time zone, so interview times read as they will be met. */
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

type Props = {
  /** About a candidate, or (contactId) to one of a client's contacts. */
  candidateId?: string;
  permissions?: Permission[];
  contactId?: string;
  /** Who it goes to before a template says (a contact's address). */
  defaultTo?: string;
  /** The candidate's jobs, to fill a template for one of them. */
  applications?: { id: string; label: string; jobId?: string }[];
  applicationId?: string;
  interviewId?: string;
  /** The template to start with, by name (e.g. "Interview invitation"). */
  template?: string;
  /** A message to start with instead (plain text, e.g. telling a candidate the client's answer). */
  start?: { subject: string; body: string };
  /** The candidates it is about, to start with (their CVs can be attached; a pitch to a client). */
  people?: Shortlisted[];
  /** Called once it is sent (before onDone), e.g. to put a Today row off. */
  onSent?: () => void;
  canManageTemplates: boolean;
  /** The sender may save the email as a template of their own, and change those (emails.templates:create). */
  canCreateTemplates?: boolean;
  /** The sender may put a booking link in (scheduling:use). */
  canBook?: boolean;
  iconTools?: boolean;
  onDone: () => void;
  /** Set to what closing does (keeping what was written: keepOnClose.ts), for a window's own ✕. */
  closeRef?: { current: (() => void) | null };
};

/**
 * Write an email: pick a template (filled from the candidate, job and
 * interview, formatted as written), check and change it with the toolbar
 * (bold, italic, underline, lists, indent, fields such as [Expected salary]),
 * send. Placeholders without a value stay in brackets, and sending waits
 * until they are filled in.
 */
export function EmailComposer({ candidateId, contactId, defaultTo = "", applications = [], applicationId, interviewId, template, start, people, onSent, canManageTemplates, canCreateTemplates = false, canBook = false, iconTools = false, permissions = [], onDone, closeRef }: Props) {
  const queryClient = useQueryClient();
  const templates = useQuery({ queryKey: emailTemplatesKey, queryFn: async () => unwrap(await api.GET("/v1/email-templates")) });
  const [about, setAbout] = useState(applicationId ?? "");
  // A candidate on one job only: the email is about it, its fields ([Job title], [Client company]) filled in.
  const onlyJob = applications.length === 1 && !interviewId ? applications[0]?.id : undefined;
  const aboutTouched = useRef(false);
  const pickedTemplate = useRef(""); // the template picked, to be filled again for the job once it is known
  // The template as it was put in (its fields as the editor filled them): what was typed since is never filled over.
  const filled = useRef<{ to: string; subject: string; html: string } | null>(null);
  const lastPick = useRef(0); // the latest template fill asked for: one asked before it and answered after is not put in
  // An email closed unsent here before, kept on this computer (no Outlook mailbox): back, to finish (1.174.0).
  const keptKey = `${contactId ? `contact:${contactId}` : `candidate:${candidateId ?? ""}`}:${interviewId ?? ""}`;
  const [kept] = useState(() => (template || start ? null : keptEmail(keptKey)));
  const [form, setForm] = useState({ templateId: "", to: kept?.to ?? defaultTo, cc: kept?.cc ?? "", bcc: kept?.bcc ?? "", subject: kept?.subject ?? start?.subject ?? "" });
  // Whom the fields are filled from: the candidate (and a job), or the contact (and their company).
  const who = contactId ? { contactId } : { candidateId };
  const [html, setHtml] = useState(kept?.html ?? (start ? plainToHtml(start.body) : ""));
  const [keptShown, setKeptShown] = useState(kept !== null);
  const [tried, setTried] = useState(false); // Send was pressed: an empty message is outlined
  const [reset, setReset] = useState(0); // puts html back into the editor (a template)
  // Starts with the person's signature (as put in, a template's fill is still "untouched").
  const signature = useStartSigned((change) => {
    setHtml((h) => {
      const next = change(h);
      if (filled.current?.html === h) filled.current.html = next;
      return next;
    });
    setReset((n) => n + 1);
  });
  const [missing, setMissing] = useState<string[]>([]);
  const packages=useCandidatePackages(people);
  // To a candidate, other candidates' details may go, but never their salary (the server refuses it too).
  const othersToCandidate = !contactId && !!candidateId && packages.people.some((p) => p.candidateId !== candidateId);
  const list=useShortlist(packages.people,permissions.includes("documents:read"));
  const [uploading,setUploading]=useState(false);
  const previewBox=useRef<HTMLDivElement>(null);
  const [uploads,setUploads]=useState<Schemas["EmailAttachment"][]>([]);
  const attach = useEmailAttach({ uploads, onUploads: setUploads, onBusy: setUploading, onInsert: (html) => { packages.insertLoose(html); },
    jobId: applications.find((a) => a.id === about)?.jobId }); // the job chosen under About, first in Attach JD
  const [preview,setPreview]=useState<Schemas["EmailPreview"]>();
  const [booking, setBooking] = useState(false);
  const [aiPanel, setAiPanel] = useState<HTMLDivElement | null>(null); // where ✦ AI opens: under the toolbar
  const { banners, urls, upload: uploadBanner } = useBanners();
  useEffect(()=>{showBanners(previewBox.current,urls);},[preview,urls]);
  // The candidate's value for each field, so a field picked from the toolbar goes in as its value
  // (salary fields' once one is in the message or subject: asked for then, and counted as shown).
  const context = useFieldValues({
    key: ["email-context", candidateId ?? "", contactId ?? "", about, interviewId ?? ""],
    body: { subject: "", bodyHtml: "", ...who, applicationId: about || undefined, interviewId, timeZone: timeZone() },
    html, subject: form.subject,
  });
  // A booking link to put in where the cursor was in the message (at its end when it had none).
  // "Insert field" puts a field where the cursor last was: the subject or the message.
  const subjectBox = useRef<HTMLInputElement>(null);
  const inSubject = useRef(false);
  const values = context.values;
  const fields = templates.data?.fields ?? [];
  // A template's fields in the subject show the candidate's values (the message's are filled by the editor).
  const subject = values ? fillTokens(form.subject, fields, values) : form.subject;
  const insert = (text: string) => {
    packages.insertLoose(plainToHtml(text));
    setBooking(false);
  };
  // Said aloud: in at the cursor, then tidied by the AI (Undo puts it back as said).
  const spoken = useSpokenEmail({
    recipient: contactId ? "client" : "candidate", names: { them: values?.["[Full name]"], others: packages.people.map((p) => p.name) }, html, subject: form.subject,
    applicationId: about || undefined, insert: packages.insertLoose, canSpeak: permissions.includes("dictations:create"),
    replace: (h) => { setHtml(h); setReset((n) => n + 1); }, setSubject: (s) => { setForm((f) => ({ ...f, subject: s })); },
  });

  const draft = useMutation({
    mutationFn: async (fill: { templateId: string; applicationId: string; pick: number }) =>
      unwrap(await api.POST("/v1/email-drafts", {
        body: { templateId: fill.templateId, ...who, applicationId: fill.applicationId || undefined, interviewId, timeZone: timeZone() },
      })),
    onSuccess: (d, { templateId, pick: asked }) => {
      if (asked !== lastPick.current) return;
      const to = d.to.join(", "), body = signature.sign(d.bodyHtml ?? plainToHtml(d.body));
      setForm((f) => ({ ...f, templateId, to, subject: d.subject }));
      setHtml(body);
      filled.current = { to, subject: d.subject, html: body };
      setReset((n) => n + 1);
      setMissing(d.missing);
    },
  });
  const pick = (templateId: string, app = about) => {
    pickedTemplate.current = templateId;
    filled.current = null;
    lastPick.current += 1;
    setForm((f) => ({ ...f, templateId }));
    if (templateId) draft.mutate({ templateId, applicationId: app, pick: lastPick.current });
  };
  // The editor filling the template's fields leaves it as it was put in; anything else changed it.
  const changeHtml = (next: string, fieldsFilled?: boolean) => {
    if (fieldsFilled && filled.current?.html === html) filled.current.html = next;
    setHtml(next);
  };
  useEffect(() => {
    if (!onlyJob || about || aboutTouched.current) return;
    setAbout(onlyJob);
    // Picked before their jobs came: filled again for the job, unless the To, subject or message changed since (never lost).
    const was = filled.current;
    const untouched = !was || (was.to === form.to && was.subject === form.subject && was.html === html);
    if (pickedTemplate.current && untouched) pick(pickedTemplate.current, onlyJob);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlyJob, about]);

  // Start with the template asked for, once the templates are loaded.
  const started = useRef(false);
  useEffect(() => {
    const t = templates.data?.items.find((x) => x.name === template);
    if (started.current || !t) return;
    started.current = true;
    pick(t.id);
  });

  const sendContext = packages.people.length>0 ? {candidates:packages.references(html),...(contactId?{contactId}:{recipientCandidateId:candidateId})} : {...who,applicationId:about || undefined};
  const show = useMutation({mutationFn:async()=>unwrap(await api.POST("/v1/email-previews",{body:{subject,bodyHtml:withoutCaretMarks(html),...sendContext,timeZone:timeZone()}})),onSuccess:setPreview});
  const send = useMutation({
    mutationFn: async () => {
      if(uploading || (packages.people.length>0 && (list.loading || list.error))) throw new Error("Wait for the selected CVs and files, or remove the unavailable attachment.");
      return unwrap(await api.POST("/v1/emails", {
        body: {
          to: addresses(form.to), cc: addresses(form.cc), ...(form.bcc.trim()?{bcc:addresses(form.bcc)}:{}), subject, bodyHtml: withoutCaretMarks(html),
          ...sendContext, timeZone: timeZone(), ...(uploads.length?{attachmentIds:uploads.map((u)=>u.id)}:{}), ...(packages.people.length?{cvs:list.cvs}:{}),
        },
      }));
    },
    onSuccess: async () => {
      forgetEmail(keptKey); // sent: nothing to keep
      onSent?.();
      await queryClient.invalidateQueries({ queryKey: contactId ? contactEmailsKey(contactId) : candidateEmailsKey(candidateId ?? "") });
      for(const p of packages.people) void queryClient.invalidateQueries({queryKey:candidateEmailsKey(p.candidateId)});
      onDone();
    },
  });
  const errors = emailFieldErrors(send.error);
  const unfilled = missing.filter((key) => `${subject}\n${textOf(html)}`.includes(`[${key}]`));
  const own = useMemo(() => unsigned(html), [html]); // what they wrote: a signature alone is not a message
  const written = textOf(own);
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) => { setForm({ ...form, [field]: e.target.value }); };
  // Closed unsent: kept in Outlook's Drafts, or here (1.174.0).
  const keeper = useKeepOnClose(keptKey, !!written || !!form.subject.trim(),
    () => ({ to: form.to, cc: form.cc, bcc: form.bcc, subject, html }), onDone);
  useEffect(() => { if (closeRef) closeRef.current = keeper.close; });

  return (
    <form className="panel form-grid" aria-label="Write email" onSubmit={(e) => { e.preventDefault(); setTried(true); if (unfilled.length === 0 && written && !spoken.tidying) send.mutate(); }}>
      <MailDeliveryNotice/>
      {keptShown && (
        <p className="full email-kept small" role="status">
          Your email from before, not sent yet.{" "}
          <button type="button" className="link" onClick={() => {
            forgetEmail(keptKey);
            setKeptShown(false);
            setForm((f) => ({ ...f, to: defaultTo, cc: "", bcc: "", subject: "" }));
            setHtml(""); setReset((n) => n + 1);
          }}>Discard it</button>
        </p>
      )}
      <ErrorMessage error={templates.error ?? draft.error ?? uploadBanner.error} />
      {/* The template, and making or changing templates, together (1.133.0). */}
      <div className="full email-template-row">
        <label className="field">Template
          <select value={form.templateId} onChange={(e) => { pick(e.target.value); }}>
            <option value="">No template</option>
            <TemplateOptions items={templates.data?.items} />
          </select>
        </label>
        {/* One job: it is the one (no choice to make, 1.133.0); several: which one. */}
        {applications.length > 1 && !interviewId && (
          <label className="field">About
            <select value={about} onChange={(e) => { aboutTouched.current = true; setAbout(e.target.value); if (form.templateId) pick(form.templateId, e.target.value); }}>
              <option value="">No particular job</option>
              {applications.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </label>
        )}
        {canCreateTemplates && <SaveAsTemplate subject={subject} html={html} values={values} />}
        {(canManageTemplates || canCreateTemplates) && <IconLink label="Edit templates" icon={<EditIcon />} href="#/email-templates" />}
      </div>
      <EmailRecipients to={form.to} cc={form.cc} bcc={form.bcc} errors={errors}
        onChange={(field, value) => { setForm((current) => ({ ...current, [field]: value })); }}/>
      <label className="field full">Subject<input ref={subjectBox} required aria-invalid={!!errors.subject || undefined} value={subject} onChange={set("subject")}
        onFocus={() => { inSubject.current = true; }} /></label>
      {permissions.includes("candidates:read") && <div className="full">
        <details className="email-candidates"><summary>Candidates and CVs ({packages.people.length})</summary>
        <ShortlistPanel people={packages.people} onPeople={packages.change} list={list} canSeeCvs={permissions.includes("documents:read")} canSeeSalary={permissions.includes("candidates.compensation:read") && !othersToCandidate} allowEmpty onRefresh={packages.clear} onInsert={packages.insert}/></details>
        {othersToCandidate && permissions.includes("candidates.compensation:read") && <p className="muted small">Salary details are left out: this email goes to a candidate, and other candidates’ salaries are never sent to a candidate.</p>}
        {packages.notice && <p role="status" className="muted small">{packages.notice}</p>}
        <ErrorMessage error={list.error}/>
      </div>}
      <div className="field full">
        <span className="message-label">Message</span>
        <RichEditor compact iconTools={iconTools} readOnly={spoken.tidying} invalid={!!(errors.body ?? errors.bodyHtml) || unfilled.length>0 || (tried && !written)} html={html} resetKey={reset} onChange={changeHtml} fields={fields} banners={banners}
          bannerUrls={urls} onUploadBanner={canManageTemplates ? (f) => { uploadBanner.mutate(f); } : undefined}
          values={values} withheld={context.withheld} inserting={packages.inserting} onFocus={() => { inSubject.current = false; }}
          insertElsewhere={(f, value) => {
            if (!inSubject.current) return false;
            setForm((cur) => ({ ...cur, subject: atCursor(subjectBox.current, subject, value ?? f.token) }));
            return true;
          }} tools={attach.tools} toolsPanel={<>{attach.panel}<div ref={setAiPanel} /></>}
          extraTools={signature.tool}
          toolsEnd={<AiEmailHelp recipient={contactId ? "client" : "candidate"} subject={subject} html={own} signed={hasSignature(html)} applicationId={about || undefined}
            names={{ them: values?.["[Full name]"] }} panelIn={aiPanel}
            onApply={(s, h) => { if (s) setForm((f) => ({ ...f, subject: s })); setHtml(withUnsigned(html, h)); setReset((n) => n + 1); }} />}
          corner={spoken.mic} />
        {spoken.bar}
      </div>
      {canBook && candidateId && (booking
        ? <div className="full"><BookingLinkForm candidateId={candidateId} applicationId={about || undefined} onInsert={insert} onCancel={() => { setBooking(false); }} /></div>
        : <div className="full"><button type="button" className="link" onClick={() => { setBooking(true); }}>+ Booking link</button></div>)}
      {unfilled.length > 0 && (
        <p className="full warning" role="status">
          Fill in before sending: {unfilled.map((k) => `[${k}]`).join(", ")}
        </p>
      )}
      <div className="full"><AttachedFiles uploads={uploads} onUploads={setUploads} others={list.cvs.length}/>
        {contactId && <CvContactWarnings cvs={list.attached.map((p) => ({ candidateId: p.doc.candidateId, documentId: p.doc.id, who: p.who }))} />}</div>
      <ErrorMessage error={show.error}/>
      {preview && <div className="email-preview full" aria-label="Email preview"><strong>{preview.subject}</strong><div ref={previewBox} dangerouslySetInnerHTML={{__html:preview.bodyHtml}}/>{preview.missing.length>0 && <p className="warning">Fill in: {preview.missing.join(", ")}</p>}</div>}
      <SaveError error={send.error} shown={[]} onReload={()=>{packages.clear();void list.refresh();send.reset();}} reloadLabel="Refresh candidate details (your message is kept)" />
      <div className="row full">
        <button type="button" disabled={show.isPending || list.loading} onClick={()=>{show.mutate();}}>Preview email</button>
        <LocalLinkWarning html={html} />
        <button type="submit" disabled={spoken.tidying || uploading || !!attachmentProblem(uploads, list.cvs.length) || (packages.people.length>0 && (list.loading || !!list.error)) || send.isPending || draft.isPending}>
          Send
        </button>
        <button type="button" className="cancel-btn" disabled={keeper.keeping} onClick={keeper.close}
          title="Closes it, kept in your Outlook Drafts (or here, to finish later)">{keeper.keeping ? "Keeping…" : "Cancel"}</button>
      </div>
    </form>
  );
}
