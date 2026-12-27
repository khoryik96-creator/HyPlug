import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { localDay } from "../noteDates";
import { useTodayKinds } from "../today/useToday";
import { NUDGE_KINDS, nudgeKeys, nudgesOf, type Nudges, unseenIds } from "./nudgeRows";

const SEEN = "hyplug.bola.nudges.seen";
const MAX_SEEN = 200; // the latest keys only: older rows have long left the list
const FRESH_MS = 4 * 60_000; // coming back to the window reads the list again only once it is this old (it is read every 5 minutes)

function readSeen(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN) ?? "[]");
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : [];
  } catch { return []; }
}

/**
 * Bola's nudges (1.233.0), read from the Today list the dashboard shows (its
 * rows of the kinds nudged about alone, so a long list never hides them), for
 * those who may see it. Which were seen is
 * kept in this browser: a nudge only says what is on Today, so a nudge seen
 * on another device costs one more look, never a wrong action. Bola is on
 * every page, so it does not read the list again each time the window is
 * come back to, as the dashboard does.
 */
export function useBolaNudges(permissions: Permission[], enabled: boolean) {
  const may = enabled && permissions.includes("today:read");
  const list = useTodayKinds(NUDGE_KINDS, { enabled: may, staleTime: FRESH_MS });
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000, enabled: may });
  const [seen, setSeen] = useState(readSeen);
  const nudges: Nudges = may && list.data ? nudgesOf(list.data.items, localDay(0, new Date(), me.data?.timeZone)) : { follow: [], matches: [], again: [], pitch: [] };
  const markSeen = () => {
    const keys = nudgeKeys(nudges);
    if (keys.every((k) => seen.includes(k))) return;
    const next = [...keys, ...seen.filter((k) => !keys.includes(k))].slice(0, MAX_SEEN);
    setSeen(next);
    try { localStorage.setItem(SEEN, JSON.stringify(next)); } catch { /* seen until the page reloads */ }
  };
  const fresh = unseenIds(nudges, seen);
  return { nudges, unseen: fresh.length, fresh, markSeen, zone: me.data?.timeZone };
}
