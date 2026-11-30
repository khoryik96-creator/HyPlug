// A candidate's source as a row of icons side by side, instead of a dropdown.
import { type ReactElement, useEffect, useId, useRef } from "react";

import { useFieldSettings } from "./useFieldSettings";

const svg = (path: ReactElement) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>
);

/** Icons for the sources that come with the app; a company's own get their initials. */
const ICONS: Record<string, ReactElement> = {
  jobstreet: <span className="source-badge" style={{ background: "#1c3f94" }}>JS</span>,
  linkedin: <span className="source-badge" style={{ background: "#0a66c2" }}>in</span>,
  referral: svg(<><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 2 6 5.5" /></>),
  careers_page: svg(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18" /></>),
  direct: svg(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>),
  other: svg(<><circle cx="6" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="18" cy="12" r="1.3" /></>),
};

function initials(label: string): string {
  return label.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
}

export function SourceIcon({ source, label }: { source: string; label: string }) {
  return ICONS[source] ?? <span className="source-badge" style={{ background: "#6b7280" }}>{initials(label)}</span>;
}

/** Pick one source; picking the chosen one again clears it. */
export function SourcePicker({ value, onChange, label = "Source", invalid = false }: { value: string; onChange: (v: string) => void; label?: string; invalid?: boolean }) {
  const fs = useFieldSettings();
  return (
    <div className="source-picker" role="group" aria-label={label} aria-invalid={invalid || undefined}>
      {fs.options("candidate_source", value || null).map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} title={o.label}
          onClick={() => { onChange(value === o.key ? "" : o.key); }}>
          <SourceIcon source={o.key} label={o.label} />
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** The keys that pick a source on Import: 1 to 9, then 0. */
export const SOURCE_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

/** Whether a key press is someone typing (in a box, a list or editable text), or is for a window open on top. */
function elsewhere(target: EventTarget | null, box: HTMLElement): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const dialog = target.closest('[role="dialog"], dialog');
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || (dialog !== null && !dialog.contains(box));
}

/**
 * The source on Import, as buttons side by side, each with the key that
 * picks it (1, 2, 3…): pressing it chooses that source while the buttons are
 * on the page and nothing is being typed.
 */
export function SourceButtons({ value, onChange, label = "Source", invalid = false, disabled = false }: {
  value: string; onChange: (v: string) => void; label?: string; invalid?: boolean; disabled?: boolean;
}) {
  const fs = useFieldSettings();
  const options = fs.options("candidate_source", value || null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const latest = useRef({ options, onChange, disabled });
  useEffect(() => { latest.current = { options, onChange, disabled }; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const now = latest.current;
      const here = box.current;
      if (now.disabled || e.ctrlKey || e.metaKey || e.altKey || e.repeat || !here || elsewhere(e.target, here)) return;
      const o = now.options[SOURCE_KEYS.indexOf(e.key)];
      if (!o || !here.isConnected || here.closest("[hidden]")) return; // on a page kept out of sight: not this one's
      e.preventDefault();
      now.onChange(o.key);
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  }, []);
  return (
    <div className="source-buttons">
      <span className="source-select-label" id={id}>{label}</span>
      <div ref={box} className="source-picker" role="group" aria-labelledby={id} aria-invalid={invalid || undefined}>
        {options.map((o, i) => {
          const key = SOURCE_KEYS[i];
          return (
            <button key={o.key} type="button" aria-pressed={value === o.key} disabled={disabled} aria-keyshortcuts={key}
              title={key ? `${o.label}: press ${key}` : o.label} onClick={() => { onChange(o.key); }}>
              <SourceIcon source={o.key} label={o.label} />
              <span>{o.label}</span>
              {key && <kbd aria-hidden="true">{key}</kbd>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
