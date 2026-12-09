import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, type JobOrder, type Schemas, unwrap } from "../api/client";
import { jobAdsKey } from "../api/keys";
import { careersUrl } from "../careersRoute";
import { regionName } from "../labels";
import { useFieldSettings } from "./useFieldSettings";
import { AdText } from "./AdText";
import { AdCard } from "./JobAdCard";
import { ErrorMessage } from "./ErrorMessage";
import { COUNTRIES } from "./forms";
import { acceptable } from "./DropZone";
import { JdDrop, type JdDetails, JD_TYPES } from "./JdDrop";
import { GlobeIcon, IconLink, LinkIcon, ShareIcon } from "./ActionIcons";
import { useJdFiles } from "./JobDescriptionView";
import { NewAdMenu } from "./NewAdMenu";
import { onCareersPage } from "./JobFilePicker";
import { useFileDrop } from "./outlook/useFileDrop";
import { SaveError } from "./SaveError";
import { hashParam } from "../hashQuery";

type Ad = Schemas["JobAd"];
type JdFile = Schemas["JdFile"];
const orNull = (v: string) => (v.trim() === "" ? null : v);

/**
 * A job's ads: the advertised text, separate from the internal job order.
 * The panel folds away; each ad is a card that opens to its two versions.
 * One "New ad" menu starts an ad (from the job's JD, blank, or another file),
 * and a JD dropped anywhere on the panel starts one from it.
 */
