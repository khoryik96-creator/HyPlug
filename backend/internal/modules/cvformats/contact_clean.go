package cvformats

// Formatted CVs made before 1.254.13 that show how to reach the candidate.
// Each company's are looked through once, by itself, after the update
// (cv.contact_check, queued by migration 00344): a few at a time, each batch
// queued by the one before, so a server stopped half way goes on where it
// was. Which of them show any is the AI worker's to say (cv.find_contacts, no
// AI asked): by the rules that take the details out, so what is found is what
// laying a CV out again takes out. One whose words HyPlug kept is laid out
// again as an edit of it is (cv.render_studio), a few at once; the clean file
// takes its place, on client links too. One edited in Word, uploaded, or made
// before its words were kept is never changed: it is listed for a person
// (contact_list.go). Only the kind of detail is kept, logged or audited,
// never the detail.

import (
	"context"
	"encoding/json"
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
	lookedAtOnce = 5                // CVs in one job, and at most laid out again at the same time: a recruiter's own formatting waits for no more
	lookAgain    = 15 * time.Second // whether those are done
	cleaningFor  = 2 * time.Hour    // one not back by then is a person's to do (the AI worker down)
)

// MadeCV is a formatted CV with whose it is (documents module).
type MadeCV struct {
	CandidateCV
	CandidateID, CreatedBy string
	BinnedAt               *time.Time
	MadeAt, Until          time.Time              // until another by its name took its place, or now
	Sizes                  []int64                // in bytes, of its file and of its PDF copy
	PDF                    func() ([]byte, error) // nil when it has no PDF copy
}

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
	own, err := s.agencyOwn(ctx, tx)
	if err != nil {
		return err
	}
	ask := api.CvFindContactsJob{After: in.After, Last: cvs[len(cvs)-1].ID, Cvs: []api.CvToLookThrough{}}
	for _, cv := range cvs {
		if err := s.addToLookThrough(ctx, tx, job.TenantID, cv, own, &ask); err != nil {
			return err
		}
	}
	if len(ask.Cvs) == 0 {
		return s.lookOn(ctx, tx, job.TenantID, ask.Last)
	}
	_, err = jobqueue.Enqueue(ctx, tx, job.TenantID, api.JobKindCvFindContacts, ask)
	return err
}

// lookOn queues the next few after the last one looked at.
func (s *Service) lookOn(ctx context.Context, tx pgx.Tx, tenantID, last string) error {
	_, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindCvContactCheck, api.CvContactCheckJob{After: last})
	return err
}

// addToLookThrough adds a formatted CV to those the AI worker looks through,
// but one known already, or on which the details were asked for.
func (s *Service) addToLookThrough(ctx context.Context, tx pgx.Tx, tenantID string, cv MadeCV, own agencyOwn, ask *api.CvFindContactsJob) error {
	q := store.New(tx)
	if _, err := q.ContactLeak(ctx, cv.ID); !database.IsNoRows(err) {
		return err
	}
	cand, reach, err := s.whoseCV(ctx, tx, tenantID, cv.CandidateID)
	if err != nil || reach == nil {
		return err
	}
	one := api.CvToLookThrough{DocumentId: cv.ID, Reach: *reach}
	one.Cv.SetNull()
	one.Text.SetNull()
	run, err := s.madeBy(ctx, q, cv)
	if err != nil {
		return err
	}
	var says map[string]any
	if run != nil && json.Unmarshal(run.Content, &says) == nil && says != nil {
		one.Cv.Set(says)
	} else { // its words are not kept: the file's own, less the agency's own details
		text, _ := allText(cv.CandidateCV)
		sent, err := s.deps.Files.ContactsInOwnCVs(ctx, tx, cv.CandidateID)
		if err != nil {
			return err
		}
		// What a PDF holds beyond its pages (the file's own ID) may have a zero byte, which no job can carry.
		text = strings.ReplaceAll(strings.ToValidUTF8(text, " "), "\x00", "")
		one.Text.Set(own.takenOut(text, theirsOf(cand, sent)))
	}
	ask.Cvs = append(ask.Cvs, one)
	return nil
}

// madeBy is the CV Studio run whose formatted CV this is, nil when there is
// none (edited in Word since, uploaded, or made from a template).
func (s *Service) madeBy(ctx context.Context, q *store.Queries, cv MadeCV) (*StudioCV, error) {
	runs, err := q.StudioCvsForDocument(ctx, store.StudioCvsForDocumentParams{CandidateID: cv.CandidateID, DocumentID: &cv.ID})
	if err != nil || len(runs) == 0 {
		return nil, err
	}
	return &runs[0], nil
}

