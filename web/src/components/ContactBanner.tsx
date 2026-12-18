// A contact's card, like a candidate's: tinted in the colour of their role
// (Settings › Contact roles: hiring manager, HR…), the role down its right
// edge, and whether they still work there. Both are picked here and saved
// straight away.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiError, api, type Contact, type Schemas, unwrap } from "../api/client";
import { contactKey, contactsKey } from "../api/keys";
import { CONTACT_STATUS, keysOf } from "../labels";
import { EditIcon } from "./ActionIcons";
import { cardGradient } from "./companyCategory";
import { CopyText } from "./CopyButton";
import { RecordGrip } from "./bola/RecordGrip";
import { ContactLinkedinSearchLink } from "./ContactLinkedinSearch";
import { roleColor, roleLabel } from "./contactRole";
import { EmailCheckBadge } from "./EmailCheckBadge";
import { MailboxBadge } from "./MailboxBadge";
import { ErrorMessage } from "./ErrorMessage";
import { WhatsAppButton } from "./WhatsApp";
import { useFieldSettings } from "./useFieldSettings";
import { keepSaved } from "../api/keepSaved";

type Change = { role?: string | null; status?: Schemas["ContactStatus"] };

/** canEdit: the role and status can be changed here (not while the contact's edit form is open: it would then save a stale version). */
/** canEditList: may open Settings › Dropdowns & categories, where the roles are named. */
/** canAsk: may use Bola (assistant:use): a grip beside the name drags the contact onto it (1.225.0). */
export function ContactBanner({ contact: c, canEdit, canEditRole = canEdit, canEditList = false, canAsk = false }: {
  contact: Contact; canEdit: boolean; canEditRole?: boolean; canEditList?: boolean; canAsk?: boolean;
}) {
  const queryClient = useQueryClient();
  const fs = useFieldSettings();
  const save = useMutation({
    mutationFn: async (change: Change) =>
      unwrap(await api.PATCH("/v1/contacts/{contactId}", { params: { path: { contactId: c.id } }, body: { version: c.version, ...change } })),
    onSuccess: (updated) => {
      void keepSaved(queryClient, contactKey(c.id), updated);
      void queryClient.invalidateQueries({ queryKey: contactsKey });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "CONFLICT_STALE_VERSION") void queryClient.invalidateQueries({ queryKey: contactKey(c.id) });
    },
  });

  const color = roleColor(fs, c.role);
  const left = c.status === "left";

  return (
    <section className={left ? "banner candidate-banner contact-banner has-left" : "banner candidate-banner contact-banner"} aria-label="Contact"
      style={{ background: cardGradient(color) }}>
      <div className="banner-body">
        <div className="banner-top">
          <div className="banner-who">
            <div className="row">
              <h2 className="banner-name">{c.fullName}<RecordGrip record={{ kind: "contact", id: c.id, label: c.fullName }} canAsk={canAsk} /></h2>
              {canEdit ? (
                <select className="banner-status contact-status" aria-label="Still works there?" value={c.status} disabled={save.isPending}
                  onChange={(e) => { save.mutate({ status: e.target.value as Schemas["ContactStatus"] }); }}>
                  {keysOf(CONTACT_STATUS).map((s) => <option key={s} value={s}>{CONTACT_STATUS[s]}</option>)}
                </select>
              ) : <span className="banner-status contact-status">{CONTACT_STATUS[c.status]}</span>}
            </div>
            <p className="banner-job">
              {c.title ? `${c.title} at ` : ""}<a href={`#/companies/${c.companyId}`}>{c.companyName}</a>
            </p>
          </div>
          <dl className="banner-facts">
            <div><dt>LinkedIn</dt><dd>{c.linkedinUrl ? <a href={c.linkedinUrl} target="_blank" rel="noreferrer">{c.linkedinUrl.replace(/^https:\/\/www\.linkedin\.com\/(in\/)?/, "")}</a> : <ContactLinkedinSearchLink firstName={c.firstName} lastName={c.lastName} company={c.companyName} />}</dd></div>
          </dl>
        </div>

        {/* Only those given contacts.role:update (Settings › Roles and access) change the role. */}
        {canEdit && canEditRole && (
          <div className="row" role="group" aria-label="Role">
            {fs.options("contact_role", c.role).map((o) => (
              <button key={o.key} type="button" className="banner-pill" aria-pressed={c.role === o.key} disabled={save.isPending}
                onClick={() => { save.mutate({ role: c.role === o.key ? null : o.key }); }}>
                <span className="dot" style={{ background: fs.color("contact_role", o.key), borderColor: fs.color("contact_role", o.key) }} />
                {o.label}
              </button>
            ))}
            {canEditList && <a className="doc-btn" href="#/settings/lists#contact-roles"><EditIcon /> Edit roles</a>}
          </div>
        )}
        <ErrorMessage error={save.error} />

        <div className="banner-strip">
          <div>
            <span className="label">Email</span>
            <span className="figure small">{c.email ? <CopyText text={c.email} what="email" /> : "—"}</span>
            {/* The mail server's answer says more than the quick check of the address. */}
            {c.email && (c.mailboxCheck ? <MailboxBadge check={c.mailboxCheck} /> : <EmailCheckBadge check={c.emailCheck} />)}
          </div>
          <div><span className="label">Mobile</span><span className="figure small plate-phone">{c.mobile ? <CopyText text={c.mobile} what="mobile number" /> : "—"}<WhatsAppButton subject={{ kind: "contact", id: c.id, name: c.fullName }} hasNumber={!!(c.mobile ?? c.phone)} /></span></div>
          <div><span className="label">Office phone</span><span className="figure small">{c.phone ? <CopyText text={c.phone} what="office phone number" /> : "—"}</span></div>
        </div>
      </div>
      <div className="banner-column" style={{ background: color }}>
        <span><span className="visually-hidden">Role: </span>{roleLabel(fs, c.role, "Role not set")}</span>
      </div>
    </section>
  );
}
