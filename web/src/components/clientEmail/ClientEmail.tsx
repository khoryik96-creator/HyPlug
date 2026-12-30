// Emailing the client about a candidate, laid out like CV Studio's composer:
// templates (saved with the subject, the formatted message and banner; the
// sender's signature goes in below, 1.140.3), To / CC / BCC, a formatted
// message with fields such as
// [Expected salary] showing the candidate's value at once (editable, the
// record untouched), and attachments.
import { MailDeliveryNotice, useMailbox } from "../MailDeliveryNotice";
import { forgetEmail, keptEmail, useKeepOnClose, useKeptKey } from "../keepOnClose";
import { EmailRecipients } from "../EmailRecipients";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { LocalLinkWarning } from "../LocalLinkWarning";
import { AiEmailHelp } from "../aiEmail/AiEmailHelp";

import { emailFieldErrors } from "./emailFieldErrors";
import { api, ApiError, type Permission, type Schemas, unwrap } from "../../api/client";
import { candidateEmailsKey, emailTemplatesKey } from "../../api/keys";
import { addresses } from "../EmailComposer";
import { filledIn } from "../../requiredFields";
import { ErrorMessage } from "../ErrorMessage";

import { Attachments, type CvChoice, useEmailAttach } from "./Attachments";
import { RichEditor } from "./RichEditor";
import { useSpokenEmail } from "../dictation/useSpokenEmail";
import { atCursor, editorText as textOf, fillTokens, plainToHtml, showBanners, valuesToTokens, withoutCaretMarks } from "./richText";
import { SaveAsTemplate } from "./SaveAsTemplate";
import { TemplateOptions } from "./TemplateOptions";
import { mayChangeTemplate } from "./templateRights";
import { type Shortlisted, ShortlistPanel, useShortlist } from "./Shortlist";
import { useCandidatePackages } from "./useCandidatePackages";
import { useFieldValues } from "./useFieldValues";
import { useBanners } from "./useBanners";
import { unsigned, useStartSigned, withUnsigned } from "./useStartSigned";
import { hasSignature } from "../outlook/outlookSignature";

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

type Props = {
  /** About one candidate (and their application)… */
  candidateId?: string; applicationId?: string;
  /** …or about several: their details go in the message, each one's profile is attached. */
  shortlist?: Shortlisted[]; jobId?: string;
  permissions: Permission[]; onClose: () => void;
};

