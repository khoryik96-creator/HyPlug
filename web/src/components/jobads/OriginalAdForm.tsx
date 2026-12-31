// The original ad (1.307.0: in the ad's own place): a new one, from the job's
// JD, its details or a file dropped, or the one there. Which version the
// careers page shows is asked by Publish, not here.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, type JobOrder, type Schemas, unwrap } from "../../api/client";
import { jobAdsKey } from "../../api/keys";
import { AdText } from "../AdText";
import { CountryOptions, useFavourites } from "../favourites";
import { JdDrop, type JdDetails } from "../JdDrop";
import { SaveError } from "../SaveError";
import { useFieldSettings } from "../useFieldSettings";
import { Foot, type WhenWritten, WhenWrittenChoice } from "./AdForms";
import { type Ad, saveAd } from "./adState";

const orNull = (v: string) => (v.trim() === "" ? null : v);

export function OriginalAdForm({ job, ad, file, kept, fromJd, onDone }: {
  job: JobOrder;
  /** The ad being edited; none: a new one. */
  ad: Ad | null;
  /** A new ad: the JD dropped for it, the JDs kept with the job, and whether to start from the newest of them. */
  file: File | null;
  kept: Schemas["JdFile"][];
  fromJd: boolean;
  onDone: (saved?: Ad) => void;
}) {
  const queryClient = useQueryClient();
  // A new ad starts from the job; an edit saves with the version it was opened with.
  const [opened] = useState(() => ({
    ad,
    form: {
      title: ad?.title ?? job.title,
      location: ad ? ad.location ?? "" : job.location ?? "",
      country: ad ? ad.country ?? "" : job.country ?? "",
      clientDescription: ad?.clientDescription ?? "",
      workType: ad ? ad.workType ?? "" : job.workType ?? "",
      workArrangement: ad ? ad.workArrangement ?? "" : job.workArrangement ?? "",
      salaryText: ad?.salaryText ?? "",
      closesOn: ad?.closesOn ?? "",
      description: ad ? ad.description ?? "" : job.description ?? "",
    },
  }));
  const [form, setForm] = useState(opened.form);
  const [whenWritten, setWhenWritten] = useState<WhenWritten>("publish");
  const [preview, setPreview] = useState(false);
  const fs = useFieldSettings();
  const favs = useFavourites();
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
    if (ad || file || !fromJd || started.current || !newest?.details || form !== opened.form) return;
    started.current = true;
    setFrom(newest.id);
    fillFrom(newest.details);
  }, [ad, file, fromJd, newest, form, opened.form, fillFrom]);
  const save = useMutation({
    mutationFn: async () => {
      const body = {
        title: form.title,
        location: orNull(form.location),
        country: orNull(form.country),
        clientDescription: orNull(form.clientDescription),
        workType: (orNull(form.workType) as Schemas["WorkType"] | null),
        workArrangement: (orNull(form.workArrangement) as Schemas["WorkArrangement"] | null),
        salaryText: orNull(form.salaryText),
        closesOn: orNull(form.closesOn),
        description: orNull(form.description),
      };
      return opened.ad ? saveAd(opened.ad, body) : unwrap(await api.POST("/v1/jobs/{jobId}/ads", {
        params: { path: { jobId: job.id } }, body: { ...body, publishBlind: true, publishWhenBlind: whenWritten === "publish" },
      }));
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: jobAdsKey(job.id) });
      onDone(saved);
    },
  });
  const words = (name: "title" | "location" | "salaryText", label: string) => (
    <label className="field">{label}<input required={name === "title"} value={form[name]} onChange={(e) => { set(name, e.target.value); }} /></label>
  );
  const choice = (name: "workType" | "workArrangement", kind: "work_type" | "work_arrangement", label: string) => (
    <label className="field">{label}
      <select value={form[name]} onChange={(e) => { set(name, e.target.value); }}>
        <option value="">—</option>
        {fs.options(kind, form[name]).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </label>
  );
  return (
    <form className="posting-paper posting-form form-grid" aria-label={ad ? "Edit ad" : "New ad"} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h3 className="full">{ad ? "Edit the original ad" : "New ad"}</h3>
      {kept.length > 0 && (
        <div className="full posting-from-jd">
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
      <div className="full"><JdDrop jobId={job.id} start={file} onRead={(d) => { setFrom(""); fillFrom(d); }} label={kept.length > 0 ? "Or drop another JD" : undefined} compact={kept.length > 0} /></div>
      {words("title", "Ad title")}
      {words("location", "Location")}
      <label className="field">Country
        <select value={form.country} onChange={(e) => { set("country", e.target.value); }}>
          <option value="">—</option>
          <CountryOptions fav={favs.of("country")} keep={form.country} />
        </select>
      </label>
      {choice("workType", "work_type", "Work type")}
      {choice("workArrangement", "work_arrangement", "Arrangement")}
      {words("salaryText", "Salary shown on the ad")}
      <label className="field">Closes on<input type="date" value={form.closesOn} onChange={(e) => { set("closesOn", e.target.value); }} /></label>
      <label className="field">In the blind ad, the client is
        <input value={form.clientDescription} placeholder="our client" maxLength={200} onChange={(e) => { set("clientDescription", e.target.value); }} />
      </label>
      <div className="full">
        <div className="row spread">
          <span>Ad text</span>
          <button type="button" className="link" onClick={() => { setPreview(!preview); }}>{preview ? "Write" : "Preview"}</button>
        </div>
        {preview ? <AdText text={form.description} /> : (
          <textarea aria-label="Ad text" rows={16} value={form.description} onChange={(e) => { set("description", e.target.value); }} />
        )}
      </div>
      {!ad && <WhenWrittenChoice value={whenWritten} onPick={setWhenWritten} />}
      <Foot save={ad ? "Save" : "Save ad"} saving={save.isPending} onCancel={() => { onDone(); }} />
      <SaveError error={save.error} shown={[]} onReload={() => { void queryClient.invalidateQueries({ queryKey: jobAdsKey(job.id) }); onDone(); }} />
    </form>
  );
}
