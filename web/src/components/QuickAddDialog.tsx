// A record added without leaving the form being filled in: the usual Add
// form, in a dialog above it. The job form's company and hiring contact
// (1.201.0) and the contact form's company (1.212.0).
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import type { Company } from "../api/client";
import { CompanyForm } from "./CompanyForm";

/** A dialog above the page; Escape or the form's Cancel closes it, and focus goes back where it was. */
export function QuickAddDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const previous = useRef<Element | null>(null);
  const titleId = useId(); // its own, should two forms each have one open
  useLayoutEffect(() => {
    const node = dialog.current;
    previous.current = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (previous.current instanceof HTMLElement && previous.current.isConnected) previous.current.focus();
    };
  }, []);
  // Shown outside the form behind it, but React passes events up to that
  // form all the same: this form's submit stops here, so it never saves the
  // form behind, and a file dropped here is marked taken, so the page behind
  // does not read it (as a job's JD, say). The other way round, a cancel from
  // within (the file picker's Cancel, Escape in a viewer above) is not this
  // dialog's.
  return createPortal(
    <dialog ref={dialog} className="panel quick-add-dialog" aria-labelledby={titleId}
      onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); onClose(); }} onSubmit={(e) => { e.stopPropagation(); }}
      onDrop={(e) => { e.preventDefault(); }}>
      <h3 id={titleId}>{title}</h3>
      {children}
    </dialog>,
    document.body,
  );
}

/** Add company's quick form, filled in with the name typed in a company box; once saved, `onSaved` and it closes. */
export function AddCompanyDialog({ name, onClose, onSaved }: { name: string; onClose: () => void; onSaved: (company: Company) => void }) {
  return (
    <QuickAddDialog title="Add company" onClose={onClose}>
      <CompanyForm company={null} name={name} quick onDone={onClose} onSaved={onSaved} />
    </QuickAddDialog>
  );
}
