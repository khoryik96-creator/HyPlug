package notes

// When someone was last in touch with a candidate, a contact or a company,
// for many at once: who is worth a call again (matching, 1.278.0) and the
// lists' Last contact (1.287.0).

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ByEmail is how they were in touch when it was an email sent, not a note.
const ByEmail = "email"

// LastContact is when someone was last in touch with a record, and how: the
// kind of the note, or ByEmail.
type LastContact struct {
	ID  string
	At  time.Time
	How string
}

// Reached is what the notes do not say of being in touch (internal/app).
type Reached interface {
	// Visible returns which of these records exist and the user may see.
	Visible(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) ([]string, error)
	// Emailed returns when each of these candidates or contacts was last
	// sent an email.
	Emailed(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) (map[string]time.Time, error)
	// ContactsOf returns the contacts of these companies, by id with their company.
	ContactsOf(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string]string, error)
	// EmailedSince returns the candidates or contacts sent an email since then.
	EmailedSince(ctx context.Context, tx pgx.Tx, subjectType string, since time.Time) ([]string, error)
	// CompaniesOf returns the companies of these contacts.
	CompaniesOf(ctx context.Context, tx pgx.Tx, contactIDs []string) ([]string, error)
}

// ReachedBy tells the module where to look for what the notes do not say.
func (m *Module) ReachedBy(r Reached) { m.service.reached = r }

// LastContacts returns when someone was last in touch with each of these
// candidates, by the notes the user may read (calls, meetings, WhatsApp and
// plain notes, as the candidate page's Last contact counts them; none: left
// out), in the caller's transaction (who is worth a call again, 1.278.0).
func (m *Module) LastContacts(ctx context.Context, tx pgx.Tx, candidateIDs []string) (map[string]time.Time, error) {
	rows, err := store.New(tx).LastContactNotes(ctx, store.LastContactNotesParams{SubjectType: "candidate", SubjectIds: candidateIDs})
	out := make(map[string]time.Time, len(rows))
	for _, r := range rows {
		out[r.SubjectID] = r.At
	}
	return out, err
}

// LastContacts returns when each of these records was last in touch, and
// how; those the user may not see, and those nobody was in touch with, are
// left out. A company's contacts count as the company.
func (s *Service) LastContacts(ctx context.Context, p authz.Principal, subjectType string, ids []string) ([]LastContact, error) {
	var out []LastContact
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		seen, err := s.reached.Visible(ctx, tx, subjectType, ids)
		if err != nil {
			return err
		}
		latest := map[string]LastContact{}
		if err := s.lastWith(ctx, tx, p, latest, subjectType, itself(seen)); err != nil {
			return err
		}
		if subjectType == "company" && p.Can(api.PermissionContactsRead) {
			people, err := s.reached.ContactsOf(ctx, tx, seen)
			if err != nil {
				return err
			}
			if err := s.lastWith(ctx, tx, p, latest, "contact", people); err != nil {
				return err
			}
		}
		for _, id := range seen {
			if l, ok := latest[id]; ok {
				out = append(out, l)
				delete(latest, id) // an id asked for twice is answered once
			}
		}
		return nil
	})
	return out, err
}

// lastWith keeps in latest the newest note or email of these records, each
// under the id it counts for (its own, or a contact's company).
func (s *Service) lastWith(ctx context.Context, tx pgx.Tx, p authz.Principal, latest map[string]LastContact, subjectType string, countsFor map[string]string) error {
	if len(countsFor) == 0 {
		return nil
	}
	ids := make([]string, 0, len(countsFor))
	for id := range countsFor {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	rows, err := store.New(tx).LastContactNotes(ctx, store.LastContactNotesParams{SubjectType: subjectType, SubjectIds: ids})
	if err != nil {
		return err
	}
	for _, r := range rows {
		keepLatest(latest, LastContact{ID: countsFor[r.SubjectID], At: r.At, How: r.Kind})
	}
	if subjectType == "company" || !p.Can(api.PermissionEmailsRead) {
		return nil // emails are to people
	}
	emailed, err := s.reached.Emailed(ctx, tx, subjectType, ids)
	if err != nil {
		return err
	}
	for id, at := range emailed {
		keepLatest(latest, LastContact{ID: countsFor[id], At: at, How: ByEmail})
	}
	return nil
}

func itself(ids []string) map[string]string {
	out := make(map[string]string, len(ids))
	for _, id := range ids {
		out[id] = id
	}
	return out
}

// keepLatest keeps the newer of what is known of a record and l; of two at
// the same moment, the one known first (notes are read before emails).
func keepLatest(latest map[string]LastContact, l LastContact) {
	if had, ok := latest[l.ID]; !ok || l.At.After(had.At) {
		latest[l.ID] = l
	}
}

// LastContacts handles POST /v1/notes/last-contacts.
func (h *HTTP) LastContacts(ctx context.Context, req api.LastContactsRequestObject) (api.LastContactsResponseObject, error) {
	got, err := h.svc.LastContacts(ctx, authz.MustFromContext(ctx), string(req.Body.SubjectType), req.Body.Ids)
	if err != nil {
		return nil, err
	}
	out := api.LastContacts200JSONResponse{}
	out.Items = make([]struct {
		At  time.Time          `json:"at"`
		How api.LastContactHow `json:"how"`
		Id  string             `json:"id"`
	}, len(got))
	for i, l := range got {
		out.Items[i].Id, out.Items[i].At, out.Items[i].How = l.ID, l.At, api.LastContactHow(l.How)
	}
	return out, nil
}
