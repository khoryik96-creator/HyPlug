// The paid AI for some of the archive's résumés (1.254.13): the words, sums
// and calls of the choice on the Archive CV check page (CvAiChoice). Reading
// the archive is free: HyPlug's rules read every résumé. The AI reads only
// as many as an owner or admin chooses, within a budget the server keeps.
import { api, type Schemas, unwrap } from "../../api/client";
import { aboutTokens, aiMoney, allTokens } from "../../pages/aiUsage/format";
import { cvCheckKey } from "./cvCheck";

export type CvAi = Schemas["JobadderCvAi"];

export const cvAiKey = [...cvCheckKey, "ai"] as const;

export async function getCvAi(): Promise<CvAi> {
  return unwrap(await api.GET("/v1/jobadder/cv-check/ai"));
}

/** The number typed, when it is one this can be started with; else null. */
export function chosenCvs(typed: string, ai: Pick<CvAi, "maxCvs">): number | null {
  const n = /^\d{1,6}$/.test(typed.trim()) ? Number(typed) : NaN;
  return n >= 1 && n <= ai.maxCvs ? n : null;
}

/** What it takes, before it starts: tokens, money when prices are set, what is left, and where it stops. */
export function costText(cvs: number, ai: CvAi): string {
  const tokens = cvs * ai.tokensPerCv;
  const price = ai.pricePerCv === null ? "" : ` (about ${aiMoney((cvs * Number(ai.pricePerCv)).toFixed(2), ai.currency)})`;
  return `About ${aboutTokens(tokens)} tokens${price}, of ${allTokens(ai.leftTokens)} left this month. It stops at ${allTokens(tokens + ai.spareTokens)}; the free rules read the rest.`;
}

/** Where what one résumé takes comes from. */
export function measuredText(ai: Pick<CvAi, "measured" | "tokensPerCv">): string {
  const each = `About ${aboutTokens(ai.tokensPerCv)} tokens a résumé`;
  return ai.measured === "company" ? `${each}: your company's own average.` : `${each}, worked out from how long they are.`;
}

/** How far the last budget is. */
export function budgetText(b: NonNullable<CvAi["budget"]>): string {
  const of = `The AI has read ${allTokens(b.read)} of the ${allTokens(b.cvs)} ${b.cvs === 1 ? "résumé" : "résumés"} chosen, using ${allTokens(b.usedTokens)} of ${allTokens(b.tokens)} tokens`;
  return b.waiting > 0 ? `${of}; ${allTokens(b.waiting)} waiting.` : `${of}.`;
}