export function JobAds({ job, canEdit }: { job: JobOrder; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Ad | "new" | null>(null);
  const [dropped, setDropped] = useState<File | null>(null); // a job description dropped before writing the ad
  const [fromJd, setFromJd] = useState(true); // a new ad starts from the job's newest JD (not a blank one)
  const [linkedAd] = useState(() => hashParam("ad")); // the bell's link to one ad
  const [shown, setShown] = useState(true);
  const ads = useQuery({
    queryKey: jobAdsKey(job.id),
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/ads", { params: { path: { jobId: job.id } } })).items,
  });
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const setStatus = useMutation({
    mutationFn: async ({ ad, status }: { ad: Ad; status: Ad["status"] }) =>
      unwrap(await api.PATCH("/v1/job-ads/{adId}", { params: { path: { adId: ad.id } }, body: { version: ad.version, status } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: jobAdsKey(job.id) }),
  });
  const list = ads.data ?? [];
  const linked = linkedAd !== "" && list.some((a) => a.id === linkedAd);
  const live = list.filter((a) => a.status === "published").length;
  // The job's own ad on the careers page (the newest shown there), else the whole page (1.152.0: it was always the whole page).
  const shownAd = list.find(onCareersPage);
  // The JDs kept with the job (dropped on it, on an ad, on the Add job form or made from an email), read: an ad starts from them.
  const jds = useJdFiles(job.id);
  const kept = (jds.data ?? []).filter((f) => f.status === "read" && f.details);
  const stillReading = (jds.data ?? []).find((f) => f.status === "reading");
  const [skipped, setSkipped] = useState<string[]>([]); // files dropped or picked that are not a JD
  const start = (from: boolean, file: File | null = null) => { setShown(true); setSkipped([]); setFromJd(from); setDropped(file); setEditing("new"); };
  // Only a JD's kind of file starts an ad from it; the others are named, not sent.
  const fromFiles = (files: File[]) => {
    const { ok: [first], skipped: names } = acceptable(files, JD_TYPES);
    if (first) start(false, first);
    else { setShown(true); setSkipped(names); }
  };
  const drop = useFileDrop(canEdit && !editing, fromFiles);

  return (
    <section className={`panel job-ads${drop.dropping ? " dropping" : ""}`} aria-label="Job ads" {...drop.handlers}>
      <div className="row spread">
        <h3 className="fold-head">
          <button type="button" className="fold-toggle" aria-expanded={shown} onClick={() => { setShown(!shown); }}>Job ads</button>
          {ads.data && (
            <span className="muted small">
              {list.length === 0 ? "none yet" : `${String(list.length)} ad${list.length === 1 ? "" : "s"} · ${String(live)} on the careers page`}
            </span>
          )}
        </h3>
        <div className="row">
          {me.data && <>
            {shownAd && <IconLink label="This job's ad on the careers page" icon={<ShareIcon />} external
              href={careersUrl(window.location.origin, me.data.tenant.careersSlug, shownAd.id)} />}
            <IconLink label="Careers page" icon={<GlobeIcon />} external href={careersUrl(window.location.origin, me.data.tenant.careersSlug)} />
            <IconLink label="Job feed" icon={<LinkIcon />} external href={`${window.location.origin}/v1/public/careers/${me.data.tenant.careersSlug}/jobs.xml`} />
            {/* The address LinkedIn is given for job wrapping (1.134.0). */}
            <IconLink label="LinkedIn job feed (job wrapping)" icon={<span className="linkedin-mark" aria-hidden="true">in</span>} external
              href={`${window.location.origin}/v1/public/careers/${me.data.tenant.careersSlug}/linkedin.xml`} />
          </>}
          {canEdit && !editing && <NewAdMenu kept={kept} reading={stillReading}
            onFromJd={() => { start(true); }} onBlank={() => { start(false); }} onFile={(f) => { fromFiles([f]); }} />}
        </div>
      </div>
      {shown && (
        <>
          <ErrorMessage error={ads.error ?? setStatus.error} />
          {skipped.length > 0 && !editing && <p className="warning small" role="alert">Not a JD (PDF, Word, text or a picture), so no ad was started: {skipped.join(", ")}</p>}
          {editing && <AdForm job={job} ad={editing === "new" ? null : editing} jd={dropped} kept={kept} fromJd={fromJd}
            onDone={() => { setEditing(null); setDropped(null); }} />}
          {canEdit && !editing && ads.data?.length === 0 && <p className="muted small">No ad yet: <strong>New ad</strong> writes one, or drop the client&apos;s JD here.</p>}
          <div className="posting-cards">
            {list.map((ad, i) => (
              <AdCard key={ad.id} ad={ad} startOpen={linked ? ad.id === linkedAd : i === 0 /* the one a link names (if still here), else the newest; others folded */} canEdit={canEdit && editing === null} busy={setStatus.isPending}
                careersSlug={me.data?.tenant.careersSlug}
                onEdit={() => { setEditing(ad); }} onStatus={(status) => { setStatus.mutate({ ad, status }); }} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function AdForm({ job, ad, jd, kept, fromJd = true, onDone }: { job: JobOrder; ad: Ad | null; jd: File | null; kept: JdFile[]; fromJd?: boolean; onDone: () => void }) {
  const queryClient = useQueryClient();
  // A new ad starts from the job; an edit saves with the version it was opened with.
  const [opened] = useState(() => ({
    version: ad?.version ?? 0,
    form: {
      title: ad?.title ?? job.title,
      location: ad ? ad.location ?? "" : job.location ?? "",
      country: ad ? ad.country ?? "" : job.country ?? "",
      clientDescription: ad?.clientDescription ?? "",
      publishBlind: ad ? (ad.publishBlind ? "blind" : "original") : "blind",
      workType: ad ? ad.workType ?? "" : job.workType ?? "",
      workArrangement: ad ? ad.workArrangement ?? "" : job.workArrangement ?? "",
      salaryText: ad?.salaryText ?? "",
      closesOn: ad?.closesOn ?? "",
      description: ad ? ad.description ?? "" : job.description ?? "",
    },
  }));
  const [form, setForm] = useState(opened.form);
  const [preview, setPreview] = useState(false);
  const fs = useFieldSettings();
  const set = (k: keyof typeof form, v: string) => { setForm({ ...form, [k]: v }); };
  // What the job description says replaces what is there; what it does not say stays.
  const fillFrom = useCallback((d: JdDetails) => {
    setForm((f) => ({
      ...f,
      title: d.title ?? f.title, location: d.location ?? f.location, country: d.country ?? f.country,
      workType: d.workType ?? f.workType, workArrangement: d.workArrangement ?? f.workArrangement,
      salaryText: d.salaryText ?? f.salaryText, closesOn: d.closesOn ?? f.closesOn, description: d.description || f.description,
    }));
    setPreview(false);
  }, []);
  // A new ad (no file dropped for it) starts from the job's newest JD, read once it is; never over what was typed.
  const [from, setFrom] = useState("");
  const started = useRef(false);
  const newest = kept[0];
  useEffect(() => {
    if (ad || jd || !fromJd || started.current || !newest?.details || form !== opened.form) return;
    started.current = true;
    setFrom(newest.id);
    fillFrom(newest.details);
  }, [ad, jd, fromJd, newest, form, opened.form, fillFrom]);
  const body = {
    title: form.title,
    location: orNull(form.location),
    country: orNull(form.country),
    clientDescription: orNull(form.clientDescription),
    publishBlind: form.publishBlind === "blind",
    workType: (orNull(form.workType) as Schemas["WorkType"] | null),
    workArrangement: (orNull(form.workArrangement) as Schemas["WorkArrangement"] | null),
    salaryText: orNull(form.salaryText),
    closesOn: orNull(form.closesOn),
    description: orNull(form.description),
  };
  const save = useMutation({
    mutationFn: async (submitted: typeof body) =>
      ad
        ? unwrap(await api.PATCH("/v1/job-ads/{adId}", { params: { path: { adId: ad.id } }, body: { version: opened.version, ...submitted } }))
        : unwrap(await api.POST("/v1/jobs/{jobId}/ads", { params: { path: { jobId: job.id } }, body: submitted })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: jobAdsKey(job.id) });
      onDone();
    },
  });
  return (
    <form className="panel form-grid" aria-label={ad ? "Edit ad" : "New ad"} onSubmit={(e) => { e.preventDefault(); save.mutate(body); }}>
      {kept.length > 0 && (
        <div className="full posting-jd-pick">
          <label className="field">Fill in from the job&apos;s JD
            <select value={from} onChange={(e) => {
              const pick = kept.find((f) => f.id === e.target.value);
              setFrom(e.target.value);
              if (pick?.details) fillFrom(pick.details);
            }}>
              <option value="">—</option>
              {kept.map((f) => <option key={f.id} value={f.id}>{f.fileName}</option>)}
            </select>
          </label>
          {from && <p className="small" role="status">Filled in from {kept.find((f) => f.id === from)?.fileName}, kept with the job. Check it, then save.</p>}
        </div>
      )}
      <div className="full"><JdDrop jobId={job.id} start={jd} onRead={(d) => { setFrom(""); fillFrom(d); }} label={kept.length > 0 ? "Or drop another JD" : undefined} compact={kept.length > 0} /></div>
      <label className="field">Ad title<input required value={form.title} onChange={(e) => { set("title", e.target.value); }} /></label>
      <label className="field">Location<input value={form.location} onChange={(e) => { set("location", e.target.value); }} /></label>
      <label className="field">Country
        <select value={form.country} onChange={(e) => { set("country", e.target.value); }}>
          <option value="">—</option>
          {[...new Set([...COUNTRIES, ...(form.country ? [form.country] : [])])].map((c) => <option key={c} value={c}>{regionName(c) ?? c}</option>)}
        </select>
      </label>
      <label className="field">Work type
        <select value={form.workType} onChange={(e) => { set("workType", e.target.value); }}>
          <option value="">—</option>
          {fs.options("work_type", form.workType).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
      <label className="field">Arrangement
        <select value={form.workArrangement} onChange={(e) => { set("workArrangement", e.target.value); }}>
          <option value="">—</option>
          {fs.options("work_arrangement", form.workArrangement).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
      <label className="field">Salary shown on the ad<input value={form.salaryText} onChange={(e) => { set("salaryText", e.target.value); }} /></label>
      <label className="field">Closes on<input type="date" value={form.closesOn} onChange={(e) => { set("closesOn", e.target.value); }} /></label>
      <label className="field">In the blind ad, the client is
        <input value={form.clientDescription} placeholder="our client" maxLength={200}
          onChange={(e) => { set("clientDescription", e.target.value); }} />
      </label>
      <label className="field">The careers page shows
        <select value={form.publishBlind} onChange={(e) => { set("publishBlind", e.target.value); }}>
          <option value="blind">The blind ad</option>
          <option value="original">The ad as written (names the client)</option>
        </select>
      </label>
      <div className="full">
        <div className="row spread">
          <span>Ad text</span>
          <button type="button" className="link" onClick={() => { setPreview(!preview); }}>{preview ? "Write" : "Preview"}</button>
        </div>
        {preview ? <AdText text={form.description} /> : (
          <textarea aria-label="Ad text" rows={12} value={form.description} onChange={(e) => { set("description", e.target.value); }} />
        )}
      </div>
      <div className="row full">
        <button type="submit" disabled={save.isPending}>{ad ? "Save" : "Save as draft"}</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
      <SaveError error={save.error} shown={[]} onReload={() => { void queryClient.invalidateQueries({ queryKey: jobAdsKey(job.id) }); onDone(); }} />
    </form>
  );
}
