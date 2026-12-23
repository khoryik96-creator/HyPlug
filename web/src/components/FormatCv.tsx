import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Document, type Permission, unwrap } from "../api/client";
import { loadApplications } from "../api/applications";
import { candidateApplicationsKey } from "../api/keys";
import { EditIcon } from "./ActionIcons";
import { CvFormatOptions, formatFields, type SentFormat, useCvFormat } from "./cvFormatChoices";
import { ErrorMessage } from "./ErrorMessage";
import { fieldErrors } from "./forms";
import { isReferenceFile, withReferencesKey } from "./referenceFiles";
import { SaveError } from "./SaveError";

export const cvTemplatesKey = ["cv-templates"] as const;

import { CvReplacement, replacementCount } from "./CvReplacement";

export const studioCvsKey = (candidateId: string) => ["studio-cvs", candidateId] as const;

const READABLE = new Set(["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword"]);

/**
 * Make a formatted CV, saved with the candidate's documents (a PDF follows):
 * from one of their own CVs, CV Studio's way (the AI reads it; done in the
 * background), or from their profile in a Word template. Contact details stay
 * out unless asked.
 */
export function FormatCv({ candidateId, permissions, onDone }: { candidateId: string; permissions: Permission[]; onDone: () => void }) {
  const queryClient = useQueryClient();
  const docs = useQuery({
    queryKey: ["documents", candidateId],
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId } } })).items,
    // CV and files has the list already (with reference files, never offered here): open on it, not on a blank choice.
    placeholderData: () => queryClient.getQueryData<Document[]>(withReferencesKey(candidateId))?.filter((d) => !isReferenceFile(d)),
  });
  const cvs = (docs.data ?? []).filter((d) => d.source !== "formatted" && READABLE.has(d.contentType));
  const formatted = (docs.data ?? []).filter((d) => d.source === "formatted");
  const [replace, setReplace] = useState<string[]>([]);
  const required = replacementCount(formatted, true);
  const selected = replace.filter((id) => formatted.some((d) => d.id === id));
  const selection = {
    ids: selected,
    ready: !docs.isPending && selected.length === required,
    refresh: (error: unknown) => {
      if (error instanceof ApiError && error.code === "DOCUMENT_LIMIT") {
        setReplace([]);
        void docs.refetch();
      }
    },
    choice: <CvReplacement documents={formatted} required={required} selected={selected} onChange={setReplace} />,
  };
  const [picked, setPicked] = useState<"studio" | "template" | null>(null);
  const mode = picked ?? (cvs.length > 0 ? "studio" : "template");
  return (
    <div className="panel format-cv">
      <ErrorMessage error={docs.error} />
      <div className="choice" role="radiogroup" aria-label="Make it from">
        <label className={mode === "studio" ? "on" : undefined}>
          <input type="radio" name="format-mode" checked={mode === "studio"} disabled={cvs.length === 0} onChange={() => { setPicked("studio"); }} />
          <span><strong>From their CV</strong><small>CV Studio&apos;s layout and rules; the AI reads the CV</small></span>
        </label>
        <label className={mode === "template" ? "on" : undefined}>
          <input type="radio" name="format-mode" checked={mode === "template"} onChange={() => { setPicked("template"); }} />
          <span><strong>From their profile</strong><small>The profile in a Word template</small></span>
        </label>
      </div>
      {mode === "studio"
        ? <StudioForm candidateId={candidateId} cvs={cvs} formatted={formatted} selection={selection} onDone={onDone} />
        : <TemplateForm candidateId={candidateId} permissions={permissions} formatted={formatted} selection={selection} onDone={onDone} />}
    </div>
  );
}

type Replacement = { ids: string[]; ready: boolean; refresh: (error: unknown) => void; choice: React.ReactNode };

/** Whether a formatted CV is a blind one: both ways of making one name it "… (Blinded).docx". */
export const isBlindCv = (fileName: string) => /\(Blinded\)\.[a-z]+$/i.test(fileName);

/** The formatted CV of the kind being made (blind or not) already saved, if any: only then is it said. */
function AlreadySaved({ formatted, blind }: { formatted: Document[]; blind: boolean }) {
  const same = formatted.find((d) => isBlindCv(d.fileName) === blind);
  if (!same) return null;
  return <p className="warning small full" role="note">
    {blind ? "A blind CV" : "A formatted CV"} is saved already: <strong>{same.fileName}</strong>. This makes another one.
  </p>;
}

