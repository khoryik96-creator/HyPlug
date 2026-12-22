// The page shown, and behind it any page kept while its work goes on (a call
// recorded, read or sorted there): each in its own slot, so going back to a
// kept page finds it as it was left (see keptPages). The pages answer the
// companion's call shortcuts: the call screen in front records, and with
// none open the companion is told to open one first; its WhatsApp Web
// Import CV and Create job (1.117.0); and its side panel's Add to HyPlug on a
// LinkedIn profile (1.150.0).
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, Suspense, useEffect, useMemo, useRef } from "react";

import { answerCompanionFiles } from "./companionImports";
import { answerCallShortcuts } from "./dictation/callShortcuts";
import { PageContext, pageClosed, showPage, useKeptPages } from "./keptPages";
import { PageErrorBoundary } from "./PageErrorBoundary";
import { useTypedHold } from "./typedHold";

/** shown: the key of the page on screen; render: a page by its key (its address). */
export function PageSlots({ shown, render }: { shown: string; render: (key: string) => ReactNode }) {
  const kept = useKeptPages();
  const client = useQueryClient();
  useEffect(answerCallShortcuts, []);
  useEffect(() => answerCompanionFiles(client), [client]); // a file from a WhatsApp chat (1.117.0), a LinkedIn profile (1.150.0)
  const keys = [...kept.map((k) => k.key).filter((k) => k !== shown), shown];
  return keys.map((key) => <PageSlot key={key} pageKey={key} hidden={key !== shown}>{render(key)}</PageSlot>);
}

/** One page: shown, or kept hidden behind the one shown while its work goes on. */
function PageSlot({ pageKey, hidden, children }: { pageKey: string; hidden: boolean; children: ReactNode }) {
  const page = useMemo(() => ({ key: pageKey, hidden }), [pageKey, hidden]);
  useEffect(() => { if (!hidden) showPage(pageKey); }, [pageKey, hidden]); // looked at: no longer kept once its work is done
  useEffect(() => () => { pageClosed(pageKey); }, [pageKey]);
  const slot = useRef<HTMLDivElement>(null);
  useTypedHold(slot, pageKey, hidden); // typed into a form and not saved: kept too (1.125.0)
  return (
    <PageContext.Provider value={page}>
      <div className="page-slot" hidden={hidden} ref={slot}>
        <PageErrorBoundary>
          <Suspense fallback={<p className="muted page-loading">Loading…</p>}>{children}</Suspense>
        </PageErrorBoundary>
      </div>
    </PageContext.Provider>
  );
}
