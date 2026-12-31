// A job's ad as candidates see it (1.307.0): the careers page's coloured band
// with its title and facts, the version shown and what can be done with it on
// one line, then its text, split as the careers page splits it.
import { type ReactNode, useMemo, useState } from "react";

import { adSections, countryWords } from "../../careersAd";
import { formatDay, WORK_ARRANGEMENT, WORK_TYPE } from "../../labels";
import { AdBlocks } from "../AdBlocks";
import { JdFilePreview, useJdFiles } from "../JobDescriptionView";
import type { Ad, Shown, Version } from "./adState";

const NAMES: Record<Version, string> = { blind: "Blind ad", original: "Original ad" };

/** The facts under the title, as the careers page has them: where, type, way of working, pay, until when. */
function factsOf(ad: Ad, version: Version): string[] {
  const [place, pay] = version === "blind" ? [ad.blindLocation, ad.blindSalaryText] : [ad.location, ad.salaryText];
  return [
    [place, ad.country ? countryWords(ad.country) : null].filter(Boolean).join(", "),
    ad.workType && WORK_TYPE[ad.workType],
    ad.workArrangement && WORK_ARRANGEMENT[ad.workArrangement],
    pay,
    ad.closesOn && `Apply by ${formatDay(ad.closesOn)}`,
  ].filter((f): f is string => Boolean(f));
}

export function AdPaper({ ad, shown, agency, live, writing, onShow, children }: {
  ad: Ad;
  shown: Shown;
  /** The company's own name, as its careers page has it. */
  agency: string;
  /** On the careers page now. */
  live: boolean;
  /** The AI is writing the blind ad: the one there is shown meanwhile, HyPlug's own quick version at first. */
  writing: boolean;
  onShow: (shown: Shown) => void;
  /** Edit, Share and the rest. */
  children: ReactNode;
}) {
  const pick = (view: Shown, words: string) => (
    <button key={view} type="button" aria-pressed={shown === view} onClick={() => { onShow(view); }}>{words}</button>
  );
  const band = (version: Version, line: string) => {
    const facts = factsOf(ad, version);
    return (
      <header className="posting-band">
        <p>{line}</p>
        <h3>{version === "blind" ? ad.blindTitle : ad.title}</h3>
        {facts.length > 0 && <ul>{facts.map((f) => <li key={f}>{f}</li>)}</ul>}
      </header>
    );
  };
  const text = (version: Version) => version === "original" ? <Original ad={ad} /> : <>
    {writing && <p className="posting-meanwhile">{ad.blindEdited ? "The blind ad as it was, until the AI's new one is written." : "HyPlug's own quick version, until the AI's is written."}</p>}
    <AdBody text={ad.blindDescription} />
  </>;
  return (
    <article className={`posting-paper${shown === "both" ? " both" : ""}`} aria-label={ad.title}>
      {shown !== "both" && band(shown, `${agency} · Careers`)}
      <div className="posting-bar">
        <div className="posting-seg" role="group" aria-label="Show">
          {pick("blind", NAMES.blind)}{pick("original", NAMES.original)}{shown === "both" && pick("both", "Both")}
        </div>
        <div className="posting-tools">{children}</div>
      </div>
      {shown === "both"
        ? <div className="posting-sides">
          {(["blind", "original"] as const).map((v) => (
            <section key={v} aria-label={NAMES[v]}>
              {band(v, `${NAMES[v]}${live && ad.publishBlind === (v === "blind") ? " · on your careers page" : ""}`)}
              <div className="posting-text">{text(v)}</div>
            </section>
          ))}
        </div>
        : <section className="posting-text" aria-label={NAMES[shown]}>{text(shown)}</section>}
    </article>
  );
}

/** The ad's text as the careers page splits it: the skills it lists, then its sections under their headings. */
function AdBody({ text }: { text: string | null }) {
  const { skills, sections } = useMemo(() => adSections(text ?? ""), [text]);
  if (skills.length === 0 && sections.length === 0) return <p className="muted">No text yet.</p>;
  return <>
    {skills.length > 0 && <><h4>Skills and tools</h4><ul className="posting-skills">{skills.map((s) => <li key={s}>{s}</li>)}</ul></>}
    {sections.map((s, i) => <div key={i}>{s.heading && <h4>{s.heading}</h4>}<AdBlocks blocks={s.blocks} /></div>)}
  </>;
}

/**
 * The ad as written, with the client's own job description (the newest file kept with the job, named: an ad is not
 * tied to the file it came from) a click away. The file comes first, but not where candidates read the ad's text.
 */
function Original({ ad }: { ad: Ad }) {
  const file = useJdFiles(ad.jobId).data?.[0];
  const [picked, setPicked] = useState<"file" | "text" | null>(null);
  const view = picked ?? (ad.publishBlind ? "file" : "text");
  if (!file) return <AdBody text={ad.description} />;
  return <>
    <div className="posting-seg" role="group" aria-label="Read">
      <button type="button" aria-pressed={view === "file"} onClick={() => { setPicked("file"); }}>Client&apos;s JD file</button>
      <button type="button" aria-pressed={view === "text"} onClick={() => { setPicked("text"); }}>Ad text</button>
    </div>
    {view === "file" ? <JdFilePreview jobId={ad.jobId} file={file} /> : <AdBody text={ad.description} />}
  </>;
}
