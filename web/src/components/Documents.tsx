import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, ApiError, type Candidate, type Document, type Permission, type Schemas, unwrap } from "../api/client";
import { downloadDocument, downloadDocumentPdf, uploadCandidateDocument } from "../api/files";
import { candidateKey } from "../api/keys";
import { CloseIcon, IconButton, ReferenceIcon, SideBySideIcon, SparkIcon } from "./ActionIcons";
import { CandidateCv } from "./CandidateCv";
import { latestCv } from "./CvPane";
import { CvCompare } from "./CvCompare";
import { added, type Source, SOURCE_LABEL, SOURCES, STATUS_NOTE } from "./documentLabels";
import { mainFirst, TagItems, useTagDocument } from "./cvTags";
import { useEditCv } from "./cvEditor/useEditCv";
import { dropHashParam, hashParam } from "../hashQuery";
import { CvReview } from "./CvReview";
import { deleteLabel, deleteQuestion, mayDelete, useBinDocument, useDeleteDocument } from "./deleteDocument";
import { CV_TYPES, DropZone } from "./DropZone";
import { findMatches, matchText } from "./duplicateCvs";
import { ErrorMessage } from "./ErrorMessage";
import { fileKind } from "./fileKind";
import { FileCount, UploadButton } from "./fileLimit";
import { CvReplacement, replacementCount } from "./CvReplacement";
import { FormatCv } from "./FormatCv";
import { FormattedAlready } from "./FormattedAlready";
import { isReferenceFile, withReferencesKey } from "./referenceFiles";
import { CvGrip } from "./bola/RecordGrip";
import { DetailsButton, isReading, pollEvery, ReadProgress } from "./ReadDetails";
import { StudioProgress, useStudioRun } from "./StudioProgress";

const kindOf = (d: Document) => fileKind(d.contentType);

/**
 * A candidate's CVs on their CV & files tab: upload, reading status (polled while the AI worker reads
 * or parses them), the text, and the details parsed from it for review. Their
 * own CVs first, then the ones HyPlug made.
 */
