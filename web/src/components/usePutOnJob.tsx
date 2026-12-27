// A job made from a lead whose company was pitched someone (1.281.0): they
// go on the job once it is added, unless unticked.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { applicationsKey, summaryKey } from "../api/keys";
import { addManyToJob } from "./addToJob";
import { useCan } from "./useCan";

type Person = { id: string; name: string };

/** The ticks for the form (null: nobody to put on), and what puts them on the job added. */
export function usePutOnJob(people: Person[] | undefined) {
  const queryClient = useQueryClient();
  const can = useCan("pipeline:update");
  const [left, setLeft] = useState<string[]>([]);
  const offered = can ? people ?? [] : [];
  const going = offered.filter((p) => !left.includes(p.id));
  const field = offered.length === 0 ? null : (
    <div className="full job-put-on" role="group" aria-label="Whom you pitched for it">
      {offered.map((p) => (
        <label key={p.id} className="check"><input type="checkbox" checked={!left.includes(p.id)}
          onChange={(e) => { setLeft(e.target.checked ? left.filter((id) => id !== p.id) : [...left, p.id]); }} /> Put {p.name} on it: you pitched them for this job</label>
      ))}
    </div>
  );
  /** The job is added already: failing here never adds it twice, it says whom to put on by hand. */
  const putOn = async (jobId: string) => {
    if (going.length === 0) return;
    try {
      await addManyToJob(jobId, going.map((p) => p.id));
    } catch {
      window.alert(`The job is added, but ${going.map((p) => p.name).join(", ")} could not be put on it. Add them on the job's page.`);
    }
    for (const queryKey of [applicationsKey, summaryKey]) void queryClient.invalidateQueries({ queryKey }); // the boards, and their own pages
  };
  return { field, putOn };
}
