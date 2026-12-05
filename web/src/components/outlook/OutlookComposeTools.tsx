// HyPlug's email tools in the Outlook Mail editor (new mail, reply,
// reply all, forward): templates (use, save, save as new, delete) beside
// the template, as in HyPlug's own email (1.133.0). The first candidate under
// Candidate details & CVs fills fields such as [Expected salary]; the
// signature is under More formatting.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { emailTemplatesKey } from "../../api/keys";
import { EditIcon, IconButton, IconLink, PlusIcon, TrashIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { plainToHtml, valuesToTokens } from "../clientEmail/richText";
import { useBanners } from "../clientEmail/useBanners";
import { useFieldValues } from "../clientEmail/useFieldValues";
import { ownPart, withTemplate } from "./outlookSignature";

export const emailSignatureKey = ["email-signature"] as const;
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export type ComposeContext = { candidateId?: string; contactId?: string };

/**
 * What the editor needs: templates' fields, the chosen candidate's values (salary fields' once one is in
 * the message or subject: asked for then, and counted as shown), banners, the signature.
 */
export function useComposeData(about: ComposeContext, message: { html: string; subject: string }) {
  const templates = useQuery({ queryKey: emailTemplatesKey, queryFn: async () => unwrap(await api.GET("/v1/email-templates")) });
  const banners = useBanners();
  const signature = useQuery({ queryKey: emailSignatureKey, queryFn: async () => unwrap(await api.GET("/v1/email-signature")) });
  const context = useFieldValues({
    key: ["email-context", "outlook", about.candidateId ?? "", about.contactId ?? ""],
    body: { subject: "", bodyHtml: "", timeZone: timeZone(), ...(about.candidateId ? { candidateId: about.candidateId } : {}), ...(about.contactId ? { contactId: about.contactId } : {}) },
    html: message.html, subject: message.subject,
  });
  return {
    templates: templates.data?.items ?? [], fields: templates.data?.fields ?? [], values: context.values, withheld: context.withheld, filling: context.filling,
    banners: banners.banners, bannerUrls: banners.urls, uploadBanner: banners.upload,
    signature: signature.data?.bodyHtml ?? "", signatureLoaded: signature.isSuccess, error: templates.error ?? context.error ?? banners.upload.error,
  };
}

type Data = ReturnType<typeof useComposeData>;

export function OutlookComposeTools({ data, html, subject, permissions, onInsert, onSubject, disabled }: {
  data: Data; html: string; subject: string; permissions: Permission[];
  onInsert: (html: string) => void; onSubject: (subject: string) => void;
  disabled: boolean;
}) {
  const client = useQueryClient();
  const canManage = permissions.includes("emails.templates:manage");
  const canCreate = canManage || permissions.includes("emails.templates:create");
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const selected = data.templates.find((t) => t.id === picked);
  const [saving, setSaving] = useState(false); // Save as template's name, open
  // Picked: put in at once, as in HyPlug's own email (1.133.0), before the quoted message.
  const choose = (id: string) => {
    setPicked(id);
    const t = data.templates.find((x) => x.id === id);
    setName(t?.name ?? "");
    if (!t) return;
    if (!subject.trim()) onSubject(t.subject);
    // A plain-text template is text: escaped, never read as markup. One picked before is replaced.
    onInsert(withTemplate(html, t.id, t.bodyHtml ?? plainToHtml(t.body)));
  };
  const save = useMutation({
    mutationFn: async (asNew: boolean) => {
      // What the person wrote (not the quoted message or the signature); the candidate's details go back in as fields.
      const body = { name: name.trim(), subject: valuesToTokens(subject.replace(/^(re|fw|fwd):\s*/i, ""), data.values ?? {}), bodyHtml: ownPart(html) };
      if (asNew || !selected) return unwrap(await api.POST("/v1/email-templates", { body }));
      return unwrap(await api.PUT("/v1/email-templates/{templateId}", { params: { path: { templateId: selected.id } }, body: { ...body, version: selected.version } }));
    },
    onSuccess: async (t) => { await client.invalidateQueries({ queryKey: emailTemplatesKey }); setPicked(t.id); setName(t.name); },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { unwrap(await api.DELETE("/v1/email-templates/{templateId}", { params: { path: { templateId: id } } })); },
    onSuccess: async () => { await client.invalidateQueries({ queryKey: emailTemplatesKey }); setPicked(""); setName(""); },
  });
  return (
    <fieldset className="full outlook-compose-tools" disabled={disabled} aria-label="HyPlug tools">
      {/* As HyPlug's own email (1.133.0): the template, then saving or changing templates, beside it. */}
      <div className="row outlook-tools-row email-template-row">
        <label className="field">Template
          <select value={picked} onChange={(e) => { choose(e.target.value); }}>
            <option value="">No template</option>
            {data.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        {canCreate && <IconButton label="Save as template" icon={<PlusIcon />} className="icon-outline template-icon" pressed={saving} onClick={() => { setSaving(!saving); save.reset(); }} />}
        {canManage && <IconLink label="Edit templates" icon={<EditIcon />} href="#/email-templates" />}
      </div>
      {canCreate && saving && (
        <div className="outlook-template-save">
          <div className="row">
            <input aria-label="Template name" placeholder="Template name" value={name} maxLength={100} onChange={(e) => { setName(e.target.value); }} />
            {canManage && selected && <button type="button" disabled={!name.trim() || save.isPending} onClick={() => { save.mutate(false); }}>Save changes to “{selected.name}”</button>}
            <button type="button" disabled={!name.trim() || save.isPending} onClick={() => { save.mutate(true); }}>Save as new template</button>
            {canManage && selected && <IconButton label="Delete template" icon={<TrashIcon />} className="icon-outline" danger disabled={remove.isPending}
              onClick={() => { if (window.confirm(`Delete the template "${selected.name}"?`)) remove.mutate(selected.id); }} />}
          </div>
          {save.isSuccess && <p className="small muted" role="status">Saved “{save.data.name}”: what you wrote, without the quoted message or your signature.</p>}
        </div>
      )}
      <UnfilledFields html={html} subject={subject} fields={data.fields} />
      {!permissions.includes("candidates.compensation:read") && <p className="small muted">Salary fields need a role that may see salaries.</p>}
      <ErrorMessage error={data.error ?? save.error ?? remove.error} />
    </fieldset>
  );
}

/** Fields still in brackets (no value for this candidate, or none chosen): the person fills them in or takes them out. */
export function unfilledFields(html: string, subject: string, tokens: string[]): string[] {
  const text = `${subject} ${new DOMParser().parseFromString(html, "text/html").body.textContent}`;
  return tokens.filter((t) => text.includes(t));
}

function UnfilledFields({ html, subject, fields }: { html: string; subject: string; fields: { token: string }[] }) {
  const missing = unfilledFields(ownPart(html), subject, fields.map((f) => f.token));
  if (missing.length === 0) return null;
  return <p className="warning small" role="status">Not filled in: {missing.join(", ")}. Type them or take them out before sending.</p>;
}