export function Documents({ candidate, canUpload, canEdit, permissions = [] }: { candidate: Candidate; canUpload: boolean; canEdit: boolean; permissions?: Permission[] }) {
  const [picked, setPicked] = useState<string | undefined>(() => hashParam("doc") || undefined); // a note's file opened here
  const [formatting, setFormatting] = useState(false);
  // Format a CV asked for while a formatted CV is saved already: asked first (1.161.0).
  const [askFormat, setAskFormat] = useState(false);
  const [uploading, setUploading] = useState(false);
  const candidateId = candidate.id;
  const queryClient = useQueryClient();
  const [source, setSource] = useState<Source>("original");
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [fileToolbar, setFileToolbar] = useState<HTMLDivElement | null>(null);
  // CVs seen being read here (green "ready" once done, until opened), and those
  // whose details were asked for (their review opens once read).
  const [watched, setWatched] = useState<ReadonlySet<string>>(new Set());
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  // CVs read again because their reading was out of date: once each, so a
  // server not yet reading them the new way never keeps the review away.
  const [refreshed, setRefreshed] = useState<ReadonlySet<string>>(new Set());
  const [comparing, setComparing] = useState(false);
  const canFormat = permissions.includes("cvformats:create");
  const studio = useStudioRun(candidateId, canFormat);
  // Editing a formatted CV on its page, through the CV Studio run that made it.
  const edit = useEditCv({ candidateId, runs: studio.runs, canEdit: canFormat, onSaved: setPicked, onFormatAgain: () => { setFormatting(true); } });

  // Their CVs and the referees' files kept with reference checks (1.158.0), apart from the CV lists elsewhere.
  const docs = useQuery({
    queryKey: withReferencesKey(candidateId),
    queryFn: async () =>
      unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId }, query: { references: true } } })).items,
    // Keep checking while a CV is being read by the AI worker, for so long only.
    refetchInterval: (query) => pollEvery(query.state.data),
  });

  // A CV read since: its details may have brought the profile up to date (the newest CV does).
  const readingNow = (docs.data ?? []).filter(isReading).map((d) => d.id).join(" ");
  const readingBefore = useRef(readingNow);
  useEffect(() => {
    const now = readingNow.split(" ");
    const done = readingBefore.current.split(" ").some((id) => id && !now.includes(id));
    readingBefore.current = readingNow;
    if (done) void queryClient.invalidateQueries({ queryKey: candidateKey(candidateId) });
  }, [readingNow, candidateId, queryClient]);

  const parse = useMutation({
    // automatic: HyPlug reads it again by itself (older rules read it), so a CV read by the free rules stays so.
    mutationFn: async ({ id, automatic = false }: { id: string; automatic?: boolean }) =>
      unwrap(await api.POST("/v1/documents/{documentId}/parse", { params: { path: { documentId: id }, ...(automatic && { query: { automatic } }) } })),
    onSuccess: (d) => {
      // The list shows it being read at once (an earlier "read" must not open the old review).
      queryClient.setQueryData<Document[]>(withReferencesKey(candidateId), (list) => list?.map((x) => (x.id === d.id
        ? { ...x, status: d.status, parseStatus: d.parseStatus, updatedAt: d.updatedAt, readingJob: d.readingJob ?? "waiting" } : x)));
      setAsked(new Set([...asked, d.id]));
      setWatched(new Set([...watched, d.id]));
      setPicked(d.id);
      setReviewing(null);
      void queryClient.invalidateQueries({ queryKey: ["document", d.id] });
      return queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
    },
  });

  // A Word file's PDF copy that failed (its file unreadable then, say): made again on request.
  const remakePdf = useMutation({
    mutationFn: async (documentId: string) => unwrap(await api.POST("/v1/documents/{documentId}/pdf", { params: { path: { documentId } }, body: { again: true } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["documents", candidateId] }),
  });

  const remove = useDeleteDocument(candidateId);
  const [canDelete, canBin, canAsk] = [permissions.includes("documents:delete"), permissions.includes("bin:manage"), permissions.includes("assistant:use")];
  const bin = useBinDocument(candidateId);
  const tag = useTagDocument(candidateId);

  const [replacement, setReplacement] = useState<File | null>(null);
  const [replace, setReplace] = useState<string[]>([]);
  const inCategory = (docs.data ?? []).filter((d) => !isReferenceFile(d) && (d.source === "formatted") === (source === "formatted"));
  const required = replacementCount(inCategory, source === "formatted");
  const chosen = replace.filter((id) => inCategory.some((d) => d.id === id));
  function acceptUpload(file: File) {
    if (required) {
      setReplace([]);
      setReplacement(file);
    } else {
      upload.mutate({ file, ids: [] });
    }
  }

  // Before uploading: exactly a CV they have is skipped; one with the same name is asked about.
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ file: File; others: Schemas["DocumentMatch"][] } | null>(null);
  const check = async (file: File) => {
    setNotice(null);
    setAsking(null);
    setChecking(true);
    try {
      const [m] = await findMatches([file], candidateId);
      if (m?.sameContent) setNotice(`Skipped: ${file.name} is exactly ${matchText(m.sameContent)}, already here.`);
      else if (m && m.sameName.length > 0) setAsking({ file, others: m.sameName });
      else acceptUpload(file);
    } catch {
      acceptUpload(file); // the check is a help, not a gate: the server refuses an exact copy anyway
    } finally {
      setChecking(false);
    }
  };
  const upload = useMutation({
    mutationFn: ({ file, ids }: { file: File; ids: string[] }) => uploadCandidateDocument(candidateId, source, file, file.name, ids),
    onError: async (error, { file }) => {
      if (error instanceof ApiError && error.code === "DOCUMENT_LIMIT") {
        setReplace([]);
        setReplacement(file);
        await queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
      }
    },
    onSuccess: async ({ id }) => {
      setUploading(false);
      setReplacement(null);
      setPicked(id); // shown now; opened next time is the main CV, mostly their first (1.303.0)
      await queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
    },
  });

  const all = docs.data ?? [];
  const reviewed = all.find((d) => d.id === reviewing);
  const selected = reviewed ?? all.find(d => d.id === picked) ?? latestCv(all);
  // Follow every CV being read; one whose details were asked for opens its review once read.
  const unseen = all.filter((d) => isReading(d) && !watched.has(d.id));
  if (unseen.length > 0) setWatched(new Set([...watched, ...unseen.map((d) => d.id)]));
  const finished = (d: Document) => watched.has(d.id) && !isReading(d);
  const forget = (id: string) => {
    if (watched.has(id)) setWatched(new Set([...watched].filter((x) => x !== id)));
    if (asked.has(id)) setAsked(new Set([...asked].filter((x) => x !== id)));
  };
  const review = (id: string) => {
    if (reviewing === id) { setReviewing(null); return; }
    // Read by older rules: read again first (the review opens once read).
    const d = all.find((x) => x.id === id);
    if (d?.readOutdated && canUpload && !refreshed.has(id) && !isReading(d)) {
      setRefreshed(new Set([...refreshed, id]));
      parse.mutate({ id, automatic: true });
      return;
    }
    setReviewing(id);
    setPicked(id);
    forget(id);
  };
  const ready = all.find((d) => asked.has(d.id) && !isReading(d));
  if (ready) {
    // Read: its review opens (not a formatted CV's, read only for comparing).
    if (ready.parseStatus === "parsed" && canEdit && ready.source !== "formatted") { forget(ready.id); setReviewing(ready.id); setPicked(ready.id); }
    // Not read: the bar stays, saying so, until dismissed.
    else setAsked(new Set([...asked].filter((x) => x !== ready.id)));
  }
  const groups = [
    { title: "From the candidate", items: mainFirst(all.filter((d) => d.source !== "formatted" && !isReferenceFile(d))) },
    { title: "Formatted", items: mainFirst(all.filter((d) => d.source === "formatted")) },
    { title: "References", items: all.filter(isReferenceFile) }, // referees' files, kept with reference checks: never a CV
  ].filter((g) => g.items.length > 0);

  const actions = (d: Document) => {
    const canReread = canUpload && d.status === "extracted" && d.parseStatus !== "queued";
    // A PDF shows in the viewer, which has its own download; other files download from the menu.
    const fromMenu = d.contentType !== "application/pdf";
    const word = kindOf(d) === "DOC" || kindOf(d) === "DOCX";
    // A formatted CV (our own output) is read only for comparing: no review, read again from the menu.
    const rereadFormatted = canReread && d.source === "formatted";
    const deletable = canDelete && mayDelete(d);
    const tagging = canUpload && !isReferenceFile(d); // the main CV, the candidate's own or formatted (1.228.0)
    const menu = canBin || fromMenu || rereadFormatted || d.pdfStatus === "failed" || deletable || tagging;
    return menu && (
      <div className="doc-buttons">
        <details className="doc-more">
          <summary aria-label={`More for ${d.fileName}`}>⋯</summary>
          <div className="doc-menu" role="menu">
            {fromMenu && <button type="button" role="menuitem" onClick={(e) => { void downloadDocument(d); e.currentTarget.closest("details")?.removeAttribute("open"); }}>
              {word ? "Download the Word file" : "Download the file"}
            </button>}
            {word && d.pdfStatus === "ready" && <button type="button" role="menuitem" onClick={(e) => { void downloadDocumentPdf(d); e.currentTarget.closest("details")?.removeAttribute("open"); }}>Download as PDF</button>}
            {rereadFormatted && <button type="button" role="menuitem" disabled={parse.isPending}
              onClick={(e) => { parse.mutate({ id: d.id }); e.currentTarget.closest("details")?.removeAttribute("open"); }}>
              Read details again (for comparing)
            </button>}
            {d.pdfStatus === "failed" && <>
              <p className="muted small">No PDF copy (the Word file is fine).</p>
              <button type="button" role="menuitem" disabled={remakePdf.isPending}
                onClick={(e) => { remakePdf.mutate(d.id); e.currentTarget.closest("details")?.removeAttribute("open"); }}>
                Make the PDF again
              </button>
            </>}
            {tagging && <TagItems d={d} busy={tag.isPending} onTag={(t) => { tag.mutate({ d, tag: t }); }} />}
            {canBin && <button type="button" role="menuitem" disabled={bin.isPending}
              onClick={(e) => {
                e.currentTarget.closest("details")?.removeAttribute("open");
                if (window.confirm(`Move "${d.fileName}" to the Bin for 30 days?`)) bin.mutate(d);
              }}>
              Move to Bin
            </button>}
            {deletable && (
              <button type="button" role="menuitem" className="danger" disabled={remove.isPending}
                onClick={(e) => {
                  e.currentTarget.closest("details")?.removeAttribute("open");
                  if (window.confirm(deleteQuestion(d))) remove.mutate(d);
                }}>
                {deleteLabel(d)}
              </button>
            )}
          </div>
        </details>
      </div>);
  };
  const cvs = all.filter((d) => !isReferenceFile(d)); // compared side by side: CVs only
  const oneCv = selected && !(comparing && cvs.length >= 2);

  return (
    <section className="panel docs-panel" aria-label="Documents">
      <div className="docs-head">
        <h3>CVs and documents <FileCount files={all.length} /></h3>
        <div className="docs-actions">
          {cvs.length >= 2 && <IconButton label={comparing ? "Back to one CV" : "Compare side by side"}
            icon={<SideBySideIcon />} pressed={comparing} onClick={() => { setComparing(!comparing); }} />}
          {oneCv && <div className="docs-file-actions" ref={setFileToolbar} />}
          {canFormat && !formatting && (studio.running
            ? <button type="button" className="doc-btn format-running" disabled>Formatting… {studio.seconds}s</button>
            : studio.finished?.status === "done"
              ? <button type="button" className="doc-btn format-done" onClick={() => { const id = studio.finished?.documentId; if (id) setPicked(id); studio.acknowledge(); }}>Done</button>
              : <IconButton label="Format a CV" icon={<SparkIcon />} onClick={() => {
                studio.acknowledge();
                // One saved already: asked first; the form then says which kind (blind or not) is saved.
                if (all.some((d) => d.source === "formatted")) setAskFormat(true);
                else setFormatting(true);
              }} />)}
          {canUpload && !uploading && <UploadButton files={all.length} onUpload={() => { setUploading(true); }} />}
          {uploading && <IconButton label="Cancel upload" icon={<CloseIcon />} disabled={upload.isPending || checking} onClick={() => { setReplacement(null); setUploading(false); }} />}
        </div>
      </div>
      {uploading && (
        <div className="docs-upload">
          <fieldset className="doc-kind">
            <legend>What is it?</legend>
            {SOURCES.map((s) => (
              <label key={s} className={source === s ? "on" : undefined}>
                <input type="radio" name={`source-${candidateId}`} checked={source === s} disabled={upload.isPending || checking} onChange={() => { setReplacement(null); setAsking(null); setSource(s); }} /> {SOURCE_LABEL[s]}
              </label>
            ))}
          </fieldset>
          <DropZone accept={CV_TYPES} disabled={upload.isPending || checking || replacement !== null} label={upload.isPending ? "Uploading…" : checking ? "Checking…" : "Drop the file here"}
            hint="PDF, Word, text, or a photo of the CV" onFiles={(files) => { if (files[0]) void check(files[0]); }} />
          {notice && <p className="muted" role="status">{notice}</p>}
          {asking && (
            <div className="dup-ask" role="alert">
              <p>
                <strong>{asking.file.name}</strong>: this candidate already has a CV with this name, {asking.others.map(matchText).join("; ")}.
                Upload it as well?
              </p>
              <div className="row">
                <button type="button" className="doc-btn primary" onClick={() => { const f = asking.file; setAsking(null); acceptUpload(f); }}>Upload anyway</button>
                <button type="button" className="doc-btn" onClick={() => { setNotice(`${asking.file.name} was not uploaded.`); setAsking(null); }}>Don&apos;t upload</button>
              </div>
            </div>
          )}
          {replacement && <div className="cv-replacement-panel">
            <CvReplacement documents={inCategory} required={required} selected={chosen} onChange={setReplace} />
            <div className="row">
              <button type="button" className="doc-btn primary" disabled={chosen.length !== required || upload.isPending || docs.isFetching}
                onClick={() => { upload.mutate({ file: replacement, ids: chosen }); }}>{required ? "Replace and upload" : "Upload CV"}</button>
              <button type="button" className="doc-btn" disabled={upload.isPending} onClick={() => { setReplacement(null); upload.reset(); }}>Cancel</button>
            </div>
          </div>}
        </div>
      )}
      {askFormat && !formatting && <FormattedAlready formatted={all.filter((d) => d.source === "formatted")} onCancel={() => { setAskFormat(false); }}
        onOpen={(id) => { setAskFormat(false); setPicked(id); }} onFormat={() => { setAskFormat(false); setFormatting(true); }} />}
      {formatting && <FormatCv candidateId={candidateId} permissions={permissions} onDone={() => { setFormatting(false); }} />}
      {canFormat && <StudioProgress run={studio} />}
      {edit.panels(selected?.id)}
      <ErrorMessage error={upload.error ?? parse.error ?? docs.error ?? remove.error ?? bin.error ?? remakePdf.error ?? tag.error} />
      {docs.data && all.length === 0 && <p className="muted">No CV yet.{canUpload ? " Upload one to read their details from it." : ""}</p>}
      {selected && comparing && cvs.length >= 2 && <CvCompare docs={cvs} firstId={isReferenceFile(selected) ? (cvs[0]?.id ?? "") : selected.id} />}
      {oneCv && selected.extractionWarnings.map((w) => <p key={w} className="warning small">{w}</p>)}
      {oneCv && selected.freeReading && canUpload && !isReading(selected) && <p className="muted small">
        This CV came with an import, so HyPlug&apos;s free rules read it. Reading it again uses the AI, when yours is on.{" "}
        <button type="button" className="link" disabled={parse.isPending} onClick={() => { parse.mutate({ id: selected.id }); }}>Read it again</button>
      </p>}
      {oneCv && <ReadProgress doc={selected} finished={finished(selected)}
        action={selected.parseStatus === "parsed" && canEdit && selected.source !== "formatted" && reviewing !== selected.id
          ? <IconButton label="Review details" icon={<ReferenceIcon />} className="icon-done" onClick={() => { review(selected.id); }} /> : null}
        onDismiss={() => { forget(selected.id); }} />}
      {oneCv && <div className={reviewed ? "cv-workspace reviewing" : "cv-workspace"}>
        {/* Reviewing: the details beside the CV they came from, in place of the list of files. */}
        {reviewed ? <CvReview key={reviewed.id} documentId={reviewed.id} candidate={candidate} canMerge={permissions.includes("candidates:merge")} canFlag={canUpload} onDone={() => { setReviewing(null); }}
          onReread={canUpload ? () => { parse.mutate({ id: reviewed.id }); } : undefined} /> : <nav className="cv-library" aria-label="Candidate files">{groups.map(group => <div key={group.title}>
          <h4>{group.title}</h4>{group.items.map(d => <div key={d.id} className="cv-entry"><CvGrip doc={d} canAsk={canAsk} /><button type="button" aria-pressed={selected.id === d.id}
            onClick={() => { setPicked(d.id); }}>{d.main && <em className="cv-main-badge">Main CV</em>}<strong>{d.fileName}</strong><span>{SOURCE_LABEL[d.source]} · {added(d.createdAt)} · {STATUS_NOTE[d.status] ?? "Text read"}{d.parseStatus === "failed" ? " · Details could not be read" : d.parseStatus === "queued" ? " · Reading details…" : d.parseStatus === "parsed" ? " · Details read" : ""}{d.pdfStatus === "queued" ? " · Making PDF…" : ""}</span></button></div>)}
        </div>)}</nav>}
        <CandidateCv candidateId={candidateId} selectedId={selected.id} unified withReferences actions={actions(selected)} highlight={hashParam("hl")} onStopMarking={() => { dropHashParam("hl"); }} // nor marked on coming back
          toolbar={{ target: fileToolbar, details: <>
            {canFormat && selected.source === "formatted" && edit.button(selected)}
            <DetailsButton doc={selected} ready={finished(selected)} reviewing={reviewing === selected.id}
              canReview={canEdit && !isReferenceFile(selected)} canRead={canUpload && !isReferenceFile(selected) && (selected.status === "extracted" || selected.status === "failed")} busy={parse.isPending}
              onRead={() => { parse.mutate({ id: selected.id }); }} onReview={() => { review(selected.id); }} /></> }} />
      </div>}
    </section>
  );
}
