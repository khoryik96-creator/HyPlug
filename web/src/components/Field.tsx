import { cloneElement, type ReactElement, useId } from "react";

type Control = ReactElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }>;

/**
 * A label linked to its input (so screen readers and tests find the input by
 * its label), with the validation message underneath. The message is linked to
 * the input and marks it invalid, so screen readers read it out with the field.
 * `hint`: a short line on what is in it, read out with it too.
 */
export function Field({ label, error, hint, children }: { label: string; error?: string | undefined; hint?: string | undefined; children: Control }) {
  const id = useId();
  const errorId = `${id}-error`, hintId = `${id}-hint`;
  const said = [error ? errorId : "", hint ? hintId : ""].filter(Boolean).join(" ");
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id, ...(error ? { "aria-invalid": true } : {}), ...(said ? { "aria-describedby": said } : {}) })}
      {hint && <small id={hintId} className="muted">{hint}</small>}
      {error && <small id={errorId} className="error">{error}</small>}
    </div>
  );
}
