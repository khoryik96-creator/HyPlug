// A notice across the app once the company has used this month's whole AI
// limit, today's limit, or a feature's own monthly limit: everyone knows why
// CV reading, fit scores, formatting, the assistant and the other AI
// features stopped (they refuse, nothing waits), which limit it is, and until
// when. Those who may see the company's AI use get a link to it. Closing it
// hides it until another limit is reached, in this session.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { FEATURE } from "../pages/aiUsage/format";

export const aiUsageStatusKey = ["ai-usage-status"] as const;
const HIDDEN_KEY = "hiringplug.ai-limit-notice.hidden";

/** The month (its reset time) the person closed the notice for. */
function hiddenFor(): string {
  try { return sessionStorage.getItem(HIDDEN_KEY) ?? ""; } catch { return ""; }
}

/**
 * The day the limit starts again, e.g. "1 Dec": always the first of a month
 * in the agency's time, whatever the browser's zone (a zone is at most 14
 * hours off, so 14 hours later is in that month everywhere).
 */
export function resetDay(resetsAt: string): string {
  const later = new Date(Date.parse(resetsAt) + 14 * 3600_000);
  const first = new Date(Date.UTC(later.getUTCFullYear(), later.getUTCMonth(), 1));
  return first.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** "CV reading", "CV reading and Fit scores", "A, B and C". */
function featureList(features: Schemas["AiFeature"][]): string {
  const names = features.map((f) => FEATURE[f]);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;
}

/** Which limits are reached, as the closed notice remembers it: a new one shows again. */
function reachedKey(s: Schemas["AiUsageStatus"]): string {
  if (s.reached) return s.resetsAt;
  return [s.dailyReached ? `day:${s.dayResetsAt}` : "", ...s.featuresReached.map((f) => `${f}:${s.resetsAt}`)].join("|");
}

function Message({ s }: { s: Schemas["AiUsageStatus"] }) {
  const month = resetDay(s.resetsAt);
  if (s.reached) {
    return (
      <>
        <strong>This month&apos;s AI limit is reached: AI features are paused until {month}.</strong>{" "}
        Until then, CVs are read without the AI, and fit scores, CV formatting, the assistant and the other AI features are
        off: try them again from {month}.
      </>
    );
  }
  const features = s.featuresReached.length > 0 && (
    <>
      {featureList(s.featuresReached)} {s.featuresReached.length === 1 ? "has" : "have"} used {s.featuresReached.length === 1 ? "its" : "their"} own
      AI limit for this month: {s.featuresReached.length === 1 ? "it is" : "they are"} paused until {month}.
    </>
  );
  if (s.dailyReached) {
    return (
      <>
        <strong>Today&apos;s AI limit is reached: AI features are paused until tomorrow.</strong>{" "}
        Until then, CVs are read without the AI, and fit scores, CV formatting, the assistant and the other AI features are
        off.{features && <> {features}</>}
      </>
    );
  }
  return <><strong>{features}</strong> The other AI features carry on.</>;
}

export function AiLimitNotice({ permissions }: { permissions: Permission[] }) {
  const status = useQuery({
    queryKey: aiUsageStatusKey,
    queryFn: async () => {
      const s = unwrap(await api.GET("/v1/ai-usage/status"));
      // An API from before the day and feature limits (mid-update) sends no list.
      return { ...s, featuresReached: Array.isArray(s.featuresReached) ? s.featuresReached : [] };
    },
    refetchInterval: 60_000, // it goes by itself when a new month or day starts or the limit is raised
  });
  const [hidden, setHidden] = useState(hiddenFor);
  const s = status.data;
  if (!s || (!s.reached && !s.dailyReached && s.featuresReached.length === 0)) return null;
  const key = reachedKey(s);
  if (hidden && hidden === key) return null;
  const close = () => {
    setHidden(key);
    try { sessionStorage.setItem(HIDDEN_KEY, key); } catch { /* private window: closed for now only */ }
  };
  return (
    <div className="ai-notice ai-limit-notice" role="alert">
      <div>
        <Message s={s} />
        {permissions.includes("aiusage:read") && <> <a href="#/settings/ai-usage">See the company&apos;s AI use</a></>}
      </div>
      <button type="button" className="link" onClick={close} aria-label="Close the AI limit notice">Close</button>
    </div>
  );
}
