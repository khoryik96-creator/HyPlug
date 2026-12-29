import type { Schemas } from "../api/client";
import { type Benefit, blankBenefit, blankStep, type Row, rowsFor, type Step, templateOf } from "./benefitRows";
import { useFieldSettings } from "./useFieldSettings";

/**
 * A client's benefits and its steps before an offer, as the agency's template
 * lists them: HyPlug's own list once that read was refused (a role without
 * settings:read) or failed. Null until both are known.
 */
export function useBenefitRows(data: Schemas["CompanyBenefits"] | undefined): { benefits: Row<Benefit>[]; steps: Row<Step>[] } | null {
  const fs = useFieldSettings();
  if (!data || !(fs.loaded || fs.failed)) return null;
  const template = (name: "company_benefits" | "pre_offer_process", had: { key: string; label: string }[]) =>
    (fs.loaded ? fs.list(name) : templateOf(fs.options(name), had));
  return {
    benefits: rowsFor(template("company_benefits", data.benefits), data.benefits, blankBenefit),
    steps: rowsFor(template("pre_offer_process", data.preOffer), data.preOffer, blankStep),
  };
}
