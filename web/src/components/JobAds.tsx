// A job's ads (1.307.0, the third of the designs the owner chose from): the ad
// as candidates see it, its way to the careers page on top (written, blinded,
// live), and what can be done with it built in: Edit and Publish ask which
// version, the blind ad or the original one. The forms stand in the ad's
// place. One "New ad" menu starts an ad (from the job's JD, blank, or another
// file), and a JD dropped anywhere on the panel starts one from it.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type JobOrder, type Schemas, unwrap } from "../api/client";
import { jobAdsKey } from "../api/keys";
import { hashParam } from "../hashQuery";
import { formatDay } from "../labels";
import { acceptable } from "./DropZone";
import { ErrorMessage } from "./ErrorMessage";
import { JD_TYPES } from "./JdDrop";
import { useJdFiles } from "./JobDescriptionView";
import { BlindAdForm, RewriteForm } from "./jobads/AdForms";
import { EditMenu, MoreMenu, ShareMenu } from "./jobads/AdMenus";
import { AdPaper } from "./jobads/AdPaper";
import { AdSteps, stateOf } from "./jobads/AdSteps";
import { type Ad, saveAd, type Shown, useAdStage, useShownAd, type Version } from "./jobads/adState";
import { OriginalAdForm } from "./jobads/OriginalAdForm";
import { NewAdMenu } from "./NewAdMenu";
import { useFileDrop } from "./outlook/useFileDrop";
import "./jobads/job-ads.css";

/** What is being written: a new ad (from the job's newest JD, the job's details or a file), or something of the ad shown. */
type Writing = { what: "new"; fromJd: boolean; file: File | null } | { what: Version | "rewrite" };

export function JobAds({ job, canEdit }: { job: JobOrder; canEdit: boolean }) {
  const [writing, setWriting] = useState<Writing | null>(null);
  const [linkedAd] = useState(() => hashParam("ad")); // the bell's link to one ad
  const ads = useQuery({
    queryKey: [...jobAdsKey(job.id), job.status], placeholderData: keepPreviousData, // a job filled or closed closes its ads
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/ads", { params: { path: { jobId: job.id } } })).items,
  });
  const list = ads.data ?? [];
  const at = useShownAd(list, linkedAd);
  // The JDs kept with the job (dropped on it, on an ad, on the Add job form or made from an email), read: an ad starts from them.
  const jds = useJdFiles(job.id);
  const kept = (jds.data ?? []).filter((f) => f.status === "read" && f.details);
  const [skipped, setSkipped] = useState<string[]>([]); // files dropped or picked that are not a JD
  const start = (fromJd: boolean, file: File | null = null) => { setSkipped([]); setWriting({ what: "new", fromJd, file }); };
  // Only a JD's kind of file starts an ad from it; the others are named, not sent.
  const fromFiles = (files: File[]) => {
    const { ok: [first], skipped: names } = acceptable(files, JD_TYPES);
    if (first) start(false, first);
    else setSkipped(names);
  };
  const drop = useFileDrop(canEdit && !writing, fromFiles);
  const newAd = canEdit && !writing && (
    <NewAdMenu kept={kept} reading={jds.data?.find((f) => f.status === "reading")}
      onFromJd={() => { start(true); }} onBlank={() => { start(false); }} onFile={(f) => { fromFiles([f]); }} />
  );
  return (
    <section className={`panel job-ads${drop.dropping ? " dropping" : ""}`} aria-label="Job ads" {...drop.handlers}>
      {list.length > 1 && writing?.what !== "new" && (
        <div className="posting-list" role="group" aria-label="This job's ads">
          {list.map((a) => (
            <button key={a.id} type="button" aria-pressed={a.id === at.ad?.id} disabled={writing !== null} onClick={() => { at.pick(a.id); }}>
              <strong>{a.title}</strong> <small>{stateOf(a)} · {formatDay(a.createdAt.slice(0, 10))}</small>
            </button>
          ))}
        </div>
      )}
      {ads.error && <div className="posting-note"><ErrorMessage error={ads.error} /></div>}
      {skipped.length > 0 && !writing && <p className="posting-note" role="alert">Not a JD (PDF, Word, text or a picture), so no ad was started: {skipped.join(", ")}</p>}
      {writing?.what === "new" ? (
        <div className="posting-stage">
          <OriginalAdForm job={job} ad={null} file={writing.file} fromJd={writing.fromJd} kept={kept}
            onDone={(saved) => { if (saved) at.pick(saved.id); setWriting(null); }} />
        </div>
      ) : at.ad ? (
        <OneAd key={at.ad.id} ad={at.ad} job={job} kept={kept} canEdit={canEdit} writing={writing?.what ?? null} shown={at.shown}
          onWrite={(what) => { setWriting(what && { what }); }} onShow={(view) => { if (at.ad) at.show(at.ad.id, view); }}>{newAd}</OneAd>
      ) : ads.data && (
        <div className="posting-stage posting-none">
          <h3>No ad yet</h3>
          {canEdit && <><p>Drop the client&apos;s JD here, or</p>{newAd}</>}
        </div>
      )}
    </section>
  );
}