export function ClientEmail({ candidateId = "", applicationId, shortlist, jobId, permissions, onClose }: Props) {
  const queryClient = useQueryClient();
  const mailbox=useMailbox();
  const canManage = permissions.includes("emails.templates:manage");
  const canCreate = permissions.includes("emails.templates:create");
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const templates = useQuery({ queryKey: emailTemplatesKey, queryFn: async () => unwrap(await api.GET("/v1/email-templates")) });
  const { banners, urls, upload: uploadBanner } = useBanners();
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const nameField = useRef<HTMLInputElement>(null);
  // An email to the client closed unsent here before (no Outlook mailbox): back, to finish (1.174.0).
  const keptKey = useKeptKey(`client:${applicationId ?? jobId ?? candidateId}`);
  const [kept] = useState(() => keptEmail(keptKey));
  const [form, setForm] = useState({ cc: kept?.cc ?? "", bcc: kept?.bcc ?? "", subject: kept?.subject ?? "" });
  const [typedTo, setTypedTo] = useState<string | null>(kept ? kept.to : null); // null: the job's hiring contact
  const [html, setHtml] = useState(kept?.html ?? "");
  const [reset, setReset] = useState(0);
  const signature = useStartSigned((change) => { setHtml(change); setReset((n) => n + 1); });
  const own = useMemo(() => unsigned(html), [html]); // what they wrote, without their signature
  const [cvs, setCvs] = useState<CvChoice[]>([]);
  const [uploading,setUploading]=useState(false);
  const [uploads, setUploads] = useState<Schemas["EmailAttachment"][]>([]);
  const attach = useEmailAttach({ uploads, onUploads: setUploads, onBusy: setUploading, jobId, onInsert: (html) => { packages.insertLoose(html); } });
  const [preview, setPreview] = useState<Schemas["EmailPreview"] | null>(null);
  const [sent, setSent] = useState(false);
  const previewBox = useRef<HTMLDivElement>(null);
  const [multi,setMulti]=useState(shortlist !== undefined);
  const packages=useCandidatePackages(shortlist ?? []);
  const people=packages.people;
  const canSeeCvs = permissions.includes("documents:read");
  const list = useShortlist(people, canSeeCvs);
  // Who the email is about: several candidates, or one.
  const about = multi
    ? { candidates: packages.references(html) }
    : { candidateId, applicationId };

  // The job's hiring contact, to send to, and the candidate's value for each field (salary fields'
  // once one is in the message or subject: asked for then, and counted as shown).
  const context = useFieldValues({
    key: multi ? ["email-context", "shortlist", ...people.map((p) => p.applicationId ?? p.candidateId)] : ["email-context", applicationId ?? candidateId],
    body: { subject: "", bodyHtml: "", ...about, timeZone: timeZone() },
    html, subject: form.subject,
  });
  const to = typedTo ?? context.data?.clientEmail ?? "";
  useEffect(() => { showBanners(previewBox.current, urls); }, [preview, urls]);

  const selected = templates.data?.items.find((t) => t.id === picked);
  const mayChange = mayChangeTemplate(selected, { manage: canManage, create: canCreate });
  const values = context.values;
  const fields = templates.data?.fields ?? [];
  // "Insert field" puts a field where the cursor last was: the subject or the message.
  const subjectBox = useRef<HTMLInputElement>(null);
  const inSubject = useRef(false);
  // A template's fields in the subject show the candidate's values (the message's are filled by the editor).
  const subject = values ? fillTokens(form.subject, fields, values) : form.subject;
  const names = { them: values?.["[Client contact]"], others: [...people.map((p) => p.name), values?.["[Full name]"] ?? ""] };
  const spoken = useSpokenEmail({
    recipient: "client", names, html, subject: form.subject, applicationId, insert: packages.insertLoose,
    replace: (h) => { setHtml(h); setReset((n) => n + 1); }, setSubject: (s) => { setForm((f) => ({ ...f, subject: s })); },
    canSpeak: permissions.includes("dictations:create"),
  });
  const useTemplate = () => {
    if (!selected) return;
    setForm((f) => ({ ...f, subject: selected.subject }));
    setHtml(signature.sign(selected.bodyHtml ?? plainToHtml(selected.body)));
    setName(selected.name);
    setReset((n) => n + 1);
  };
  const saveTemplate = useMutation({
    mutationFn: async (asNew: boolean) => {
      // The candidate's details go back in as fields (the message's are turned back by the server).
      const body = { name: name.trim(), subject: valuesToTokens(subject, values ?? {}), bodyHtml: withoutCaretMarks(own) }; // without the sender's signature
      if (asNew || !selected) return unwrap(await api.POST("/v1/email-templates", { body }));
      return unwrap(await api.PUT("/v1/email-templates/{templateId}", { params: { path: { templateId: selected.id } }, body: { ...body, version: selected.version } }));
    },
    onSuccess: async (t) => { await queryClient.invalidateQueries({ queryKey: emailTemplatesKey }); setPicked(t.id); },
  });
  const deleteTemplate = useMutation({
    mutationFn: async (templateId: string) => { unwrap(await api.DELETE("/v1/email-templates/{templateId}", { params: { path: { templateId } } })); },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: emailTemplatesKey }); setPicked(""); setName(""); },
  });
  const show = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/email-previews", {
      body: { subject, bodyHtml: withoutCaretMarks(html), ...about, timeZone: timeZone() },
    })),
    onSuccess: setPreview,
  });
  const send = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/emails", {
      body: {
        to: addresses(to), cc: addresses(form.cc), bcc: addresses(form.bcc), subject, bodyHtml: withoutCaretMarks(html),
        ...about, timeZone: timeZone(), attachmentIds: uploads.map((u) => u.id), cvs: multi ? list.cvs : cvs,
      },
    })),
    onSuccess: async () => {
      forgetEmail(keptKey); // sent: nothing to keep
      setSent(true);
      for (const id of multi ? people.map((p) => p.candidateId) : [candidateId]) await queryClient.invalidateQueries({ queryKey: candidateEmailsKey(id) });
    },
  });
  const errors = emailFieldErrors(send.error);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => { setForm((f) => ({ ...f, [k]: e.target.value })); };
  // Closed unsent: kept in Outlook's Drafts, or here (1.174.0).
  const keeper = useKeepOnClose(keptKey, !!textOf(own).trim() || !!form.subject.trim(),
    () => ({ to, cc: form.cc, bcc: form.bcc, subject, html }), onClose);

  if (sent) {
    return (
      <section className="panel" aria-label="Email client">
        <p role="status">Email queued. It is on {multi ? "each candidate's" : "the candidate's"} emails, and goes out in a moment.</p>
        <button type="button" onClick={onClose}>Close</button>
      </section>
    );
  }
  return (
    <section className="panel client-email" aria-label="Email client">
      <div className="row spread">
        <h3>{multi ? `Email client about ${String(people.length)} candidate${people.length === 1 ? "" : "s"}` : "Email client"}</h3>
        <button type="button" disabled={keeper.keeping} onClick={keeper.close}
          title="Closes it, kept in your Outlook Drafts (or here, to finish later)">{keeper.keeping ? "Keeping…" : "Close"}</button>
      </div>
      <MailDeliveryNotice/>
      <p>From: {me.data ? `${me.data.user.name} (${me.data.tenant.name}) · replies go to ${mailbox.data?.connected ? mailbox.data.address ?? me.data.user.email : me.data.user.email}` : "you"}</p>

      <div className="row">
        <label className="row grow">Template
          <select value={picked} onChange={(e) => { setPicked(e.target.value); }}>
            <option value="">No template</option>
            <TemplateOptions items={templates.data?.items} />
          </select>
        </label>
        <button type="button" disabled={!selected} onClick={useTemplate}>Use selected template</button>
        <button type="button" onClick={() => { void templates.refetch(); }}>Refresh templates</button>
      </div>
      {(canManage || mayChange) && (
        <details><summary>Manage template</summary><div className="row">
          <label className="row grow">Template name <input ref={nameField} required value={name} onChange={(e) => { setName(e.target.value); }} /></label>
          <button type="button" disabled={!mayChange || saveTemplate.isPending} onClick={() => { if (filledIn(nameField.current)) saveTemplate.mutate(false); }}>Save changes</button>
          <button type="button" disabled={saveTemplate.isPending} onClick={() => { if (filledIn(nameField.current)) saveTemplate.mutate(true); }}>Save as new</button>
          <button type="button" disabled={!mayChange || deleteTemplate.isPending}
            onClick={() => { if (selected && window.confirm(`Delete the template "${selected.name}"?`)) deleteTemplate.mutate(selected.id); }}>Delete template</button>
        </div></details>
      )}
      {!canManage && canCreate && <div className="row"><SaveAsTemplate subject={subject} html={html} values={values} /></div>}
      <ErrorMessage error={saveTemplate.error ?? deleteTemplate.error} />

      <EmailRecipients to={to} cc={form.cc} bcc={form.bcc} errors={errors}
        onChange={(field, value) => { if (field === "to") setTypedTo(value); else setForm((current) => ({ ...current, [field]: value })); }}/>
      <label className="field">Subject<input ref={subjectBox} aria-invalid={!!errors.subject || undefined} value={subject} onChange={set("subject")}
        onFocus={() => { inSubject.current = true; }} /></label>

      {["cc","bcc","subject","body","bodyHtml"].map((key)=>errors[key] && <p className="error small" key={key}>{key}: {errors[key]}</p>)}
      {!multi && permissions.includes("candidates:read") && <button type="button" className="link" onClick={()=>{packages.change([{candidateId,applicationId,name:values?.["[Full name]"] ?? "This candidate"}]);setMulti(true);}}>Select candidates and details</button>}
      {multi && (
        <>
          <details className="email-candidates"><summary>Candidates and CVs ({people.length})</summary>
          <ShortlistPanel jobId={jobId} people={people} onPeople={packages.change} list={list} canSeeCvs={canSeeCvs} canSeeSalary={permissions.includes("candidates.compensation:read")} onRefresh={packages.clear}
            onInsert={packages.insert} /></details>
          {packages.notice && <p className="muted small" role="status">{packages.notice}</p>}
          <ErrorMessage error={list.error} />
        </>
      )}
      <AiEmailHelp recipient="client" subject={subject} html={own} signed={hasSignature(html)}
        onApply={(sub, h) => { if (sub) setForm((f) => ({ ...f, subject: sub })); setHtml(withUnsigned(html, h)); setReset((n) => n + 1); }}
        names={names} />
      <span className="message-label">Message{spoken.mic}</span>
      <RichEditor compact readOnly={spoken.tidying} invalid={!!(errors.body ?? errors.bodyHtml) || !!preview?.missing.length} html={html} resetKey={reset} onChange={setHtml} fields={fields} banners={banners}
        bannerUrls={urls} onUploadBanner={canManage ? (f) => { uploadBanner.mutate(f); } : undefined}
        values={values} withheld={context.withheld} inserting={packages.inserting} onFocus={() => { inSubject.current = false; }}
        insertElsewhere={(f, value) => {
          if (!inSubject.current) return false;
          setForm((cur) => ({ ...cur, subject: atCursor(subjectBox.current, subject, value ?? f.token) }));
          return true;
        }} tools={attach.tools} toolsPanel={attach.panel} extraTools={signature.tool} />
      {spoken.bar}
      <ErrorMessage error={uploadBanner.error} />
      {!permissions.includes("candidates.compensation:read") && <p className="muted small">Salary fields need a role that may see salaries.</p>}

      <Attachments candidateId={candidateId} canSeeCvs={!multi && canSeeCvs} others={multi ? list.attached : []} cvs={multi?[]:cvs} onCvs={setCvs} uploads={uploads} onUploads={setUploads} />

      <div className="row">
        <button type="button" disabled={show.isPending} onClick={() => { show.mutate(); }}>Preview</button>
        <LocalLinkWarning html={html} />
        <button type="button" className="primary" disabled={spoken.tidying || uploading || send.isPending || (multi && (list.loading || !!list.error))} onClick={() => { send.mutate(); }}>Send email</button>
      </div>
      <ErrorMessage error={show.error ?? send.error} />
      {send.error instanceof ApiError && send.error.code==="CONFLICT_STALE_VERSION" && <button type="button" className="link" onClick={()=>{packages.clear();void list.refresh();send.reset();}}>Refresh candidate details (your message is kept)</button>}
      {preview && (
        <div className="email-preview" aria-label="Preview">
          {preview.missing.length > 0 && <p className="warning">No value for this candidate: {preview.missing.join(", ")}. Fill it in or take it out before sending.</p>}
          {preview.salary && <p className="muted small">Shows salary: hidden from roles that may not see salaries.</p>}
          <p><strong>{preview.subject}</strong></p>
          {/* The server's preview: made safe by it (only the toolbar's formatting is kept). */}
          <div ref={previewBox} dangerouslySetInnerHTML={{ __html: preview.bodyHtml }} />
        </div>
      )}
    </section>
  );
}
