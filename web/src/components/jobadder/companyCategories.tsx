// A waiting company's category (1.271.0): the one it goes into HyPlug with,
// in the words and colours of Settings › Company categories.
import { chipStyle, UNKNOWN_CATEGORY } from "../companyCategory";
import { useFieldSettings } from "../useFieldSettings";
import type { Categories } from "./waitingForm";

/** The list's name for a company that goes in without a category. */
export const NO_CATEGORY = "none";

/** The categories a company can be given here (HyPlug's own "Unknown" is having none), with the one it has if that is hidden now. */
export function useCategories(current?: string | null): Categories {
  const fs = useFieldSettings();
  return fs.options("company_category", current).filter((o) => o.key !== UNKNOWN_CATEGORY).map((o) => [o.key, o.label]);
}

export function CategoryChip({ category }: { category: string | null }) {
  const fs = useFieldSettings();
  if (!category) return <>—</>;
  return <span className="category-chip" style={chipStyle(fs.color("company_category", category))}>{fs.label("company_category", category)}</span>;
}