// whoseCV is a CV's candidate, with everything known to reach them by (nil
// when they are in the Bin, their CVs with them).
func (s *Service) whoseCV(ctx context.Context, tx pgx.Tx, tenantID, candidateID string) (Candidate, *api.StudioCvIdentity, error) {
	cand, err := s.deps.Candidates.ForCV(ctx, tx, authz.System(tenantID), candidateID)
	if e, ok := apperr.As(err); database.IsNoRows(err) || (ok && e.Code == api.ErrorCodeNOTFOUND) {
		return cand, nil, nil
	}
	if err != nil {
		return cand, nil, err
	}
	own, err := s.deps.Files.ContactsInOwnCVs(ctx, tx, candidateID)
	reach := reachOf(cand, own)
	return cand, &reach, err
}

// reachOf is everything known to reach a candidate by: from their profile,
// their other address and number too, and from the CVs they sent.
func reachOf(c Candidate, own []Contact) api.StudioCvIdentity {
	out := identityFor(c)
	add := func(to *string, more, between string) {
		if more = strings.TrimSpace(more); more != "" && !strings.Contains(*to, more) {
			*to = strings.TrimPrefix(*to+between+more, between)
		}
	}
	for _, o := range append([]Contact{{Email: val(c.AltEmail), Phone: val(c.AltPhone)}}, own...) {
		add(&out.Email, o.Email, ", ")
		add(&out.Phone, o.Phone, " / ")
		add(&out.Linkedin, o.LinkedIn, " ")
	}
	return out
}

// contactsFound handles cv.contacts_found: the CVs that show how to reach the
// candidate are listed, and laid out again where HyPlug can; then the next few.
func (s *Service) contactsFound(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CvContactsFoundJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	shows := map[string][]api.CvContactKind{}
	for _, one := range in.Cvs {
		if len(one.Shows) > 0 {
			shows[one.DocumentId] = one.Shows
		}
	}
	if len(shows) > 0 {
		cvs, err := s.deps.Files.FormattedCVsAfter(ctx, tx, in.After, lookedAtOnce) // the same again, less those deleted for good
		if err != nil {
			return err
		}
		for _, cv := range cvs {
			if kinds := shows[cv.ID]; len(kinds) > 0 {
				if err := s.leakFound(ctx, tx, job.TenantID, cv, kinds); err != nil {
					return err
				}
			}
		}
		logx.From(ctx).Info("formatted cvs that showed contact details found", "count", len(shows))
	}
	return s.lookOn(ctx, tx, job.TenantID, in.Last)
}

// checkGivenUp handles a cv.contact_check given up (a CV that could not be
// sent to be looked through): on past those few.
func (s *Service) checkGivenUp(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CvContactCheckJob
	if err := job.Decode(&in); err != nil {
		return nil //nolint:nilerr // an invalid job names none to go on from
	}
	cvs, err := s.deps.Files.FormattedCVsAfter(ctx, tx, in.After, lookedAtOnce)
	if err != nil || len(cvs) == 0 {
		return err
	}
	return s.goOnPast(ctx, tx, job.TenantID, cvs[len(cvs)-1].ID)
}

// notLookedThrough handles a few that were given up (the AI worker could not
// look through them, or what it said could not be kept): on with the next.
func (s *Service) notLookedThrough(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in struct {
		Last string `json:"last"`
	}
	if err := job.Decode(&in); err != nil || in.Last == "" {
		return nil //nolint:nilerr // an invalid job names none to go on from
	}
	return s.goOnPast(ctx, tx, job.TenantID, in.Last)
}

func (s *Service) goOnPast(ctx context.Context, tx pgx.Tx, tenantID, last string) error {
	logx.From(ctx).Warn("some formatted cvs were not looked through for contact details", "last_document_id", last)
	return s.lookOn(ctx, tx, tenantID, last)
}

// leakFound records a CV that shows how to reach the candidate, and has it
// laid out again where HyPlug can: once, so a clean file that shows some still
// is a person's to do. One deleted that no client has is left.
func (s *Service) leakFound(ctx context.Context, tx pgx.Tx, tenantID string, cv MadeCV, kinds []api.CvContactKind) error {
	q := store.New(tx)
	if _, err := q.ContactLeak(ctx, cv.ID); !database.IsNoRows(err) {
		return err // known already
	}
	cand, reach, err := s.whoseCV(ctx, tx, tenantID, cv.CandidateID)
	if err != nil || reach == nil {
		return err
	}
	sent, err := s.sentToClients(ctx, tx, tenantID, []MadeCV{cv}, time.Time{})
	if err != nil || (cv.BinnedAt != nil && len(sent[cv.ID]) == 0) {
		return err
	}
	again, err := q.IsCleanedCopy(ctx, cv.ID)
	if err != nil {
		return err
	}
	leak := store.InsertContactLeakParams{
		DocumentID: cv.ID, CandidateID: cv.CandidateID, MadeBy: cv.CreatedBy, FileName: cv.FileName, Kinds: make([]string, len(kinds)),
		Status: string(api.CvContactLeakStatusByHand),
	}
	for i, k := range kinds {
		leak.Kinds[i] = string(k)
	}
	if leak.Sent, err = asSent(sent[cv.ID]); err != nil {
		return err
	}
	if cv.BinnedAt == nil && !again {
		run, err := s.madeBy(ctx, q, cv)
		if err != nil {
			return err
		}
		if run != nil {
			if leak.CleaningSince, err = s.startCleaning(ctx, tx, tenantID, *run, cand, *reach); err != nil {
				return err
			}
		}
		if leak.CleaningSince != nil {
			leak.Status = string(api.CvContactLeakStatusCleaning)
		}
	}
	return q.InsertContactLeak(ctx, leak)
}

