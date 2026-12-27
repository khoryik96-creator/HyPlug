import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { emailTemplatesKey } from "../api/keys";
import { EditIcon, IconButton, TrashIcon } from "../components/ActionIcons";
import { RichEditor } from "../components/clientEmail/RichEditor";
import { TemplatePreview } from "../components/clientEmail/TemplatePreview";
import { atCursor, plainToHtml, showBanners, withoutCaretMarks } from "../components/clientEmail/richText";
import { mayChangeTemplate } from "../components/clientEmail/templateRights";
import { useBanners } from "../components/clientEmail/useBanners";
import { ErrorMessage } from "../components/ErrorMessage";
import { SaveError } from "../components/SaveError";
import { fieldErrors } from "../components/forms";

type Template = Schemas["EmailTemplate"];
type Field = Schemas["EmailField"];

/**
 * Settings › Email templates, formatted as CV Studio's email client does: the company's, which everyone sees and
 * those who may (canManage) add and change, and the person's own, which only they see (1.269.0; canCreate).
 */
export function EmailTemplates({ canManage, canCreate = canManage, canPreview = false }: { canManage: boolean; canCreate?: boolean; canPreview?: boolean }) {
  const list = useQuery({ queryKey: emailTemplatesKey, queryFn: async () => unwrap(await api.GET("/v1/email-templates")) });
  const { banners, urls, upload } = useBanners();
  const [editing, setEditing] = useState<string | null>(null); // a template id, or "new"
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: async (t: Template) => { unwrap(await api.DELETE("/v1/email-templates/{templateId}", { params: { path: { templateId: t.id } } })); },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: emailTemplatesKey }),
  });
  const askRemove = (t: Template) => {
    if (window.confirm(`Delete the template "${t.name}"?${t.shared ? " Everyone in the company loses it." : ""}`)) remove.mutate(t);
  };
  const fields = list.data?.fields ?? [];
  const editor = (template?: Template) => (
    <TemplateForm key={template?.id ?? "new"} template={template} canManage={canManage} canCreate={canCreate} canPreview={canPreview} fields={fields} banners={banners} bannerUrls={urls}
      onUploadBanner={(f) => { upload.mutate(f); }} onDone={() => { setEditing(null); }} />
  );
  const own = (list.data?.items ?? []).filter((t) => !t.shared);
  const company = (list.data?.items ?? []).filter((t) => t.shared);
  const shown = (t: Template) => editing === t.id ? editor(t) : (
    <section key={t.id} className="panel" aria-label={t.name}>
      <div className="row spread">
        <strong>{t.name}</strong>
        {mayChangeTemplate(t, { manage: canManage, create: canCreate }) && (
          <span className="row">
            <IconButton label={`Change ${t.name}`} tip="Change" icon={<EditIcon />} className="icon-outline" onClick={() => { setEditing(t.id); }} />
            <IconButton label={`Delete ${t.name}`} tip="Delete" icon={<TrashIcon />} className="icon-outline" danger disabled={remove.isPending} onClick={() => { askRemove(t); }} />
          </span>
        )}
      </div>
      <p className="muted">{t.subject}</p>
      {t.bodyHtml ? <FormattedBody html={t.bodyHtml} bannerUrls={urls} /> : <p className="email-body">{t.body}</p>}
    </section>
  );
  return (
    <main>
      <div className="row spread">
        <h2>Email templates</h2>
        {canCreate && editing !== "new" && <button type="button" onClick={() => { setEditing("new"); }}>Add template</button>}
      </div>
      <ErrorMessage error={list.error ?? upload.error ?? remove.error} />
      <p className="muted">
        Format the message with the toolbar, and put in fields such as the candidate&apos;s name or expected salary with
        &ldquo;Insert field&rdquo;: they are filled in from the candidate when you write an email (salary only for those who may see it).
      </p>
      {editing === "new" && editor()}
      {list.isSuccess && (
        <>
          <TemplateGroup title="Your own templates" about={own.length > 0 ? "Only you see these, in every email window."
            : `None yet: ${canCreate ? "add one here, or press + beside Template while you write an email. " : ""}Only you will see them.`}>
            {own.map(shown)}
          </TemplateGroup>
          <TemplateGroup title="Company templates" about={canManage ? "Everyone who writes emails sees these."
            : "Everyone who writes emails sees these. Only admins add and change them."}>
            {company.map(shown)}
          </TemplateGroup>
        </>
      )}
    </main>
  );
}

