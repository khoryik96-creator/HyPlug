import { useEffect, useState } from "react";

import type { Company } from "../api/client";
import { dropHashParam, hashParam } from "../hashQuery";
import { IconButton, PlusIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";
import { JobForm } from "./JobForm";
import { JobTable } from "./JobTable";
import { useJobsOf } from "./ofCompany";

/** A company's jobs, with "Add job" already set to this company; the companies list's "Create job" opens it (?tab=jobs&add=job). */
export function CompanyJobs({ company, canCreate }: { company: Company; canCreate: boolean }) {
  const [adding, setAdding] = useState(() => canCreate && hashParam("add") === "job");
  useEffect(() => { dropHashParam("add"); }, []); // asked once: not again on a reload
  const list = useJobsOf(company.id);
  return (
    <section className="panel" aria-label="Jobs">
      <div className="row spread">
        <h3>Jobs</h3>
        {canCreate && !adding && <IconButton label="Add job" icon={<PlusIcon />} className="icon-outline" onClick={() => { setAdding(true); }} />}
      </div>
      {adding && (
        <JobForm job={null} company={{ id: company.id, name: company.name }} onDone={() => { setAdding(false); }}
          onSaved={(j) => { window.location.hash = `#/jobs/${j.id}`; }} />
      )}
      <ErrorMessage error={list.error} />
      {list.data && <JobTable jobs={list.data} empty="No jobs for this company yet." />}
    </section>
  );
}
