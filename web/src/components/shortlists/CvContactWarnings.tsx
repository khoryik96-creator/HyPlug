// CVs about to go to a client by email that show how to reach the candidate:
// said before they go, as on a client link, and never in the way.
import { useQueries } from "@tanstack/react-query";

import { api, unwrap } from "../../api/client";
import { clientCvsKey, contactWarning } from "./clientCvs";

export function CvContactWarnings({ cvs }: { cvs: { candidateId: string; documentId: string; who?: string }[] }) {
  const people = [...new Set(cvs.map((c) => c.candidateId))];
  const lists = useQueries({
    queries: people.map((candidateId) => ({
      queryKey: clientCvsKey(candidateId), staleTime: 60_000, retry: false, // not theirs to share: nothing to say
      queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/client-cvs", { params: { path: { candidateId } } })),
    })),
  });
  const said = cvs.flatMap((c) => {
    const cv = lists[people.indexOf(c.candidateId)]?.data?.items.find((x) => x.documentId === c.documentId);
    const warning = cv && contactWarning(cv); // "Shows their phone: …"
    return cv && warning ? [`${c.who ? `${c.who}'s CV` : cv.fileName} s${warning.slice(1)}`] : [];
  });
  if (said.length === 0) return null;
  return <ul className="client-cv-warnings" role="status" aria-label="Contact details on the CVs">{[...new Set(said)].map((w) => <li key={w}>{w}</li>)}</ul>;
}
