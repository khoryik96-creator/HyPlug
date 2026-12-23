package cvformats

// Formatted CVs made before 1.254.6 that show how to reach the candidate
// (contact_check.go). Each company's are looked through once, by itself,
// after the update (cv.contact_check, queued by migration 00342): a few at a
// time, each batch queued by the one before, so a server stopped half way
// goes on where it was. One whose words HyPlug kept is laid out again as an
// edit of it is (cv.render_studio, no AI asked: the worker takes the details
// out), at most a few at once; the clean file takes its place, on client
// links too. One edited in Word, uploaded, or made before its words were
// kept is never changed: it is listed for a person (contact_list.go). Only
// the kind of detail is kept, logged or audited, never the detail.

import (
	"cmp"
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

const (
	lookedAtOnce  = 25               // CVs in one job
	cleanedAtOnce = 5                // laid out again at the same time: a recruiter's own formatting waits for no more
	lookAgain     = 15 * time.Second // whether those are done
	cleaningFor   = 2 * time.Hour    // one not back by then is a person's to do (the AI worker down)
)

// MadeCV is a formatted CV with whose it is (documents module).
type MadeCV struct {
	CandidateCV
	CandidateID, CreatedBy string
	Binned                 bool
	PDF                    func() ([]byte, error) // nil when it has no PDF copy
}

// SentCV is once that a CV went out from HyPlug: on a client link, or
// attached to an email.
type SentCV struct {
	How      string     `json:"how"` // link or email
	At       time.Time  `json:"at"`
	To       string     `json:"to"` // the client's name, or the address
	OpenedAt *time.Time `json:"openedAt,omitempty"`
	By       string     `json:"by"` // the user who sent it
	// Addresses are everyone an email went to: one only to the candidate or
	// colleagues did not go to a client.
	Addresses []string `json:"-"`
}

// Sent knows where CVs went out from HyPlug (shortlists and emails modules).
type Sent interface {
	// SentOut is every time a CV did, found by its id and its files' bytes.
	SentOut(ctx context.Context, tx pgx.Tx, documentID string, files ...[]byte) ([]SentCV, error)
	// ReplaceCV puts a cleaned CV in the old one's place on client links.
	ReplaceCV(ctx context.Context, tx pgx.Tx, fromID, toID string) error
}

// KnowSentWith gives the module where CVs went (wired after both exist).
func (m *Module) KnowSentWith(s Sent) { m.svc.sent = s }

// checkContacts handles cv.contact_check: the next few formatted CVs, then
// the job for those after them.
func (s *Service) checkContacts(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CvContactCheckJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	q := store.New(tx)
	since := time.Now().Add(-cleaningFor)
	if n, err := q.ContactLeaksBeingCleaned(ctx, since); err != nil {
		return err
	} else if n > 0 {
		return jobqueue.Later(time.Now().Add(lookAgain))
	}
	if err := q.GiveUpContactLeaks(ctx, since); err != nil {
		return err
	}
	cvs, err := s.deps.Files.FormattedCVsAfter(ctx, tx, in.After, lookedAtOnce)
	if err != nil {
		return err
	}
	if len(cvs) == 0 {
		logx.From(ctx).Info("formatted cvs looked through for contact details")
		return nil
	}
	agency, err := s.deps.Users.AgencyAddress(ctx, tx)
	if err != nil {
		return err
	}
	cleaning, found := 0, 0
	for _, cv := range cvs {
		in.After = cv.ID
		status, err := s.checkCV(ctx, tx, job.TenantID, cv, agency)
		if err != nil {
			return err
		}
		if status != "" {
			found++
		}
		if status == api.CvContactLeakStatusCleaning {
			if cleaning++; cleaning == cleanedAtOnce {
				break
			}
		}
	}
	logx.From(ctx).Info("formatted cvs checked for contact details", "found", found, "being_cleaned", cleaning)
	_, err = jobqueue.Enqueue(ctx, tx, job.TenantID, api.JobKindCvContactCheck, in)
	return err
}

// checkCV looks at one formatted CV: when it shows how to reach the
// candidate it is recorded, and laid out again where HyPlug can. It returns
// what became of it, "" for one that shows nothing or needs nothing.
func (s *Service) checkCV(ctx context.Context, tx pgx.Tx, tenantID string, cv MadeCV, agency func(string) bool) (api.CvContactLeakStatus, error) {
	q := store.New(tx)
	if _, err := q.ContactLeak(ctx, cv.ID); !database.IsNoRows(err) {
		return "", err // known already, or the details were asked for
	}
	cand, err := s.deps.Candidates.ForCV(ctx, tx, authz.System(tenantID), cv.CandidateID)
	if e, ok := apperr.As(err); database.IsNoRows(err) || (ok && e.Code == api.ErrorCodeNOTFOUND) {
		return "", nil // the candidate is in the Bin, their CVs with them
	}
	if err != nil {
		return "", err
	}
	own, err := s.deps.Files.ContactsInOwnCVs(ctx, tx, cv.CandidateID)
	if err != nil {
		return "", err
	}
	who := theirsOf(cand, own)
	runs, err := q.StudioCvsForDocument(ctx, store.StudioCvsForDocumentParams{CandidateID: cv.CandidateID, DocumentID: &cv.ID})
	if err != nil {
		return "", err
	}
	var lines []cvLine
	if len(runs) > 0 {
		lines = linesOf(runs[0].Content)
	}
	if lines == nil { // its words are not kept: the file's own
		text, _ := allText(cv.CandidateCV)
		lines = textLines(text)
	}
	kinds := contactsIn(lines, who, ownWords{studio: len(runs) > 0, agency: agency})
	if len(kinds) == 0 {
		return "", nil
	}
	sent, err := s.sentToClients(ctx, tx, cv, who, agency)
	if err != nil || (cv.Binned && len(sent) == 0) { // deleted, and no client has it
		return "", err
	}
	leak := store.InsertContactLeakParams{
		DocumentID: cv.ID, CandidateID: cv.CandidateID, MadeBy: cv.CreatedBy, FileName: cv.FileName, Kinds: make([]string, len(kinds)),
		Status: string(api.CvContactLeakStatusByHand),
	}
	for i, k := range kinds {
		leak.Kinds[i] = string(k)
	}
	if leak.Sent, err = json.Marshal(sent); err != nil {
		return "", err
	}
	if !cv.Binned && len(runs) > 0 {
		if leak.CleaningSince, err = s.startCleaning(ctx, tx, tenantID, runs[0], cand); err != nil {
			return "", err
		}
		if leak.CleaningSince != nil {
			leak.Status = string(api.CvContactLeakStatusCleaning)
		}
	}
	return api.CvContactLeakStatus(leak.Status), q.InsertContactLeak(ctx, leak)
}

// sentToClients is where a CV went out from HyPlug: not to the candidate
// themselves, nor to a colleague.
func (s *Service) sentToClients(ctx context.Context, tx pgx.Tx, cv MadeCV, who theirs, agency func(string) bool) ([]SentCV, error) {
	var files [][]byte
	for _, read := range []func() ([]byte, error){cv.File, cv.PDF} {
		if read == nil {
			continue
		}
		if data, err := read(); err == nil && len(data) > 0 { // one that cannot be read was logged; no email can be told by it
			files = append(files, data)
		}
	}
	all, err := s.sent.SentOut(ctx, tx, cv.ID, files...)
	out := []SentCV{}
	for _, one := range all {
		if one.How == "email" {
			outside := slices.DeleteFunc(slices.Clone(one.Addresses), func(a string) bool {
				return agency(a) || slices.Contains(who.id.Emails, normalAddress(a))
			})
			if len(outside) == 0 {
				continue
			}
			one.To = cmp.Or(one.To, strings.Join(outside, ", "))
		}
		out = append(out, one)
	}
	return out, err
}

// startCleaning has a CV laid out again without the details and returns
// since when; nil when it is a person's to do: its words are not kept, or
// someone is changing it (on the page or in the Word-like editor).
func (s *Service) startCleaning(ctx context.Context, tx pgx.Tx, tenantID string, run StudioCV, cand Candidate) (*time.Time, error) {
	if err := s.editable(ctx, tx, run); err != nil {
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeSTUDIOCVNOTEDITABLE {
			return nil, nil
		}
		return nil, err
	}
	var cv map[string]any
	var levels []api.StudioCvBulletLevel
	if json.Unmarshal(run.Content, &cv) != nil || (len(run.BulletLevels) > 0 && json.Unmarshal(run.BulletLevels, &levels) != nil) {
		return nil, nil
	}
	q := store.New(tx)
	if changing, err := inOffice(ctx, q, *run.DocumentID); err != nil || changing {
		return nil, err
	}
	run, err := q.StartStudioCvCleaning(ctx, run.ID)
	if database.IsNoRows(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return run.DraftSince, layOut(ctx, tx, tenantID, run, cv, levels, cand)
}

// inOffice tells whether a CV is open in the Word-like editor, or an edit
// made there waits to be saved.
func inOffice(ctx context.Context, q *store.Queries, documentID string) (bool, error) {
	edit, err := q.GetOfficeEdit(ctx, documentID)
	if database.IsNoRows(err) {
		return false, nil
	}
	return edit.Kept || edit.State == string(api.OfficeEditStateOpen) || edit.State == string(api.OfficeEditStateSaving), err
}

// leaking is a formatted CV being laid out again that was found to show
// contact details. ours: HyPlug asked for it, not a person editing it.
type leaking struct {
	store.CvContactLeak
	ours bool
}

// leakOf returns it for a run, nil when its CV was not found to show any
// (or is clean since).
func leakOf(ctx context.Context, q *store.Queries, run StudioCV) (*leaking, error) {
	if run.DocumentID == nil {
		return nil, nil
	}
	row, err := q.ContactLeak(ctx, *run.DocumentID)
	if database.IsNoRows(err) || (err == nil && row.Status == "asked") { // the details were asked for
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &leaking{row, row.CleaningSince != nil && run.DraftSince != nil && row.CleaningSince.Equal(*run.DraftSince)}, nil
}

// notLaidOut keeps an edit that was not laid out, with why. One HyPlug asked
// for leaves nothing behind: its CV is a person's to do.
func notLaidOut(ctx context.Context, q *store.Queries, run StudioCV, leak *leaking, msg string) error {
	if leak != nil && leak.ours {
		if err := q.DropStudioCvCleaning(ctx, run.ID); err != nil {
			return err
		}
		return q.ContactLeakByHand(ctx, *run.DocumentID)
	}
	msg = clip(msg, 2000)
	return q.FailStudioCvEdit(ctx, store.FailStudioCvEditParams{ID: run.ID, DraftError: &msg, ContentVersion: run.ContentVersion})
}

// cleanNow tells whether a CV laid out again shows no contact details any
// more, and, for one HyPlug asked for, that no one opened it meanwhile.
func (s *Service) cleanNow(ctx context.Context, tx pgx.Tx, q *store.Queries, leak *leaking, docx []byte, cand Candidate) (bool, error) {
	if leak.ours {
		if changing, err := inOffice(ctx, q, leak.DocumentID); err != nil || changing {
			return false, err
		}
	}
	contents, err := readPages(docx)
	if err != nil {
		return false, nil //nolint:nilerr // not a file that opens: not clean
	}
	own, err := s.deps.Files.ContactsInOwnCVs(ctx, tx, leak.CandidateID)
	if err != nil {
		return false, err
	}
	return len(contactsIn(textLines(fileText(contents)), theirsOf(cand, own), ownWords{studio: true})) == 0, nil
}

// cleaned records that a clean file took a CV's place, on client links too.
func (s *Service) cleaned(ctx context.Context, tx pgx.Tx, q *store.Queries, leak *leaking, documentID string) error {
	if err := q.ContactLeakCleaned(ctx, store.ContactLeakCleanedParams{DocumentID: leak.DocumentID, CleanDocumentID: &documentID}); err != nil {
		return err
	}
	if err := s.sent.ReplaceCV(ctx, tx, leak.DocumentID, documentID); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "cv.contact_cleaned", EntityType: "candidate", EntityID: leak.CandidateID, Changes: map[string]any{
		"documentId": documentID, "replaced": leak.DocumentID, "showed": leak.Kinds,
	}})
}
