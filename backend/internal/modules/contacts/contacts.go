// Package contacts manages people at companies (hiring managers, HR), each
// with a checked email address: well formed, the domain receives mail, and
// not a shared or throwaway mailbox.
//
// Layout (the same in every module):
//
//	contacts.go     the module's public API: what internal/app and other modules may use
//	domain.go       the rules, as pure functions on plain values (unit tested)
//	emailcheck.go   the email check rules (pure)
//	service.go      use cases: one transaction each, rules + storage + audit
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/contacts.sql); private to this module
package contacts

import (
	"context"
	"net"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/mailcheck"
)

// Companies is what this module needs from the companies module.
type Companies interface {
	Exists(ctx context.Context, tx pgx.Tx, companyID string) (bool, error)
	Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	LinkedinURL(ctx context.Context, tx pgx.Tx, companyID string) (string, error)
	// Touch notes that someone did something with the company (one of its people).
	Touch(ctx context.Context, tx pgx.Tx, companyID string) error
}

// Roles checks a role against Settings' contact roles (settings module).
type Roles interface {
	HasOption(ctx context.Context, tx pgx.Tx, list, key string) (bool, error)
	// Labels gives the words for the company's lists (exports show a role's words).
	Labels(ctx context.Context, tx pgx.Tx) (map[string]map[string]string, error)
}

// MailServers looks up where a domain receives mail. *net.Resolver does;
// tests pass a fake.
type MailServers interface {
	LookupMX(ctx context.Context, name string) ([]*net.MX, error)
	LookupHost(ctx context.Context, host string) ([]string, error)
}

// Mailboxes asks mail servers whether a mailbox exists (platform/mailcheck;
// tests pass a fake that needs no network).
type Mailboxes interface {
	Check(ctx context.Context, email, mode, controlID string) (mailcheck.Result, error)
}

// Users is what this module needs from the identity module: owners' names,
// and whether someone is an active user (to own contacts).
type Users interface {
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	ActiveUsers(ctx context.Context, tx pgx.Tx, ids []string) (map[string][]api.Permission, error)
}

// Module is the contacts module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module. files keeps LinkedIn PDFs until they are read.
func New(pool *pgxpool.Pool, companies Companies, roles Roles, mail MailServers, mailboxes Mailboxes, files *blob.Store, maxUploadBytes int64, users Users) *Module {
	svc := &Service{pool: pool, companies: companies, roles: roles, mail: mail, mailboxes: mailboxes, files: files, users: users}
	return &Module{service: svc, HTTP: &HTTP{svc: svc, maxUploadBytes: maxUploadBytes}}
}

// JobHandlers returns the handlers for this module's jobs on the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindContactLinkedinRead: m.service.saveLinkedinRead, api.JobKindContactCheckMailbox: m.service.runMailboxCheck}
}

// Exists reports whether a contact exists in tx's tenant.
func (m *Module) Exists(ctx context.Context, tx pgx.Tx, contactID string) (bool, error) {
	return m.service.Exists(ctx, tx, contactID)
}

// Brief is what other modules need to show a contact.
type Brief struct {
	Name          string
	Title         *string // their job title
	CompanyID     string
	Email         *string
	Phone, Mobile *string
}

// NamesWithWords returns the whole names of contacts the caller may see with
// a name word among words (lowercase, at least 3 letters), newest first, at
// most max, in the caller's transaction (Bola learns, 1.244.0).
func (m *Module) NamesWithWords(ctx context.Context, tx pgx.Tx, words []string, max int) ([]string, error) {
	if len(words) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).ContactNamesWithWords(ctx, store.ContactNamesWithWordsParams{Words: words, MaxRows: int32(max)}) //nolint:gosec // a small limit
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(rows))
	for _, r := range rows {
		out = append(out, strings.TrimSpace(r.FirstName+" "+r.LastName))
	}
	return out, nil
}

// IDsByNames returns contacts whose whole name is one of names (case, accents
// and spaces aside), newest first, at most max, in the caller's transaction
// (Bola, 1.301.0).
func (m *Module) IDsByNames(ctx context.Context, tx pgx.Tx, names []string, max int) ([]string, error) {
	if len(names) == 0 {
		return nil, nil
	}
	return store.New(tx).ContactIDsByNames(ctx, store.ContactIDsByNamesParams{Names: names, MaxRows: int32(max)}) //nolint:gosec // a small limit
}

// IDsOfNames returns one contact for each of names that is someone's whole
// name (case, accents and spaces aside), the newest, in the caller's
// transaction: whom a text names, however many (Bola, 1.306.1).
func (m *Module) IDsOfNames(ctx context.Context, tx pgx.Tx, names []string) ([]string, error) {
	if len(names) == 0 {
		return nil, nil
	}
	return store.New(tx).ContactIDsOfNames(ctx, names)
}

// Briefs returns name and company of the given contacts (missing ones are
// left out), for other modules (e.g. a job's hiring contact).
func (m *Module) Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Brief, error) {
	return m.service.Briefs(ctx, tx, ids)
}

// CountWithRole returns how many contacts have a role (e.g. before Settings
// removes it), in the caller's transaction.
func (m *Module) CountWithRole(ctx context.Context, tx pgx.Tx, role string) (int, error) {
	return m.service.CountWithRole(ctx, tx, role)
}

func (m *Module) LockInvoiceRecipient(ctx context.Context, tx pgx.Tx, id, companyID, address string) (bool, error) {
	_, err := store.New(tx).LockInvoiceRecipient(ctx, store.LockInvoiceRecipientParams{ID: id, CompanyID: companyID, Address: address})
	if database.IsNoRows(err) {
		return false, nil
	}
	return err == nil, err
}

// UseTimeZone sets the agency's time zone (dates in exports, the day an email bounced).
func (m *Module) UseTimeZone(loc *time.Location) { m.service.zone = loc }

// Touch notes, in the caller's transaction, that someone did something with
// the contact (a note on them, an email to them): their company too. A
// contact nobody touched for a year shows as stale (00206).
func (m *Module) Touch(ctx context.Context, tx pgx.Tx, contactID string) error {
	return m.service.touch(ctx, tx, contactID)
}

// TouchAll is Touch for several contacts at once (a batch of emails): each
// contact and company once, in id order.
func (m *Module) TouchAll(ctx context.Context, tx pgx.Tx, contactIDs []string) error {
	return m.service.touch(ctx, tx, contactIDs...)
}

// IDsByEmails returns the contacts the caller may see with these addresses
// (any case), in id order: who an email sent outside HyPlug's composer went to.
func (m *Module) IDsByEmails(ctx context.Context, tx pgx.Tx, addresses []string) ([]string, error) {
	lower := make([]string, 0, len(addresses))
	for _, a := range addresses {
		if a = strings.ToLower(strings.TrimSpace(a)); a != "" {
			lower = append(lower, a)
		}
	}
	if len(lower) == 0 {
		return nil, nil
	}
	return store.New(tx).ContactIDsByEmails(ctx, lower)
}

// Untouched counts the contacts nobody touched since then, in the caller's transaction.
func (m *Module) Untouched(ctx context.Context, tx pgx.Tx, since time.Time) (int, error) {
	n, err := store.New(tx).CountUntouchedContacts(ctx, since)
	return int(n), err
}

// MailServer says whether a domain receives mail (MailServerFound, MailServerNone
// or MailServerFailed), as the email check asks: for other modules checking
// addresses that are not contacts yet (1.226.0: migrated JobAdder contacts).
func (m *Module) MailServer(ctx context.Context, domain string) string {
	return m.service.lookupMailServer(ctx, domain)
}
