import { useCallback } from "react";

/** How long a file's address outlives the CV shown (ms): a window just opened with it is still reading it. */
const LET_GO_AFTER = 60_000;

/**
 * Gives a link (href) or a picture (src) the address of a file the page holds:
 * the ref to put on it. None while there is no file.
 */
export function useFileAddress(file: Blob | undefined, as: "href" | "src") {
  return useCallback((el: HTMLElement | null) => {
    if (!el || !file) return undefined;
    const address = URL.createObjectURL(file);
    el.setAttribute(as, address);
    return () => { setTimeout(() => { URL.revokeObjectURL(address); }, LET_GO_AFTER); };
  }, [file, as]);
}
