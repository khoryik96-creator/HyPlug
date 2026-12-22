// The client's shortlist page (no sign-in): the candidates a recruiter chose,
// each with their CV, to approve or reject with a comment, or ask about
// first; an answer can be changed for 30 minutes. It says how to reach the
// recruiter. Lives at /shortlist/<token>.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "../components/ErrorMessage";
import { PdfFrame } from "../components/PdfFrame";
import { ClientDecide, type Decision } from "../components/shortlists/ClientDecide";

type Page = Schemas["PublicClientShortlist"];
type Item = Schemas["PublicShortlistCandidate"];

const ROUTE = /^\/shortlist\/([A-Za-z0-9_-]{43})\/?$/;

/** The token of a shortlist page address (/shortlist/<token>, or #/shortlist/<token>). */
export function shortlistRoute(loc: Pick<Location, "pathname" | "hash">): string | null {
  return ROUTE.exec(loc.hash.replace(/^#/, ""))?.[1] ?? ROUTE.exec(loc.pathname)?.[1] ?? null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** A CV as the client gets it: its bytes and their page-local address, the name to save it as, and whether it is a PDF. */
export type CvCopy = { url: string; blob: Blob; fileName: string; pdf: boolean };

/** Fetches a candidate's CV (named by the label, never the candidate). */
export async function fetchCv(token: string, item: Item): Promise<CvCopy> {
  const res = await fetch(`/v1/public/client-shortlists/${token}/candidates/${item.id}/cv`);
  if (!res.ok) {
    throw new Error(res.status === 409 ? "This link no longer works." : res.status === 404 ? "This CV is no longer available. Ask the recruiter for it."
      : "The CV could not be opened. Try again in a moment.");
  }
  const named = /filename\*=utf-8''([^;]+)|filename="?([^";]+)"?/i.exec(res.headers.get("Content-Disposition") ?? "");
  const fileName = named ? decodeURIComponent(named[1] ?? named[2] ?? "") : (item.cvFileName ?? `${item.label} CV.pdf`);
  const pdf = fileName.toLowerCase().endsWith(".pdf");
  const blob = new Blob([await res.arrayBuffer()], { type: pdf ? "application/pdf" : "application/octet-stream" });
  return { url: URL.createObjectURL(blob), blob, fileName, pdf };
}

/** Whether this browser shows a PDF inside the page. Phones do not (Android shows "content is blocked", an
 * iPhone only the first page): there the CV opens in a tab of its own, in the phone's own viewer. */
export function showsPdfInPage(): boolean {
  const viewer = (navigator as { pdfViewerEnabled?: boolean }).pdfViewerEnabled; // not every browser says
  if (viewer === false) return false;
  return !(typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches);
}

function save(cv: CvCopy) {
  const a = document.createElement("a");
  a.href = cv.url;
  a.download = cv.fileName;
  a.click();
}

export function ClientShortlistPage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const key = ["public-shortlist", token];
  const page = useQuery({
    queryKey: key,
    queryFn: async () => unwrap(await api.GET("/v1/public/client-shortlists/{shortlistToken}", { params: { path: { shortlistToken: token } } })),
  });
  const path = (id: string) => ({ params: { path: { shortlistToken: token, shortlistCandidateId: id } } });
  const done = { onSuccess: (p: Page) => { queryClient.setQueryData(key, p); }, onError: async () => { await queryClient.invalidateQueries({ queryKey: key }); } };
  const answer = useMutation({
    mutationFn: async (a: { id: string; decision: Decision; comment: string }) =>
      unwrap(await api.POST("/v1/public/client-shortlists/{shortlistToken}/candidates/{shortlistCandidateId}/answer", {
        ...path(a.id), body: { decision: a.decision, ...(a.comment.trim() ? { comment: a.comment } : {}) },
      })),
    ...done,
  });
  // "Change my answer": taken back, to answer again.
  const takeBack = useMutation({
    mutationFn: async (id: string) => unwrap(await api.DELETE("/v1/public/client-shortlists/{shortlistToken}/candidates/{shortlistCandidateId}/answer", path(id))),
    ...done,
  });
  const p = page.data;
  return (
    <div className="booking-page shortlist-page">
      <main className="booking-card shortlist-card">
        {!p ? (page.error ? <ErrorMessage error={page.error} /> : <p className="muted">Loading…</p>) : (
          <Shortlist p={p} token={token} busy={answer.isPending || takeBack.isPending} error={answer.error ?? takeBack.error}
            onAnswer={(id, decision, comment) => { takeBack.reset(); answer.mutate({ id, decision, comment }); }}
            onTakeBack={(id) => { answer.reset(); takeBack.mutate(id); }} />
        )}
      </main>
    </div>
  );
}

