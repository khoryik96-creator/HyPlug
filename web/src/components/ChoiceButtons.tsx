// One choice from a few, as a row of buttons (wrapping to more rows when
// they do not fit), each with its colour: a radio group, so Tab reaches the
// chosen one and the arrow keys move the choice. Drawn like the work
// authorization's choices (the .wa-console look).
import { type CSSProperties, type KeyboardEvent, useId } from "react";

export type Choice = { key: string; label: string; color?: string };

export function ChoiceButtons({ label, choices, value, onChange, disabled = false, error, hint, hideLabel = false }: {
  label: string;
  choices: Choice[];
  /** The chosen key ("" for a choice meaning none). */
  value: string;
  onChange: (key: string) => void;
  disabled?: boolean;
  error?: string;
  /** A short line on what is chosen. */
  hint?: string | undefined;
  /** The label is said by something around it (a heading). */
  hideLabel?: boolean;
}) {
  const hintId = useId();
  const at = Math.max(0, choices.findIndex((c) => c.key === value)); // the one reached with Tab
  const choose = (i: number, e?: KeyboardEvent<HTMLButtonElement>) => {
    const c = choices[(i + choices.length) % choices.length];
    if (!c || disabled) return;
    onChange(c.key);
    const group = e?.currentTarget.parentElement;
    (group?.children[choices.indexOf(c)] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="field full">
      {!hideLabel && <span>{label}</span>}
      <div className="wa-console" role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} aria-describedby={hint ? hintId : undefined}>
        {choices.map((c, i) => {
          const on = c.key === value;
          return (
            <button key={c.key} type="button" role="radio" aria-checked={on} className={on ? "on" : undefined} disabled={disabled}
              style={{ "--wa": c.color ?? "var(--accent, #6d4ae8)" } as CSSProperties} tabIndex={i === at ? 0 : -1}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); choose(i + 1, e); }
                if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); choose(i - 1, e); }
              }}
              onClick={() => { choose(i); }}>
              {c.color && <i aria-hidden="true" />}{c.label}
            </button>
          );
        })}
      </div>
      {hint && <small id={hintId} className="muted">{hint}</small>}
      {error && <small className="error">{error}</small>}
    </div>
  );
}
