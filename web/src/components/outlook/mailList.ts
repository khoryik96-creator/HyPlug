// The mail on screen: a folder, a thread, a profile's mail or a search.
//
// A search is asked twice at once. HyPlug's own copy answers in a moment
// (quick), so the best emails of the last months are there while Outlook, which
// searches every email's text, takes its few seconds; its answer then takes
// their place. Meanwhile the folders and the search box stay where they are.
import { type QueryClient, useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { mailChecking } from "./inboxRefresh";

type Page = Schemas["OutlookMailPage"];
type Asked = { folder?: string; search?: string; conversation?: string; candidateId?: string; contactId?: string; offset: number };

/** Let go (signal) when another is asked for: Outlook answers two requests at once for a mailbox, and a new search would wait behind the old one. */
const ask = async (query: Asked & { quick?: boolean }, signal: AbortSignal) => unwrap(await api.GET("/v1/outlook/mail", { params: { query }, signal }));

export function useMailList(asked: Asked) {
  const searching = !!asked.search && !asked.offset && !asked.conversation && !asked.candidateId && !asked.contactId;
  const whole = useQuery({
    queryKey: ["outlook", "list", asked],
    queryFn: ({ signal }: { signal: AbortSignal }) => ask(asked, signal),
    // The mailbox as it was, without its emails, while others are asked for.
    placeholderData: (before: Page | undefined) => before && { ...before, items: [], nextOffset: null, searchNote: null },
    // Every 2 seconds while new mail asked for is checked, then every 10 (Outlook's Inbox is checked every 20 or so).
    // A search is asked of Outlook itself, so it is asked again only once a minute, even while new mail is checked.
    refetchInterval: (q) => !q.state.data?.enabled ? false
      : asked.search ? 60_000 : mailChecking(q.state.data) ? 2000 : q.state.data.syncing ? 5000 : 10_000,
  });
  const waiting = whole.isPending || whole.isPlaceholderData;
  const quick = useQuery({
    queryKey: ["outlook", "list", { ...asked, quick: true }],
    queryFn: ({ signal }: { signal: AbortSignal }) => ask({ ...asked, quick: true }, signal),
    enabled: searching && waiting && !whole.error,
    gcTime: 0, // only until Outlook has answered
  });
  return {
    ...whole,
    // Should the whole search fail, what HyPlug's copy has stays (with the folders and the search box).
    data: waiting ? quick.data ?? whole.data : whole.data ?? quick.data,
    isPending: whole.isPending && !quick.data,
    /** What is on screen is not the answer yet: nothing, or HyPlug's copy alone while Outlook searches. */
    waiting,
  };
}

/** After a message was changed: the lists read again, but a search only when the change failed (it is already shown in it, and asks Outlook anew). */
export function refreshMailLists(client: QueryClient, failed: boolean) {
  return client.invalidateQueries({
    queryKey: ["outlook", "list"],
    predicate: (query) => failed || !(query.queryKey[2] as Asked | undefined)?.search,
  });
}