/** One ad: its steps, then the ad (or the form that changes it). */
function OneAd({ ad, job, kept, canEdit, writing, shown, onWrite, onShow, children }: {
  ad: Ad; job: JobOrder; kept: Schemas["JdFile"][]; canEdit: boolean;
  /** Which of its forms is open. */
  writing: Version | "rewrite" | null;
  shown: Shown;
  onWrite: (what: Version | "rewrite" | null) => void;
  onShow: (shown: Shown) => void;
  /** New ad, at the end of its steps. */
  children: ReactNode;
}) {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const { latest, read, error, stage } = useAdStage(ad, job.status);
  const [notDownloaded, setNotDownloaded] = useState<unknown>(null);
  const [notCopied, setNotCopied] = useState("");
  const change = useMutation({
    mutationFn: (to: Omit<Schemas["JobAdUpdate"], "version">) => saveAd(ad, to),
    // What candidates see now is what is shown.
    onSuccess: (_, to) => { if (to.publishBlind !== undefined) onShow(to.publishBlind ? "blind" : "original"); },
    onSettled: () => client.invalidateQueries({ queryKey: jobAdsKey(ad.jobId) }),
  });
  const closed = (saved: boolean, view: Shown) => { if (saved) onShow(view); onWrite(null); };
  const remake = () => { change.mutate({ remakeBlind: true }); };
  const tenant = me.data?.tenant;
  return (
    <>
      <AdSteps ad={ad} latest={latest} read={read} stage={stage} canEdit={canEdit && !writing} busy={change.isPending} onChange={(to) => { change.mutate(to); }}
        onEdit={() => { onWrite("original"); }} onRewrite={() => { onWrite("rewrite"); }} onRemake={remake}>{children}</AdSteps>
      {(change.error ?? error ?? notDownloaded) !== null && <div className="posting-note"><ErrorMessage error={change.error ?? error ?? notDownloaded} /></div>}
      {notCopied && <p className="posting-note" role="alert">The link could not be copied. Here it is: <code>{notCopied}</code></p>}
      <div className="posting-stage">
        {writing === "original" ? <OriginalAdForm job={job} ad={ad} file={null} fromJd={false} kept={kept} onDone={(saved) => { closed(Boolean(saved), "original"); }} />
          : writing === "blind" ? <BlindAdForm ad={ad} onDone={(saved) => { closed(saved, "blind"); }} />
            : writing === "rewrite" ? <RewriteForm ad={ad} onDone={(sent) => { closed(sent, "blind"); }} />
              : <AdPaper ad={ad} shown={shown} agency={tenant?.name ?? ""} live={stage.live} writing={stage.blinding} onShow={onShow}>
                {canEdit && <EditMenu ad={ad} shown={shown} writing={stage.blinding} onEdit={onWrite} />}
                {tenant && <ShareMenu ad={ad} live={stage.live} slug={tenant.careersSlug} onFailed={setNotCopied} />}
                <MoreMenu ad={ad} shown={shown} canEdit={canEdit} busy={change.isPending || stage.blinding} onShow={onShow}
                  onRewrite={() => { onWrite("rewrite"); }} onRemake={remake} onError={setNotDownloaded} />
              </AdPaper>}
      </div>
    </>
  );
}
