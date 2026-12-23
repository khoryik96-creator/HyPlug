import type { Schemas } from "../api/client";
import { rangeText, salaryText } from "./candidateLook";

/**
 * Recorded values (an update call's: only those given on it) stay with their call even after the profile salary is edited. Written as the
 * salary is everywhere else (1.133.6): "RM 9,400 / month", the breakdown written one way when known.
 */
export function ScreeningSalarySnapshot({ value }: { value: Schemas["ScreeningSalarySnapshot"] }) {
  const current = value.currentSalary, expected = value.expectedSalary;
  const breakdown = current?.breakdown ?? current?.description;
  return <div className="call-salary"><dl>
    {current && <><dt>Current salary</dt><dd>{salaryText(current).join(" ")}</dd>{breakdown && <><dt>Current breakdown</dt><dd className="pre">{breakdown}</dd></>}</>}
    {expected && <><dt>Expected salary</dt><dd>{rangeText(expected).join(" ")}</dd>{expected.description && <><dt>Expected salary notes</dt><dd className="pre">{expected.description}</dd></>}</>}
    {value.salaryNotes && <><dt>Salary notes</dt><dd className="pre">{value.salaryNotes}</dd></>}
  </dl></div>;
}
