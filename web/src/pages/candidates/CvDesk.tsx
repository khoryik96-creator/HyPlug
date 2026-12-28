// The CV of the person open: the bar over it, and the CV with the words
// searched for marked on it. The zoom and which side is read (their own CV or
// the formatted one) are kept from person to person. The next person's CV is
// fetched ahead, so that Next shows it at once.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { Permission, Schemas } from "../../api/client";
import { cvFileQuery, cvListQuery } from "../../components/cvList";
import type { Marks } from "../../components/cvPages/CvPages";
import { widestZoom } from "../../components/cvPages/CvTools";
import { useMarkedPlaces } from "../../components/cvPages/useMarkedPlaces";
import { MarkingBar } from "../../components/cvMarking";
import { latestCv } from "../../components/CvPane";
import { ErrorMessage } from "../../components/ErrorMessage";
import { FormatHere } from "./FormatHere";
import { CvBar } from "./CvBar";
import { CvView } from "./CvView";
import { useCvFiles } from "./useCvFiles";

type Summary = Schemas["CandidateSummary"];

export function CvDesk({ candidate: c, marks, permissions, following, details, onDetails, mayClose }: {
  candidate: Summary;
  /** The words to mark, as a boolean search ("" for none). */
  marks: string;
  permissions: Permission[];
  /** Whose CV Next would open. */
  following: string | undefined;
  /** What is known of them is shown beside the CV. */
  details: boolean;
  onDetails: () => void;
  /** Whether a part of the page may close: asked when something typed there is not saved. */
  mayClose: (part: Element | null) => boolean;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const canRead = permissions.includes("documents:read");
  const files = useCvFiles(c.id, canRead);
  const { doc } = files;
  const file = useQuery(cvFileQuery(doc));
  const [zoom, setZoom] = useState<number | null>(null);
  const [most] = useState(widestZoom);
  // What is known of the file shown, once drawn; another file starts anew.
  const key = doc ? `${doc.id} ${doc.sha256} ${doc.updatedAt}` : "";
  const [drawn, setDrawn] = useState<Drawn>(NOTHING);
  const now = drawn.key === key ? drawn : NOTHING;
  const learn = (what: Partial<Drawn>) => { setDrawn((cur) => ({ ...(cur.key === key ? cur : NOTHING), ...what, key })); };
  const [textOf, setTextOf] = useState<string>();
  const asText = textOf === key && doc !== undefined;
  const [unmarked, setUnmarked] = useState<string>(); // whose CV is no longer marked, and with which words (Stop marking)
  const boolean = unmarked === `${c.id} ${marks}` ? "" : marks;
  const stopMarking = () => { setUnmarked(`${c.id} ${marks}`); setTextOf(undefined); }; // from its text too: the CV as it looks again
  const onPages = file.data?.type === "application/pdf" && !asText;
  const marked = useMarkedPlaces(key, onPages ? doc?.id : undefined, boolean);
  useNextCv(following, canRead && now.pages !== undefined);

  return (
    <>
      <CvBar files={{ ...files, choose: (side) => { if (mayClose(paper.current)) files.choose(side); } }} file={file.data} pages={now.pages} zoom={onPages ? now.zoom ?? null : null} onZoom={setZoom}
        text={asText} onText={file.data ? () => { setTextOf(asText ? undefined : key); } : undefined}
        details={details} onDetails={onDetails} />
      <div className="cvs-paper" ref={paper}>
        {!canRead ? <p className="cvs-says">Your role does not open CVs. Their details are beside.</p>
          : files.list.error && !files.list.data ? <div className="cvs-says"><ErrorMessage error={files.list.error} /></div>
          : !files.list.data ? <div className="cvs-blank" role="status" aria-busy="true"><span className="visually-hidden">Loading their CVs…</span></div>
          : !doc ? <NoCv key={c.id} c={c} formatted={files.side === "formatted"} any={files.sides.theirs.length + files.sides.formatted.length > 0} permissions={permissions} />
          : <>
            {files.side === "formatted" && <FormatHere key={c.id} candidate={c} permissions={permissions} have />}
            {onPages && marked.marks && (
              <MarkingBar {...marked.bar} says={says(marked.marks)} onStop={stopMarking}>
                {!marked.marks.written && <button type="button" className="link" onClick={() => { setTextOf(key); }}>Show its text, marked</button>}
              </MarkingBar>
            )}
            <CvView key={key} doc={doc} name={c.fullName} file={file} asText={asText} marks={boolean} onStopMarking={stopMarking}
              zoom={zoom} most={most} {...marked.pages} onPages={(pages) => { learn({ pages }); }} onZoom={(z) => { learn({ zoom: z }); }} />
          </>}
      </div>
    </>
  );
}

type Drawn = { key: string; pages?: number; zoom?: number };
const NOTHING: Drawn = { key: "" };

const says = ({ places, written }: Marks) => (!written ? "This CV is a picture: words cannot be marked on it."
  : places.length === 0 ? "The words searched for are not on these pages."
  : places.length === 1 ? "1 place" : `${String(places.length)} places`);

/** Nothing on the side shown: said, with what can be done about it. */
function NoCv({ c, formatted, any, permissions }: { c: Summary; formatted: boolean; any: boolean; permissions: Permission[] }) {
  if (formatted) return <FormatHere candidate={c} permissions={permissions} />;
  return (
    <div className="cvs-says">
      <p><strong>{any ? "Only a formatted CV is on file." : "No CV on file yet."}</strong></p>
      <p><a href={`#/candidates/${c.id}?tab=cv`}>Add their CV on their profile</a></p>
    </div>
  );
}

/** Fetches the CV Next would open, once the one shown is drawn: reading one is not logged as a view of anything. */
function useNextCv(candidateId: string | undefined, now: boolean) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!candidateId || !now) return undefined;
    const wanted = { still: true };
    void (async () => {
      const { queryKey, queryFn } = cvListQuery(candidateId);
      const list = await queryClient.query({ queryKey, queryFn, staleTime: 60_000 });
      const { enabled, ...file } = cvFileQuery(latestCv(list));
      if (wanted.still && enabled) await queryClient.query(file);
    })().catch(() => undefined); // only ahead of time: opened, it is asked for again
    return () => { wanted.still = false; };
  }, [candidateId, now, queryClient]);
}
