// The lists' filter for whom nobody was in touch with for a while: no call,
// meeting, message or note, and no email, sent or received.
import { FilterSelect } from "./ListFilters";

const CHOICES: { days: number; label: string }[] = [
  { days: 30, label: "30 days" }, { days: 60, label: "60 days" }, { days: 90, label: "90 days" }, { days: 180, label: "6 months" }, { days: 365, label: "a year" },
];

/** "90 days", "6 months". */
export const quietFor = (days: number): string => CHOICES.find((c) => c.days === days)?.label ?? `${String(days)} days`;

export function QuietFilter({ label, value, onChange }: { label: string; value: number | null; onChange: (days: number | null) => void }) {
  return (
    <FilterSelect label={label} value={value === null ? "" : String(value)} onChange={(v) => { onChange(v === "" ? null : Number(v)); }}>
      <option value="">Any time</option>
      {CHOICES.map((c) => <option key={c.days} value={c.days}>{c.label}</option>)}
    </FilterSelect>
  );
}
