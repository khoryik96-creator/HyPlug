// What one kind of the Waiting list is narrowed to, with how many there are of
// each: contacts by their bucket; companies (1.271.0) by the category they go
// into HyPlug with, and those without a LinkedIn page.
import type { Schemas } from "../../api/client";
import { useFieldSettings } from "../useFieldSettings";
import { BUCKET, BUCKETS } from "./buckets";
import { NO_CATEGORY } from "./companyCategories";
import type { Narrow, WaitingFilter } from "./waitingQuery";

type List = Schemas["JobadderWaitingList"];
interface Chip { id: string; label: string; count: number | undefined; on: boolean; hint?: string | undefined; onPick: () => void }

function Chips({ label, chips }: { label: string; chips: Chip[] }) {
  return (
    <div className="jobadder-waiting-buckets" role="group" aria-label={label}>
      {chips.map((c) => (
        <button key={c.id} type="button" aria-pressed={c.on} title={c.hint} onClick={c.onPick}>
          {c.label} <span className="count-chip">{c.count ?? "…"}</span>
        </button>
      ))}
    </div>
  );
}

interface Props { list: List | undefined; all: number; narrow: Narrow; onNarrow: (narrow: Narrow) => void }

export function ContactBuckets({ list, all, narrow, onNarrow }: Props) {
  const filters: { id: WaitingFilter; label: string; count: number | undefined }[] = [
    { id: "", label: "All", count: all },
    ...BUCKETS.map((b) => ({ id: b, label: BUCKET[b].label, count: list?.buckets[b] })),
    { id: "unsorted", label: "Not sorted yet", count: list?.buckets.unsorted },
  ];
  return <Chips label="Contacts by bucket" chips={filters.map((f) => ({
    ...f, id: f.id || "all", on: (narrow.bucket ?? "") === f.id, hint: f.id && f.id !== "unsorted" ? BUCKET[f.id].hint : undefined,
    onPick: () => { onNarrow(f.id ? { bucket: f.id } : {}); },
  }))} />;
}

/** Each counts what choosing it would show, beside the other filter chosen. Only the categories some go in with are shown (and the one chosen, once its last has gone live). */
export function CompanyFilters({ list, all, narrow, onNarrow }: Props) {
  const fs = useFieldSettings();
  const of = list?.companies;
  const { category, linkedin } = narrow;
  const counted = of?.categories ?? [];
  const shown = category && !counted.some((c) => c.category === category) ? [...counted, { category, count: 0 }] : counted;
  const page = linkedin ? { linkedin } : {};
  return (
    <>
      <Chips label="Companies by category" chips={[
        { id: "all", label: "All", count: linkedin && of ? counted.reduce((n, c) => n + c.count, 0) : all, on: !category, onPick: () => { onNarrow(page); } },
        ...shown.map((c) => ({
          id: c.category, label: c.category === NO_CATEGORY ? "No category" : fs.label("company_category", c.category), count: c.count, on: category === c.category,
          hint: c.category === NO_CATEGORY ? "Nothing in JobAdder says they are a client: they go in without a category" : "What they go into HyPlug with, read from their status, client fields or signed terms in JobAdder",
          onPick: () => { onNarrow({ category: c.category, ...page }); },
        })),
      ]} />
      {of && (of.noLinkedin > 0 || linkedin) && (
        <Chips label="Companies by LinkedIn page" chips={[{
          id: "linkedin", label: "No LinkedIn page", count: of.noLinkedin, on: linkedin !== undefined,
          onPick: () => { onNarrow({ ...(category ? { category } : {}), ...(linkedin ? {} : { linkedin: "none" }) }); },
        }]} />
      )}
    </>
  );
}
