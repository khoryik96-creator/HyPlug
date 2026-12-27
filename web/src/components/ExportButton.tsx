// "Export" on a list or report: what it shows, as an Excel workbook or a
// CSV. The API builds the file (with only what the user may see) and logs it.
import { useEffect, useRef, useState } from "react";

import { DownloadIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";

export type ExportFormat = "xlsx" | "csv";

/** An export under way, and why the last one failed (null: it did not): for the button here, or a menu's own items. */
export function useExport(run: (format: ExportFormat) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const go = (format: ExportFormat) => {
    setBusy(true);
    setError(null);
    run(format).catch(setError).finally(() => { setBusy(false); });
  };
  return { go, busy, error };
}

export function ExportButton({ run, what, icon = false }: {
  run: (format: ExportFormat) => Promise<void>; what: string;
  /** Its icon alone, among a list's view tools. */
  icon?: boolean;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const { go: start, busy, error } = useExport(run);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    document.addEventListener("click", close);
    return () => { document.removeEventListener("click", close); };
  }, []);
  const go = (format: ExportFormat) => {
    if (menu.current) menu.current.open = false;
    start(format);
  };
  return (
    <span className="export">
      <details ref={menu} className="export-menu">
        <summary className={icon ? "tool-btn" : "search-pill"} aria-label={`Export ${what}`} title={`Export ${what} to Excel or CSV`}>
          <DownloadIcon />{!icon && <> {busy ? "Exporting…" : "Export"}</>}
        </summary>
        <div className="export-options" role="menu" aria-label="Export format">
          <button type="button" role="menuitem" disabled={busy} onClick={() => { go("xlsx"); }}>Excel (.xlsx)</button>
          <button type="button" role="menuitem" disabled={busy} onClick={() => { go("csv"); }}>CSV</button>
        </div>
      </details>
      {icon && busy && <span className="visually-hidden" role="status">Exporting…</span>}
      {error !== null && <ErrorMessage error={error} />}
    </span>
  );
}