function TemplateGroup({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="template-group">
      <h3>{title}</h3>
      <p className="muted small">{about}</p>
      {children}
    </section>
  );
}

/** A saved template's message as it was formatted (the server keeps only safe formatting). */
function FormattedBody({ html, bannerUrls }: { html: string; bannerUrls: Record<string, string> }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { showBanners(box.current, bannerUrls); }, [html, bannerUrls]);
  return <div ref={box} className="email-body formatted" dangerouslySetInnerHTML={{ __html: html }} />;
}

type FormProps = {
  template?: Template;
  canManage: boolean;
  canCreate: boolean;
  canPreview: boolean;
  fields: Field[];
  banners: Schemas["EmailBanner"][];
  bannerUrls: Record<string, string>;
  onUploadBanner: (file: File) => void;
  onDone: () => void;
};

function TemplateForm({ template, canManage, canCreate, canPreview, fields, banners, bannerUrls, onUploadBanner, onDone }: FormProps) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: template?.name ?? "", subject: template?.subject ?? "" });
  // Added here by those who change the company's templates: the company's, unless they say it is for them.
  const [shared, setShared] = useState(template ? template.shared : canManage);
  const [html, setHtml] = useState(() => template?.bodyHtml ?? plainToHtml(template?.body ?? ""));
  const [tried, setTried] = useState(false); // Save was pressed: an empty message is outlined
  const subject = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: async () => {
      const body = { ...form, shared, bodyHtml: withoutCaretMarks(html) };
      return template
        ? unwrap(await api.PUT("/v1/email-templates/{templateId}", { params: { path: { templateId: template.id } }, body: { version: template.version, ...body } }))
        : unwrap(await api.POST("/v1/email-templates", { body }));
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: emailTemplatesKey });
      onDone();
    },
  });
  const errors = fieldErrors(save.error);
  const empty = !html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
  // "Insert field" puts a field where the cursor last was: the subject or the message.
  const inSubject = useRef(false);
  return (
    <form className="panel form-grid" aria-label={template ? `Change ${template.name}` : "New template"} onSubmit={(e) => { e.preventDefault(); setTried(true); if (!empty) save.mutate(); }}>
      <label className="field full">Name
        <input required value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); }} />
        {errors.name && <span className="warning">{errors.name}</span>}
      </label>
      <label className="field full">Subject
        <input ref={subject} required value={form.subject} onFocus={() => { inSubject.current = true; }}
          onChange={(e) => { setForm({ ...form, subject: e.target.value }); }} />
        {errors.subject && <span className="warning">{errors.subject}</span>}
      </label>
      {canManage && canCreate && (
        <fieldset className="full template-who">
          <legend>Who sees it</legend>
          <label><input type="radio" name="who" checked={shared} onChange={() => { setShared(true); }} /> Everyone in the company</label>
          <label><input type="radio" name="who" checked={!shared} onChange={() => { setShared(false); }} /> Only me</label>
          {template?.shared && !shared && <span className="warning small" role="status">Your colleagues will no longer have this template.</span>}
        </fieldset>
      )}
      <p className="muted small full">&ldquo;Insert field&rdquo; puts a field where your cursor is: in the subject or the message.</p>
      <div className="full">
        <RichEditor invalid={tried && empty} html={html} resetKey={0} onChange={setHtml} fields={fields} banners={banners} bannerUrls={bannerUrls}
          onUploadBanner={onUploadBanner} onFocus={() => { inSubject.current = false; }}
          insertElsewhere={(f) => {
            if (!inSubject.current) return false;
            setForm((cur) => ({ ...cur, subject: atCursor(subject.current, cur.subject, f.token) }));
            return true;
          }} />
        {(errors.body ?? errors.bodyHtml) && <span className="warning">{errors.body ?? errors.bodyHtml}</span>}
      </div>
      {canPreview && <TemplatePreview subject={form.subject} html={html} bannerUrls={bannerUrls} />}
      <SaveError error={save.error} shown={["name", "subject", "body", "bodyHtml"]}
        onReload={() => { void queryClient.invalidateQueries({ queryKey: emailTemplatesKey }); onDone(); }} />
      <div className="row full">
        <button type="submit" disabled={save.isPending}>Save</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
