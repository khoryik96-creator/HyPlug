// The page shown, and behind it any page kept while its work goes on (a call
// recorded, read or sorted there): each in its own slot, so going back to a
// kept page finds it as it was left (see keptPages). The pages answer the
// companion's call shortcuts: the call screen in front records, and with
// none open the companion is told to open one first.
import { type ReactNode, Suspense, useEffect, useMemo } from "react";

import { answerCallShortcuts } from "./dictation/callShortcuts";
import { PageContext, showPage, useKeptPages } from "./keptPages";
import { PageErrorBoundary } from "./PageErrorBoundary";

/** shown: the key of the page on screen; render: a page by its key (its address). */
export function PageSlots({ shown, render }: { shown: string; render: (key: string) => ReactNode }) {
  const kept = useKeptPages();
  useEffect(answerCallShortcuts, []);
  const keys = [...kept.map((k) => k.key).filter((k) => k !== shown), shown];
  return keys.map((key) => <PageSlot key={key} pageKey={key} hidden={key !== shown}>{render(key)}</PageSlot>);
}

/** One page: shown, or kept hidden behind the one shown while its work goes on. */
function PageSlot({ pageKey, hidden, children }: { pageKey: string; hidden: boolean; children: ReactNode }) {
  const page = useMemo(() => ({ key: pageKey, hidden }), [pageKey, hidden]);
  useEffect(() => { if (!hidden) showPage(pageKey); }, [pageKey, hidden]); // looked at: no longer kept once its work is done
  return (
    <PageContext.Provider value={page}>
      <div className="page-slot" hidden={hidden}>
        <PageErrorBoundary>
          <Suspense fallback={<p className="muted page-loading">Loading…</p>}>{children}</Suspense>
        </PageErrorBoundary>
      </div>
    </PageContext.Provider>
  );
}
