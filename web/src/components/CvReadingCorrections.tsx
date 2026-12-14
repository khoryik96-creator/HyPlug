// Settings › System, for owners and admins (1.183.0): "CV readings
// corrected". Each time someone changed a detail a CV reading gave, unticked
// one in Review details, picked the other reading of a detail read two ways,
// or flagged a CV as read wrong: counted per detail and per reader version,
// and the newest listed, each linking to its CV. Values are never kept.
// Since 1.194.0 the CV reader learns from them (every company's on the
// server): one line says whether CVs are read with what it learned, and how
// many AI double-checks that saved this company.
import { useQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { formatDay, formatWhen } from "../labels";
import { ErrorMessage } from "./ErrorMessage";

/** The details Review details offers, in its words. */
export const CV_FIELD_LABELS: Record<Schemas["CvReadField"], string> = {
  name: "Name",
  email: "Email",
  phone: "Phone",
  linkedinUrl: "LinkedIn profile",
  location: "Location",
  nationality: "Nationality",
  residenceCountry: "Country of residence",
  industry: "Industry",
  noticePeriod: "Notice period",
  currentTitle: "Current title",
  currentCompany: "Current company",
};

const KIND_LABELS: Record<Schemas["CvReadingCorrectionKind"], string> = {
  corrected: "Changed on the profile",
  unticked: "Unticked in Review details",
  other_reading: "The other reading used",
  read_wrong: "Flagged as read wrong",
};

/** A reader version (rules@16+ai-history+ai-contacts), able to wrap before each "+" on a phone. */
function Reader({ name }: { name: string }) {
  return <code>{name.split("+").map((part, i) => <Fragment key={i}>{i > 0 && <><wbr />+</>}{part}</Fragment>)}</code>;
}

/** "1 correction", "260 corrections". */
const corrections = (n: number) => `${String(n)} correction${n === 1 ? "" : "s"}`;

/** One plain line on what the CV reader learned from corrections, and what it saved. */
export function learnedLine(l: Schemas["CvReaderStatus"]): string {
  const saved = l.aiChecksSaved > 0
    ? ` ${String(l.aiChecksSaved)} AI double-check${l.aiChecksSaved === 1 ? "" : "s"} of a name, email or phone saved here.`
    : "";
  if (!l.version || !l.trainedAt) {
    return `The CV reader starts learning from corrections once the server has ${String(l.minimum)} (every company's; where details sit in a CV, never the values).${saved}`;
  }
  const learned = `learned from ${corrections(l.corrections)} on ${formatDay(l.trainedAt.slice(0, 10))} (${l.version})`;
  if (l.active) return `CVs are read with what the reader ${learned}.${saved}`;
  const why = l.corrections < l.minimum ? `it needs ${corrections(l.minimum)}` : "it did not read CVs better than the fixed rules";
  return `What the reader ${learned} is not used yet: ${why}.${saved}`;
}

/** How many of the newest are listed until "Show all". */
const FIRST = 20;

export function CvReadingCorrections() {
  const list = useQuery({
    queryKey: ["cv-reading-corrections"],
    queryFn: async () => unwrap(await api.GET("/v1/cv-reading-corrections")),
  });
  const [all, setAll] = useState(false);
  const data = list.data;
  const shown = data ? (all ? data.items : data.items.slice(0, FIRST)) : [];
  return (
    <section className="panel cv-corrections" aria-label="CV readings corrected">
      <h3>CV readings corrected</h3>
      <p className="muted small">
        Each time someone changes a detail a CV reading gave, unticks one in Review details, uses the other reading of a detail read two
        ways, or flags a CV as read wrong. Only the detail, the CV, who and when are kept, never the values. To check a new CV reader on
        these CVs, run <code>hp cv-recheck</code> on the server.
      </p>
      <ErrorMessage error={list.error} />
      {data?.learned && <p className="small cv-learned">{learnedLine(data.learned)}</p>}
      {data && data.total === 0 && <p className="muted">No CV readings corrected yet.</p>}
      {data && data.total > 0 && (
        <>
          <div className="cv-corrections-counts">
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Corrected by detail">
              <table>
                <thead><tr><th>Detail</th><th>Changed</th><th>Unticked</th><th>Other reading used</th></tr></thead>
                <tbody>
                  {data.byField.map((f) => (
                    <tr key={f.field}><td>{CV_FIELD_LABELS[f.field]}</td><td>{f.corrected}</td><td>{f.unticked}</td><td>{f.otherReading}</td></tr>
                  ))}
                  {data.byField.length === 0 && <tr><td colSpan={4} className="muted">Only flags so far.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Corrected by reader version">
              <table>
                <thead><tr><th>Reader version</th><th>Details corrected</th><th>Flagged as read wrong</th><th>CVs</th></tr></thead>
                <tbody>
                  {data.byReader.map((r) => (
                    <tr key={r.reader}><td><Reader name={r.reader} /></td><td>{r.corrected}</td><td>{r.readWrong}</td><td>{r.cvs}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <h4>Newest</h4>
          <ul className="cv-corrections-list">
            {shown.map((c) => (
              <li key={c.id}>
                <a href={`#/candidates/${c.candidateId}?tab=cv&doc=${c.documentId}`}>{c.candidateName ?? "A candidate in the Bin"} · {c.fileName}</a>
                <span>{c.field ? `${CV_FIELD_LABELS[c.field]}: ` : ""}{KIND_LABELS[c.kind]}</span>
                <span className="muted small">{formatWhen(c.at)}{c.byName ? ` · ${c.byName}` : ""} · <Reader name={c.reader} /></span>
              </li>
            ))}
          </ul>
          {!all && data.items.length > FIRST && (
            <button type="button" className="doc-btn" onClick={() => { setAll(true); }}>Show all {data.items.length}</button>
          )}
          {data.total > data.items.length && <p className="muted small">The newest {data.items.length} of {data.total} are listed.</p>}
        </>
      )}
    </section>
  );
}
