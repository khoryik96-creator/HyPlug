// Which of What's new someone has not seen yet, and marking it seen: the
// newest version seen is kept for each person on the server (their
// preferences), so closing the panel on one computer closes it on the others.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { preferencesKey } from "../candidateColumns";
import { compareVersions, unseenEntries, type WhatsNewEntry } from "./entries";

/** What's new in each version, newest first, as built into the app (docs/whats-new.md). */
export const WHATS_NEW: readonly WhatsNewEntry[] = __WHATS_NEW__;

type Preferences = Schemas["Preferences"];

/** The newer of what was seen and what is running. */
function newer(seen: string | undefined, running: string): string {
  return seen !== undefined && compareVersions(seen, running) > 0 ? seen : running;
}

export function useWhatsNew(entries: readonly WhatsNewEntry[], running: string) {
  const queryClient = useQueryClient();
  const prefs = useQuery({ queryKey: preferencesKey, queryFn: async () => unwrap(await api.GET("/v1/me/preferences")), staleTime: 60_000 });
  // undefined until known: nothing shows while the preferences load, or when they cannot.
  const seen = prefs.data ? (prefs.data.whatsNewSeen ?? null) : undefined;
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PUT("/v1/me/preferences", { body: { whatsNewSeen: running } })),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: preferencesKey });
      queryClient.setQueryData(preferencesKey, (old: Preferences | undefined) => old && { ...old, whatsNewSeen: newer(old.whatsNewSeen, running) });
    },
    // A save that failed (offline) leaves it closed in this tab; the next visit shows it again.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: preferencesKey }),
  });
  return {
    /** The entries to show, newest first: none until the preferences are known. */
    unseen: seen === undefined ? [] : unseenEntries(entries, seen, running),
    /** Marks everything up to the version running seen (never back to an older one). */
    markSeen: () => {
      if (seen !== undefined && (seen === null || compareVersions(running, seen) > 0)) save.mutate();
    },
  };
}
