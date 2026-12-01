// Whether a part of a page sits in a section tab not shown now: SectionTabs
// keeps a tab visited once mounted, hidden, so its forms and drafts survive.
import { createContext, useContext } from "react";

export const TabHiddenContext = createContext(false);

/** In a section tab behind the one shown (or inside one, however deep). */
export function useTabHidden(): boolean {
  return useContext(TabHiddenContext);
}