/** How to reach the recruiter who sent the link: email and phone (tapped on a phone, it rings). */
function Contact({ p }: { p: Page }) {
  if (!p.recruiterEmail && !p.recruiterPhone) return null;
  return (
    <p className="shortlist-contact">
      <span className="muted">Your contact: </span><strong>{p.recruiterName ?? p.agencyName}</strong>
      {p.recruiterEmail && <> · <a href={`mailto:${p.recruiterEmail}`}>{p.recruiterEmail}</a></>}
      {p.recruiterPhone && <> · <a href={`tel:${p.recruiterPhone.replace(/[^\d+]/g, "")}`}>{p.recruiterPhone}</a></>}
    </p>
  );
}

type Answering = { busy: boolean; onAnswer: (id: string, decision: Decision, comment: string) => void; onTakeBack: (id: string) => void };

function Shortlist({ p, token, error, ...answering }: { p: Page; token: string; error: Error | null } & Answering) {
  const who = p.recruiterName ?? p.agencyName;
  const answered = p.candidates.filter((c) => c.decision === "approved" || c.decision === "rejected").length;
  return (
    <>
      <p className="booking-company">{p.agencyName}</p>
      <h1>Shortlist: {p.jobTitle}</h1>
      {p.status === "open" && (
        <p className="muted">
          From {who} · {p.candidates.length} candidate{p.candidates.length === 1 ? "" : "s"} · open until {day(p.expiresAt)}
        </p>
      )}
      <Contact p={p} />
      {p.status === "revoked" && <p className="booking-note">This link was withdrawn. Ask {who} for a new one if you still need it.</p>}
      {p.status === "expired" && <p className="booking-note">This link has expired. Ask {who} for a new one.</p>}
      {p.status === "open" && (
        <>
          {p.message && <blockquote className="shortlist-message">{p.message}</blockquote>}
          <p className="shortlist-howto">
            Open each CV, then approve the candidates you would like to interview or reject the others. Not sure yet? Ask {who} a question first.
            A comment helps {who} (optional). Each answer goes to {who} at once, and you can change it for 30 minutes.
            {" "}<span className="muted">{answered} of {p.candidates.length} answered.</span>
          </p>
          <ErrorMessage error={error} />
          <ol className="shortlist-list">
            {p.candidates.map((c, i) => <Candidate key={c.id} c={c} n={i + 1} token={token} who={who} {...answering} />)}
          </ol>
          {p.candidates.length === 0 && <p className="booking-note">There is no one on this shortlist any more.</p>}
        </>
      )}
    </>
  );
}

function Candidate({ c, n, token, who, ...answering }: { c: Item; n: number; token: string; who: string } & Answering) {
  const [shown, setShown] = useState(false);
  // A PDF shows on the page (on a phone, in a tab of its own); a Word file downloads.
  const cv = useMutation({
    mutationFn: async (tab: Window | null) => ({ copy: await fetchCv(token, c), tab }),
    onSuccess: ({ copy, tab }) => {
      if (copy.pdf && tab) tab.location.href = copy.url;
      else if (copy.pdf && showsPdfInPage()) setShown(true);
      else { tab?.close(); save(copy); }
    },
    onError: (_e, tab) => { tab?.close(); },
  });
  const opens = c.cvFileName?.toLowerCase().endsWith(".pdf") ?? false; // a file of another kind only downloads
  const view = () => {
    if (!opens) { cv.mutate(null); return; }
    if (showsPdfInPage()) { if (cv.data?.copy.pdf) setShown(true); else cv.mutate(null); return; }
    // Opened now, while it is the click's: a tab opened once the CV has come would be blocked as a pop-up.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    if (cv.data?.copy.pdf && tab) tab.location.href = cv.data.copy.url;
    else cv.mutate(tab);
  };
  useEffect(() => () => { if (cv.data) URL.revokeObjectURL(cv.data.copy.url); }, [cv.data]);
  const copy = shown ? cv.data?.copy : undefined;
  return (
    <li className={`shortlist-item${c.decision ? ` answered ${c.decision}` : ""}`} aria-label={c.label}>
      <div className="shortlist-item-head">
        <span className="shortlist-n" aria-hidden="true">{n}</span>
        <h2>{c.label}</h2>
        {c.blind && <span className="chip small" title="Names and contact details are left out">Blind CV</span>}
        <span className="shortlist-cv">
          {!c.cvFileName ? null : copy ? (
            <>
              <button type="button" onClick={() => { save(copy); }}>Download</button>
              <button type="button" onClick={() => { setShown(false); }}>Hide CV</button>
            </>
          ) : (
            <button type="button" disabled={cv.isPending} onClick={view}>
              {cv.isPending ? "Opening…" : opens ? "View CV" : "Download CV"}
            </button>
          )}
        </span>
      </div>
      {!c.cvFileName && <p className="shortlist-gone">This CV is no longer available. Ask {who} for it.</p>}
      {c.note && <p className="shortlist-note"><span className="muted small">{who}: </span>{c.note}</p>}
      <ErrorMessage error={cv.error} />
      {copy && <PdfFrame className="shortlist-frame" title={`CV of ${c.label}`} url={copy.url} file={copy.blob} />}
      <ClientDecide c={c} who={who} {...answering} />
    </li>
  );
}
