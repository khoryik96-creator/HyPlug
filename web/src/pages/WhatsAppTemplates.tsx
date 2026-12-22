// Settings › WhatsApp templates: your own messages to start from on a
// candidate's or contact's WhatsApp button, with fields such as
// {{candidate.firstName}} filled for them (never salary). Only you see them.
import { useState } from "react";

import type { Schemas } from "../api/client";
import { EditIcon, IconButton } from "../components/ActionIcons";
import { ErrorMessage } from "../components/ErrorMessage";
import { WhatsAppTemplateForm } from "../components/WhatsAppTemplateForm";
import { useWhatsAppTemplateChanges, useWhatsAppTemplates } from "../components/useWhatsAppTemplates";

type Template = Schemas["WhatsAppTemplate"];

/** `canEdit`: may add, change and delete their own (emails.templates:create). */
export function WhatsAppTemplates({ canEdit }: { canEdit: boolean }) {
  const list = useWhatsAppTemplates();
  const { create, update, remove } = useWhatsAppTemplateChanges();
  // "new", or the template as it was when its form opened: its version goes
  // with the change, so one made meanwhile in another tab is not lost.
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  // A finished change closes only its own form: another opened meanwhile keeps what is typed in it.
  const close = (which: (e: Template | "new") => boolean) => ({ onSuccess: () => { setEditing((e) => (e !== null && which(e) ? null : e)); } });
  const formOf = (t: Template) => (e: Template | "new") => e !== "new" && e.id === t.id;
  const fields = list.data?.fields ?? [];
  return (
    <main className="page">
      <div className="row spread">
        <h2>WhatsApp templates</h2>
        {canEdit && editing !== "new" && <button type="button" onClick={() => { create.reset(); setEditing("new"); }}>Add a template</button>}
      </div>
      <p className="muted">These are your own templates: only you see them, and your colleagues have theirs. Start a WhatsApp message with one from a candidate's or contact's page: fields are filled for them; salary is never filled.</p>
      <ErrorMessage error={list.error ?? remove.error} />
      {editing === "new" && (
        <section className="panel" aria-label="New template">
          <WhatsAppTemplateForm initial={{ name: "", body: "" }} fields={fields} saving={create.isPending} error={create.error}
            onSave={(v) => { create.mutate(v, close((e) => e === "new")); }} onCancel={() => { setEditing(null); }} />
        </section>
      )}
      {list.data?.items.map((t) => (
        <section key={t.id} className="panel whatsapp-template" aria-label={t.name}>
          {editing !== "new" && editing?.id === t.id ? (
            <WhatsAppTemplateForm initial={editing} fields={fields} saving={update.isPending || remove.isPending} error={update.error}
              onSave={(v) => { update.mutate({ t: editing, v }, close(formOf(editing))); }} onCancel={() => { setEditing(null); }}
              onDelete={() => { if (window.confirm(`Delete the "${t.name}" template?`)) remove.mutate(t, close(formOf(t))); }} />
          ) : (
            <>
              <div className="row spread">
                <h3>{t.name}</h3>
                {canEdit && <IconButton label={`Change or rename ${t.name}`} tip="Change or rename" icon={<EditIcon />} className="icon-outline"
                  onClick={() => { update.reset(); setEditing(t); }} />}
              </div>
              <p className="whatsapp-bubble">{t.body}</p>
            </>
          )}
        </section>
      ))}
    </main>
  );
}
