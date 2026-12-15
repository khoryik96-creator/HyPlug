// The job form's company or hiring contact, added without leaving the form
// (1.201.0): the usual Add company and Add contact forms, in a dialog above it.
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import type { Company, Contact } from "../api/client";
import { CompanyForm } from "./CompanyForm";
import type { PickedCompany } from "./CompanyPicker";
import { ContactForm } from "./ContactForm";

/** What is being added: a company by the name typed in the company box, or a contact at the job's company. */
export type QuickAdd = { kind: "company"; name: string } | { kind: "contact" };

function QuickAddDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const previous = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    previous.current = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (previous.current instanceof HTMLElement && previous.current.isConnected) previous.current.focus();
    };
  }, []);
  // Shown outside the job form, but React passes events up to it all the
  // same: this form's submit stops here, so it never adds the job, and a
  // file dropped here is marked taken, so the page behind does not read it
  // as the job's JD.
  return (
    <dialog ref={dialog} className="panel quick-add-dialog" aria-labelledby="quick-add-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }} onSubmit={(e) => { e.stopPropagation(); }}
      onDrop={(e) => { e.preventDefault(); }}>
      <h3 id="quick-add-title">{title}</h3>
      {children}
    </dialog>
  );
}

/** The dialog for `adding`, if any; once saved, the job form takes the new company or contact. */
export function JobQuickAdd({ adding, company, onClose, onCompany, onContact }: {
  adding: QuickAdd | null;
  company: PickedCompany | null;
  onClose: () => void;
  onCompany: (company: Company) => void;
  onContact: (contact: Contact) => void;
}) {
  if (!adding || (adding.kind === "contact" && !company)) return null;
  return createPortal(
    adding.kind === "company" ? (
      <QuickAddDialog title="Add company" onClose={onClose}>
        <CompanyForm company={null} name={adding.name} quick onDone={onClose} onSaved={onCompany} />
      </QuickAddDialog>
    ) : (
      <QuickAddDialog title={`Add a contact at ${company?.name ?? ""}`} onClose={onClose}>
        <ContactForm contact={null} company={company} companyFixed onDone={onClose} onSaved={onContact} />
      </QuickAddDialog>
    ),
    document.body,
  );
}
