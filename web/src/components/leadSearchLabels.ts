// Words for internet search of job ads (Settings › Integrations, Job leads,
// Lead finder): the providers a company can choose and what each costs.
import type { Schemas } from "../api/client";

export type SearchProvider = Schemas["LeadSearchProvider"];
export type SearchSettings = Schemas["LeadSearchSettings"];
export const leadSearchSettingsKey = ["lead-search-settings"] as const;

export const SEARCH_PROVIDER: Record<SearchProvider, string> = {
  off: "Off", free: "Free (your own leads)", tavily: "Tavily", brave: "Brave Search", serpapi: "SerpAPI", serper: "Serper",
};

/** What each choice does, and its free tier (as the providers offered it when this was written: check their sites). */
export const SEARCH_PROVIDER_HELP: Record<SearchProvider, string> = {
  off: "No internet search. Job leads and Lead finder use only the leads already in HyPlug.",
  free: "No key, no cost and no scraping: HyPlug looks only at the leads it has (sources, the LinkedIn companion, saved by hand). Searching the internet stays off.",
  tavily: "A search API made for AI tools. Its free plan gave about 1,000 searches a month.",
  brave: "Brave's own search index. It has a monthly free allowance; check Brave's API plans.",
  serpapi: "Google's results and Google Jobs (which names the employer). Its free plan gave about 100 searches a month.",
  serper: "Google's results, quick and low-cost. About 2,500 free searches when you sign up.",
};

export const SEARCH_APIS: SearchProvider[] = ["tavily", "brave", "serpapi", "serper"];
export const isSearchAPI = (p: SearchProvider | null | undefined) => p !== null && p !== undefined && SEARCH_APIS.includes(p);

/** "12 of 200 searches used this month". */
export function usedText(s: Pick<SearchSettings, "usedThisMonth" | "monthlyCap">): string {
  return `${String(s.usedThisMonth)} of ${String(s.monthlyCap)} searches used this month`;
}