function StudioForm({ candidateId, cvs, formatted, selection, onDone }: {
  candidateId: string; cvs: Document[]; formatted: Document[]; selection: Replacement; onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ documentId: "", blind: false, neutralGender: false, correctLanguage: true });
  const format = useCvFormat();
  const { sent } = format;
  const documentId = form.documentId || cvs[0]?.id || "";
  const start = useMutation({
    mutationFn: async (chosen: SentFormat) => unwrap(await api.POST("/v1/candidates/{candidateId}/studio-cvs", {
      params: { path: { candidateId } },
      body: {
        ...(selection.ids.length ? { replaceDocumentIds: selection.ids } : {}),
        documentId, blind: form.blind, neutralGender: form.blind && form.neutralGender, correctLanguage: form.correctLanguage,
        ...formatFields(chosen),
      },
    })),
    onError: selection.refresh,
    onSuccess: async (_, chosen) => {
      format.keep(chosen);
      await queryClient.invalidateQueries({ queryKey: studioCvsKey(candidateId) });
      onDone();
    },
  });
  return (
    <form className="form-grid" aria-label="Format their CV" onSubmit={(e) => { e.preventDefault(); if (selection.ready && sent) start.mutate(sent); }}>
      <label className="field full">CV
        <select required value={documentId} onChange={(e) => { setForm({ ...form, documentId: e.target.value }); }}>
          {cvs.map((d) => <option key={d.id} value={d.id}>{d.fileName} ({d.source}, {new Date(d.createdAt).toLocaleDateString("en-GB")})</option>)}
        </select>
      </label>
      <label className="row full">
        <input type="checkbox" checked={form.correctLanguage} onChange={(e) => { setForm({ ...form, correctLanguage: e.target.checked }); }} />{" "}
        Correct spelling, punctuation and capitals (never the meaning, numbers or dates)
      </label>
      <label className="row full">
        <input type="checkbox" checked={form.blind} onChange={(e) => { setForm({ ...form, blind: e.target.checked }); }} />{" "}
        Blind CV (no name or contact details; employers and schools described, not named)
      </label>
      {form.blind && (
        <label className="row full">
          <input type="checkbox" checked={form.neutralGender} onChange={(e) => { setForm({ ...form, neutralGender: e.target.checked }); }} />{" "}
          &ldquo;The candidate&rdquo; instead of he or she
        </label>
      )}
      <CvFormatOptions format={format} error={fieldErrors(start.error).summaryDirection} />
      <AlreadySaved formatted={formatted} blind={form.blind} />
      {selection.choice}
      <ErrorMessage error={fieldErrors(start.error).summaryDirection ? null : start.error} />
      <div className="row full">
        <button type="submit" disabled={start.isPending || !selection.ready || !sent}>{formatted.some((d) => isBlindCv(d.fileName) === form.blind) ? "Format again" : "Format CV"}</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function TemplateForm({ candidateId, permissions, formatted, selection, onDone }: {
  candidateId: string; permissions: Permission[]; formatted: Document[]; selection: Replacement; onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const templates = useQuery({ queryKey: cvTemplatesKey, queryFn: async () => unwrap(await api.GET("/v1/cv-templates")).items });
  const apps = useQuery({
    queryKey: candidateApplicationsKey(candidateId),
    queryFn: ({ signal }) => loadApplications("candidate", candidateId, signal),
    enabled: permissions.includes("pipeline:read"),
  });
  const [form, setForm] = useState({ templateId: "standard", applicationId: "", blind: false, showContact: false, includeSalary: false, summary: "" });
  const make = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/candidates/{candidateId}/formatted-cvs", {
      params: { path: { candidateId } },
      body: {
        ...(selection.ids.length ? { replaceDocumentIds: selection.ids } : {}),
        templateId: form.templateId, blind: form.blind, showContact: form.showContact && !form.blind, includeSalary: form.includeSalary,
        ...(form.applicationId ? { applicationId: form.applicationId } : {}), ...(form.summary.trim() ? { summary: form.summary.trim() } : {}),
      },
    })),
    onError: selection.refresh,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
      onDone();
    },
  });
  return (
    <form className="form-grid" aria-label="Make formatted CV" onSubmit={(e) => { e.preventDefault(); if (selection.ready) make.mutate(); }}>
      <ErrorMessage error={templates.error} />
      <label className="field">Template
        <select value={form.templateId} onChange={(e) => { setForm({ ...form, templateId: e.target.value }); }}>
          {templates.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      {(apps.data?.items.length ?? 0) > 0 && (
        <label className="field">For
          <select value={form.applicationId} onChange={(e) => { setForm({ ...form, applicationId: e.target.value }); }}>
            <option value="">No particular job</option>
            {apps.data?.items.map((a) => <option key={a.id} value={a.id}>{a.jobTitle} at {a.companyName}</option>)}
          </select>
        </label>
      )}
      <label className="row full">
        <input type="checkbox" checked={form.blind} onChange={(e) => { setForm({ ...form, blind: e.target.checked }); }} />{" "}
        Blind CV (no name, contact details or nationality)
      </label>
      {!form.blind && (
        <label className="row full"><input type="checkbox" checked={form.showContact} onChange={(e) => { setForm({ ...form, showContact: e.target.checked }); }} /> Show email and phone</label>
      )}
      {permissions.includes("candidates.compensation:read") && (
        <label className="row full"><input type="checkbox" checked={form.includeSalary} onChange={(e) => { setForm({ ...form, includeSalary: e.target.checked }); }} /> Include current and expected salary</label>
      )}
      <label className="field full">Your summary for the client (optional)
        <textarea rows={4} value={form.summary} onChange={(e) => { setForm({ ...form, summary: e.target.value }); }} />
      </label>
      <AlreadySaved formatted={formatted} blind={form.blind} />
      {selection.choice}
      <SaveError error={make.error} shown={[]} onReload={onDone} />
      <div className="row full">
        <button type="submit" disabled={make.isPending || !selection.ready}>Make formatted CV</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
        {permissions.includes("cvformats.templates:manage") && <a href="#/cv-templates" className="doc-btn"><EditIcon /> Edit CV templates</a>}
      </div>
    </form>
  );
}
