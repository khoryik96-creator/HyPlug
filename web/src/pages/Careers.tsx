import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { adPreview, countryWords } from "../careersAd";
import type { CareersRoute } from "../careersRoute";
import { BriefcaseIcon, BuildingIcon, MapPinIcon } from "../components/ActionIcons";
import { ErrorMessage } from "../components/ErrorMessage";
import { timeAgo, WORK_ARRANGEMENT, WORK_TYPE } from "../labels";
import { AdPage } from "./CareersAd";
import "./careers-page.css";

type Ad = Schemas["PublicJobAd"];

/** Where the job is, shortly: the town, or the country when no town is given. */
const placeOf = (ad: Ad) => ad.location || (ad.country ? countryWords(ad.country) : null);
/** An ad published in the last week shows "New". */
const isNew = (ad: Ad, now = Date.now()) => now - new Date(ad.publishedAt).getTime() < 7 * 86_400_000;

/**
 * A company's public careers page (signed out): its open ads as cards, one ad
 * in boxes with the apply form (1.110.0). Reached at /careers/<address>[/<ad>]
 * (or the #/ form); a ?via=<board> is kept while browsing and sent with the
 * application.
 */
export function Careers({ route, pathStyle }: { route: CareersRoute; pathStyle: boolean }) {
  const { slug, adId, via } = route;
  const at = (address: string, ad?: string) =>
    `${pathStyle ? "" : "#"}/careers/${address}${ad ? `/${ad}` : ""}${via ? `?via=${encodeURIComponent(via)}` : ""}`;
  // The page's address now (1.182.1): links never put an address it had back in the bar.
  const href = (ad?: string) => at(page.data?.slug ?? slug, ad);
  const page = useQuery({
    queryKey: ["careers", slug],
    queryFn: async () => unwrap(await api.GET("/v1/public/careers/{slug}", { params: { path: { slug } } })),
  });
  const ad = adId ? page.data?.ads.find((a) => a.id === adId) : undefined;
  const company = page.data?.companyName;
  // Opened at an address the page had before (1.181.0): the address bar shows the one it has now.
  const now = page.data?.slug;
  useEffect(() => {
    if (now && now !== slug) window.history.replaceState(window.history.state, "", at(now, adId));
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the page says where it is now
  // The browser tab says whose careers page it is (an ad's page names the ad: AdPage), never just HyPlug (1.181.0),
  // also for a job no longer open and while a job's page loads (1.182.2).
  const adShown = Boolean(ad);
  useEffect(() => {
    if (adShown) return undefined;
    const before = document.title;
    document.title = company ? `Careers · ${company}` : "Careers";
    return () => { document.title = before; };
  }, [adShown, company]);
  return (
    <div className="careers-page">
      <header className="careers-brand">
        <div className="careers-in wide">
          <h1>{page.data ? <a href={href()}>{page.data.companyName}</a> : "Careers"}</h1>
          {page.data && <span>Careers</span>}
        </div>
      </header>
      <main>
        {page.error ? <div className="careers-in wide"><ErrorMessage error={page.error} /></div>
          : !page.data ? <div className="careers-in wide"><p className="muted">Loading…</p></div>
          : adId ? (ad ? <AdPage slug={slug} ad={ad} company={page.data.companyName} via={via} back={href()} />
            : <div className="careers-in"><p className="careers-card">This job is no longer open. <a href={href()}>See open jobs</a></p></div>)
          : <JobList ads={page.data.ads} href={href} />}
      </main>
    </div>
  );
}

/** The job's place, type and way of working as small chips (and its pay, when the ad shows it). */
function AdChips({ ad }: { ad: Ad }) {
  const place = placeOf(ad);
  return (
    <ul className="careers-chips" aria-label="About the job">
      {place && <li className="careers-chip"><MapPinIcon />{place}</li>}
      {ad.workType && <li className="careers-chip"><BriefcaseIcon />{WORK_TYPE[ad.workType]}</li>}
      {ad.workArrangement && <li className="careers-chip"><BuildingIcon />{WORK_ARRANGEMENT[ad.workArrangement]}</li>}
      {ad.salaryText && <li className="careers-chip">{ad.salaryText}</li>}
    </ul>
  );
}

function JobList({ ads, href }: { ads: Ad[]; href: (ad?: string) => string }) {
  const [words, setWords] = useState("");
  const [place, setPlace] = useState("");
  const [type, setType] = useState("");
  if (ads.length === 0) {
    return <div className="careers-in wide"><p className="careers-card">There are no open jobs right now. Please check back later.</p></div>;
  }
  const places = [...new Set(ads.map(placeOf).filter((p): p is string => Boolean(p)))].sort();
  const types = [...new Set(ads.map((a) => a.workType).filter((t): t is NonNullable<Ad["workType"]> => Boolean(t)))];
  // A filter counts only while it is on screen: when the list changes under
  // it (a job closes), a choice no longer offered stops hiding jobs.
  const placeOn = places.length > 1 && places.includes(place) ? place : "";
  const typeOn = types.length > 1 && types.some((t) => t === type) ? type : "";
  const wanted = ads.length > 1 ? words.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const shown = ads.filter((a) => {
    if (placeOn && placeOf(a) !== placeOn) return false;
    if (typeOn && a.workType !== typeOn) return false;
    const text = [a.title, a.location, a.country && countryWords(a.country), a.workType && WORK_TYPE[a.workType],
      a.workArrangement && WORK_ARRANGEMENT[a.workArrangement], a.description].join(" ").toLowerCase();
    return wanted.every((w) => text.includes(w));
  });
  return (
    <div className="careers-in wide careers-list">
      <h2>{ads.length === 1 ? "1 open job" : `${String(ads.length)} open jobs`}</h2>
      {ads.length > 1 && (
        <div className="careers-filters">
          <input type="search" aria-label="Search jobs" placeholder="Search jobs, skills or places" value={words} onChange={(e) => { setWords(e.target.value); }} />
          {places.length > 1 && (
            <select aria-label="Place" value={placeOn} onChange={(e) => { setPlace(e.target.value); }}>
              <option value="">All places</option>
              {places.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
          {types.length > 1 && (
            <select aria-label="Type" value={typeOn} onChange={(e) => { setType(e.target.value); }}>
              <option value="">All types</option>
              {types.map((t) => <option key={t} value={t}>{WORK_TYPE[t]}</option>)}
            </select>
          )}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="careers-card">
          No job matches.{" "}
          <button type="button" className="link" onClick={() => { setWords(""); setPlace(""); setType(""); }}>Show all jobs</button>
        </p>
      ) : (
        <ul className="careers-jobs">
          {shown.map((a) => (
            <li key={a.id} className="careers-card careers-job">
              <h3><a href={href(a.id)}>{a.title}</a>{isNew(a) && <span className="careers-new">New</span>}</h3>
              <AdChips ad={a} />
              <p className="careers-preview">{adPreview(a.description)}</p>
              <div className="careers-job-foot">
                <span>Posted {timeAgo(a.publishedAt)}</span>
                <span className="careers-view" aria-hidden="true">View and apply →</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
