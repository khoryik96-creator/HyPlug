// The job form's company or hiring contact, added without leaving the form
// (1.201.0): the usual Add company and Add contact forms, in a dialog above it.
import type { Company, Contact } from "../api/client";
import type { PickedCompany } from "./CompanyPicker";
import { ContactForm } from "./ContactForm";
import { AddCompanyDialog, QuickAddDialog } from "./QuickAddDialog";

/** What is being added: a company by the name typed in the company box, or a contact at the job's company. */
export type QuickAdd = { kind: "company"; name: string } | { kind: "contact" };

/** The dialog for `adding`, if any; once saved, the job form takes the new company or contact. */
export function JobQuickAdd({ adding, company, onClose, onCompany, onContact }: {
  adding: QuickAdd | null;
  company: PickedCompany | null;
  onClose: () => void;
  onCompany: (company: Company) => void;
  onContact: (contact: Contact) => void;
}) {
  if (!adding || (adding.kind === "contact" && !company)) return null;
  return adding.kind === "company" ? (
    <AddCompanyDialog name={adding.name} onClose={onClose} onSaved={onCompany} />
  ) : (
    // The company is fixed here, so this contact form has no company box, and no Add company of its own.
    <QuickAddDialog title={`Add a contact at ${company?.name ?? ""}`} onClose={onClose}>
      <ContactForm contact={null} company={company} companyFixed onDone={onClose} onSaved={onContact} />
    </QuickAddDialog>
  );
}
