package reports

// What is behind one activity number: the items themselves, newest first,
// with the candidates, contacts, companies and jobs named as the user may
// see them.

import (
	"context"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// MaxItems is the most items a list holds: the newest.
const MaxItems = 200

// Linked is an application's candidate and job.
type Linked struct{ CandidateID, JobID string }

// Record is a candidate, contact, company or job an item was about, as the
// user may see it.
type Record struct {
	Ref
	Name   string
	Detail *string // a candidate's current title; a contact's or a job's company
}

// ItemView is an item named for the user. Subject and Job are nil when not
// theirs to see (or since deleted).
type ItemView struct {
	Item
	ByName       string
	WithNames    []string // the names of the others credited (With)
	Subject, Job *Record
}

// ItemsReport is what is behind one activity number.
type ItemsReport struct {
	Period, Activity string
	From, To         time.Time
	Total            int // how many there are; Items holds the newest MaxItems
	Items            []ItemView
}

// ActivityItems lists what is behind one activity number in the week or month
// that day is in (today when nil), or from..to: userID's (everyone's the user may see when
// nil: a meeting several joined once), counted by the same rules as Activity. Only the user's own unless
// they may see the team's.
func (s *Service) ActivityItems(ctx context.Context, p authz.Principal, period string, day, from, to *time.Time, activity string, userID *string) (ItemsReport, error) {
	team := p.Can(api.PermissionReportsTeamRead)
	who := ""
	if userID != nil {
		who = *userID
	}
	if !team {
		if who != "" && who != p.UserID {
			return ItemsReport{}, apperr.New(api.ErrorCodeFORBIDDEN, "You may see only your own activity.")
		}
		who = p.UserID
	}
	d := s.today()
	if day != nil {
		d = *day
	}
	period, first, last, errs := RangeOf(period, d, from, to)
	if err := errs.Err(); err != nil {
		return ItemsReport{}, err
	}
	out := ItemsReport{Period: period, Activity: activity, From: first, To: last}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		categories, err := s.deps.Activity.Categories(ctx, tx)
		if err != nil {
			return err
		}
		if !ValidActivity(activity, categories) {
			return apperr.Validation(apperr.FieldErrors{{Field: "activity", Message: "is not an activity or one of the company's stage categories"}})
		}
		var by []string // the database reads only this person's where it can
		if who != "" {
			by = []string{who}
		}
		f, err := s.readFacts(ctx, tx, first, last, by)
		if err != nil {
			return err
		}
		var items []Item
		for _, it := range ItemsOf(f, s.dayOf) {
			if it.Activity == activity && (who == "" || it.By == who) {
				items = append(items, it)
			}
		}
		if who == "" { // everyone's: a meeting several joined is one, as in the team's total
			items = OncePerNote(items)
		}
		s.newestFirst(items)
		out.Total = len(items)
		if len(items) > MaxItems {
			items = items[:MaxItems]
		}
		out.Items, err = s.named(ctx, tx, p, items)
		return err
	})
	return out, tooMuch(err)
}

// newestFirst sorts items newest first; a screening call (a day, kept as its
// date at midnight UTC) comes at the end of its day in the company's time zone.
func (s *Service) newestFirst(items []Item) {
	key := func(it Item) time.Time {
		if it.DayOnly {
			return time.Date(it.At.Year(), it.At.Month(), it.At.Day()+1, 0, 0, 0, -1, s.loc)
		}
		return it.At
	}
	sort.SliceStable(items, func(i, j int) bool { return key(items[i]).After(key(items[j])) })
}

// named gives each item its candidate (from its application when it has
// none), its job, and the names of these and of who did it.
func (s *Service) named(ctx context.Context, tx pgx.Tx, p authz.Principal, items []Item) ([]ItemView, error) {
	var apps []string
	for _, it := range items {
		if it.ApplicationID != "" {
			apps = append(apps, it.ApplicationID)
		}
	}
	links, err := s.deps.Records.Applications(ctx, tx, apps)
	if err != nil {
		return nil, err
	}
	var refs []Ref
	users := map[string]bool{}
	may := mayRead(p)
	for i := range items {
		it := &items[i]
		if l, ok := links[it.ApplicationID]; ok {
			if it.Subject.ID == "" {
				it.Subject = Ref{"candidate", l.CandidateID}
			}
			if it.JobID == "" && it.Subject == (Ref{"candidate", l.CandidateID}) { // an email's job only for its own candidate
				it.JobID = l.JobID
			}
		}
		if it.Subject.ID != "" && may[it.Subject.Type] {
			refs = append(refs, it.Subject)
		}
		if it.JobID != "" && may["job"] {
			refs = append(refs, Ref{"job", it.JobID})
		}
		if it.By != "" { // a placement credited to no one
			users[it.By] = true
		}
		for _, id := range it.With {
			users[id] = true
		}
	}
	records, err := s.deps.Records.Names(ctx, tx, refs)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(users))
	for id := range users {
		ids = append(ids, id)
	}
	names, err := s.deps.Users.UserNames(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]ItemView, len(items))
	for i, it := range items {
		v := ItemView{Item: it, ByName: names[it.By], WithNames: make([]string, len(it.With))}
		for j, id := range it.With {
			v.WithNames[j] = names[id]
		}
		if it.By == p.UserID && v.ByName == "" {
			v.ByName = p.Name
		}
		if r, ok := records[it.Subject]; ok {
			v.Subject = &r
		}
		if r, ok := records[Ref{"job", it.JobID}]; ok {
			v.Job = &r
		}
		out[i] = v
	}
	return out, nil
}

// mayRead is which kinds of record the user may read, so a list names only
// those: reports alone do not open candidates, contacts, companies or jobs.
func mayRead(p authz.Principal) map[string]bool {
	return map[string]bool{
		"candidate": p.Can(api.PermissionCandidatesRead),
		"contact":   p.Can(api.PermissionContactsRead),
		"company":   p.Can(api.PermissionCompaniesRead),
		"job":       p.Can(api.PermissionJobsRead),
	}
}