// startCleaning has a CV laid out again without the details and returns
// since when; not at all (nil) when it is a person's to do: its words are not
// kept, or someone is changing it (on the page or in the Word-like editor).
func (s *Service) startCleaning(ctx context.Context, tx pgx.Tx, tenantID string, run StudioCV, cand Candidate, reach api.StudioCvIdentity) (*time.Time, error) {
	if err := s.editable(ctx, tx, run); err != nil {
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeSTUDIOCVNOTEDITABLE {
			return nil, nil //nolint:nilnil // a person's to do
		}
		return nil, err
	}
	var cv map[string]any
	var levels []api.StudioCvBulletLevel
	if json.Unmarshal(run.Content, &cv) != nil || (len(run.BulletLevels) > 0 && json.Unmarshal(run.BulletLevels, &levels) != nil) {
		return nil, nil //nolint:nilnil,nilerr // a person's to do
	}
	q := store.New(tx)
	if changing, err := inOffice(ctx, q, *run.DocumentID); err != nil || changing {
		return nil, err
	}
	run, err := q.StartStudioCvCleaning(ctx, run.ID)
	if database.IsNoRows(err) {
		return nil, nil //nolint:nilnil // someone is changing it: a person's to do
	}
	if err != nil {
		return nil, err
	}
	return run.DraftSince, layOut(ctx, tx, tenantID, run, cv, levels, cand, reach, true)
}

// inOffice tells whether a CV is open in the Word-like editor, or an edit
// made there waits to be saved.
func inOffice(ctx context.Context, q *store.Queries, documentID string) (bool, error) {
	edit, err := q.GetOfficeEdit(ctx, documentID)
	if database.IsNoRows(err) {
		return false, nil
	}
	return edit.Kept || edit.State == officeStateOpen || edit.State == officeStateSaving, err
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
		return nil, nil //nolint:nilnil // not one of them
	}
	row, err := q.ContactLeak(ctx, *run.DocumentID)
	if database.IsNoRows(err) || (err == nil && row.Status == "asked") { // the details were asked for
		return nil, nil //nolint:nilnil // not one of them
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
	return len(contactsIn(fileText(contents), theirsOf(cand, own))) == 0, nil
}

// sentBefore is where a leaking CV went out, looked up the moment a clean file
// takes its place: a client may have opened their link since it was found.
func (s *Service) sentBefore(ctx context.Context, tx pgx.Tx, tenantID string, leak *leaking) ([]byte, error) {
	cvs, err := s.deps.Files.FormattedCVs(ctx, tx, []string{leak.DocumentID})
	if err != nil || len(cvs) == 0 {
		return leak.Sent, err
	}
	var known []SentCV
	if err := json.Unmarshal(leak.Sent, &known); err != nil {
		return nil, err
	}
	now, err := s.sentToClients(ctx, tx, tenantID, cvs, leak.FoundAt)
	if err != nil {
		return nil, err
	}
	return asSent(broughtUpToDate(known, now[leak.DocumentID], leak.FoundAt))
}

// noJobLeft tells whether a CV that had jobs has none once cleaned: each was
// a line of contact details, taken for the real ones.
func noJobLeft(before, after []byte) bool {
	jobs := func(content []byte) int {
		var cv struct {
			Jobs []json.RawMessage `json:"work_experiences"`
		}
		_ = json.Unmarshal(content, &cv) // not such a CV: none
		return len(cv.Jobs)
	}
	return jobs(before) > 0 && jobs(after) == 0
}

// cleaned records that a clean file took a CV's place, on client links too,
// and where it had gone by then (sentBefore). With no job left in it, it is a
// person's to do: the CV has to be formatted again.
func (s *Service) cleaned(ctx context.Context, tx pgx.Tx, q *store.Queries, leak *leaking, documentID string, sent []byte, noJob bool) error {
	status := api.CvContactLeakStatusCleaned
	if noJob {
		status = api.CvContactLeakStatusByHand
	}
	if err := q.ContactLeakCleaned(ctx, store.ContactLeakCleanedParams{DocumentID: leak.DocumentID, Status: string(status), CleanDocumentID: &documentID, Sent: sent}); err != nil {
		return err
	}
	if err := s.sent.ReplaceCV(ctx, tx, leak.DocumentID, documentID); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "cv.contact_cleaned", EntityType: "candidate", EntityID: leak.CandidateID, Changes: map[string]any{
		"documentId": documentID, "replaced": leak.DocumentID, "showed": leak.Kinds,
	}})
}
