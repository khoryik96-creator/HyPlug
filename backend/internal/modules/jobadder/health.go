package jobadder

// hp jobadder-contacts (1.226.0): every JobAdder contact in the archive that
// is not live is scored by the health rules (domain_health.go) and given a
// bucket, kept in jobadder_contact_health for a release with triage, and
// reported. What it reads: each contact's record; the jobs that name them as
// their contact and the placements on those jobs (their history and when
// they were last active); their company's website (an email at another
// company's domain); every other contact (duplicates). Each email domain is
// asked once whether it receives mail (the contacts module's email check);
// no email is ever sent, and no AI runs.

import (
	"context"
	"io"
	"maps"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// EmailChecks are the contacts module's email check (internal/app).
type EmailChecks interface {
	// MailServer says whether a domain receives mail: found, none or failed (as the contacts module's).
	MailServer(ctx context.Context, domain string) string
	// CheckEmail is an address's status (valid, risky, invalid, unknown) and why, given its domain's mail server.
	CheckEmail(email, mailServer string) (string, []string)
}

// HealthOptions is one run of hp jobadder-contacts.
type HealthOptions struct {
	Tenant   string
	Rules    HealthRules
	NoDNS    bool // ask no mail server: an email well written is "not checked"
	DryRun   bool // score and report, keep nothing
	Progress io.Writer
}

// HealthReport is what the scoring found.
type HealthReport struct {
	Scored    int
	Buckets   map[string]int
	Reasons   []Counted // the reasons most often given, the most first
	Companies []Counted // the companies with the most contacts in moved or dead, the most first
	Domains   int       // email domains asked about
}

// Counted is a thing and how many.
type Counted struct {
	What  string
	Count int
}

// mailServerWorkers is how many domains are asked about at once.
const mailServerWorkers = 8

type archiveContact struct {
	recordID, jobadderID, sha string // sha: the record scored, so a newer extraction is scored again before a release sorts it
	c                         Contact
}

// ScoreContacts scores the archive's contacts that are not live (nor left
// out of Make live), as edited since.
func (s *Service) ScoreContacts(ctx context.Context, opts HealthOptions) (HealthReport, error) {
	if opts.Progress == nil {
		opts.Progress = io.Discard
	}
	p := authz.System(opts.Tenant)
	say := func(msg string) { _, _ = io.WriteString(opts.Progress, msg+"\n") }

	say("Reading companies, jobs and placements…")
	websites, names := map[string]string{}, map[string]string{}
	if err := s.eachArchiveRecord(ctx, p, "companies", func(r store.JobadderRecordsOfRow) {
		co := ReadCompany([]byte(r.Record))
		websites[r.JobadderID], names[r.JobadderID] = deref(co.Website), deref(co.Name)
	}); err != nil {
		return HealthReport{}, err
	}
	jobContact := map[string]string{} // JobAdder job id -> its contact's JobAdder id
	type history struct {
		jobs, placements int
		last             *time.Time
	}
	hist := map[string]*history{}
	of := func(contactID string) *history {
		h := hist[contactID]
		if h == nil {
			h = &history{}
			hist[contactID] = h
		}
		return h
	}
	if err := s.eachArchiveRecord(ctx, p, "jobs", func(r store.JobadderRecordsOfRow) {
		j := ReadJob([]byte(r.Record))
		if j.Contact.ID == "" {
			return
		}
		jobContact[r.JobadderID] = j.Contact.ID
		h := of(j.Contact.ID)
		h.jobs++
		h.last = newest(h.last, j.CreatedAt)
	}); err != nil {
		return HealthReport{}, err
	}
	if err := s.eachArchiveRecord(ctx, p, "placements", func(r store.JobadderRecordsOfRow) {
		pl := ReadPlacement([]byte(r.Record))
		contactID := jobContact[pl.Job.ID]
		if contactID == "" {
			return
		}
		h := of(contactID)
		h.placements++
		h.last = newest(h.last, pl.StartDate)
	}); err != nil {
		return HealthReport{}, err
	}

	say("Reading contacts…")
	var contacts []archiveContact
	byEmail, byName := map[string]int{}, map[string]int{}
	chosen := idSet{} // companies in HyPlug someone put a waiting contact on
	if err := s.eachArchiveRecord(ctx, p, "contacts", func(r store.JobadderRecordsOfRow) {
		if r.SetAside { // left out of Make live: neither scored nor anyone's duplicate
			return
		}
		c := ReadContact([]byte(r.Record))
		if e := strings.ToLower(strings.TrimSpace(deref(c.Email))); e != "" {
			byEmail[e]++
		}
		if n := nameKey(c); n != "" {
			byName[n]++
		}
		if r.TargetID == nil { // live ones are HyPlug's: never scored
			contacts = append(contacts, archiveContact{recordID: r.ID, jobadderID: r.JobadderID, sha: r.RecordSha256, c: c})
			if c.Company.InHyPlug() {
				chosen.add(c.Company.ID)
			}
		}
	}); err != nil {
		return HealthReport{}, err
	}
	if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		there, err := s.deps.Clients.CompaniesNamed(ctx, tx, slices.Collect(maps.Keys(chosen)))
		for _, co := range there {
			websites[co.ID], names[co.ID] = deref(co.Detail), co.Name
		}
		return err
	}); err != nil {
		return HealthReport{}, err
	}

	servers := map[string]string{}
	if !opts.NoDNS && s.deps.Emails != nil {
		var domains []string
		for _, ac := range contacts {
			if d := emailDomainOf(deref(ac.c.Email)); d != "" && servers[d] == "" {
				servers[d] = "?"
				domains = append(domains, d)
			}
		}
		say("Asking " + strconv.Itoa(len(domains)) + " email domains whether they receive mail…")
		s.askMailServers(ctx, domains, servers)
	}

	report := HealthReport{Buckets: map[string]int{}, Domains: len(servers)}
	reasons, companies := map[string]int{}, map[string]int{}
	type scored struct {
		recordID, sha string
		h             Health
		f             ContactFacts
	}
	all := make([]scored, 0, len(contacts))
	for _, ac := range contacts {
		email := strings.TrimSpace(deref(ac.c.Email))
		f := ContactFacts{FirstName: ac.c.FirstName, LastName: ac.c.LastName, Email: email,
			CompanyName: names[ac.c.Company.ID], CompanyWebsite: websites[ac.c.Company.ID]}
		if ac.c.Company.Name != nil && f.CompanyName == "" {
			f.CompanyName = *ac.c.Company.Name
		}
		f.EmailStatus, f.EmailReasons = s.emailStatus(email, servers, opts.NoDNS)
		if h := hist[ac.jobadderID]; h != nil {
			f.Jobs, f.Placements, f.LastActive = h.jobs, h.placements, h.last
		}
		f.LastActive = newest(newest(f.LastActive, ac.c.CreatedAt), ac.c.UpdatedAt)
		if e := strings.ToLower(email); e != "" && byEmail[e] > 1 {
			f.Duplicates = byEmail[e] - 1
		} else if n := nameKey(ac.c); n != "" && byName[n] > 1 {
			f.Duplicates = byName[n] - 1
		}
		h := ContactHealth(f, opts.Rules)
		all = append(all, scored{recordID: ac.recordID, sha: ac.sha, h: h, f: f})
		report.Buckets[h.Bucket]++
		for _, r := range h.Reasons {
			reasons[reasonKind(r)]++
		}
		if (h.Bucket == BucketMoved || h.Bucket == BucketDead) && f.CompanyName != "" {
			companies[f.CompanyName]++
		}
	}
	report.Scored = len(all)
	report.Reasons = top(reasons, 10)
	report.Companies = top(companies, 10)
	if opts.DryRun {
		return report, nil
	}

	say("Keeping the scores…")
	if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		return store.New(tx).DropLiveJobadderContactHealth(ctx) // those made live since are HyPlug's
	}); err != nil {
		return report, err
	}
	for start := 0; start < len(all); start += batchSize {
		batch := all[start:min(start+batchSize, len(all))]
		if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
			q := store.New(tx)
			for _, sc := range batch {
				var last pgtype.Date
				if sc.f.LastActive != nil {
					last = pgtype.Date{Time: time.Date(sc.f.LastActive.Year(), sc.f.LastActive.Month(), sc.f.LastActive.Day(), 0, 0, 0, 0, time.UTC), Valid: true}
				}
				if err := q.PutJobadderContactHealth(ctx, store.PutJobadderContactHealthParams{RecordID: sc.recordID, Bucket: sc.h.Bucket,
					Score: int16(sc.h.Score), Reasons: sc.h.Reasons, EmailStatus: sc.f.EmailStatus, LastActive: last, //nolint:gosec // 0 to 100
					Jobs: int32(sc.f.Jobs), Placements: int32(sc.f.Placements), RecordSha256: sc.sha}); err != nil { //nolint:gosec // counts
					return err
				}
			}
			return nil
		}); err != nil {
			return report, err
		}
	}
	return report, database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		return s.audit(ctx, tx, "jobadder.contacts_scored", "jobadder_import", opts.Tenant, map[string]any{
			"scored": report.Scored, "keep": report.Buckets[BucketKeep], "check": report.Buckets[BucketCheck],
			"moved": report.Buckets[BucketMoved], "dead": report.Buckets[BucketDead],
			"recentYears": opts.Rules.RecentYears, "deadYears": opts.Rules.DeadYears})
	})
}

// eachArchiveRecord hands every archive record of an entity to fn, a page at a time.
func (s *Service) eachArchiveRecord(ctx context.Context, p authz.Principal, entity string, fn func(r store.JobadderRecordsOfRow)) error {
	after := ""
	for {
		var rows []store.JobadderRecordsOfRow
		if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
			var err error
			rows, err = store.New(tx).JobadderRecordsOf(ctx, store.JobadderRecordsOfParams{Entity: entity, AfterID: after, RowLimit: 1000})
			return err
		}); err != nil {
			return err
		}
		for _, r := range rows {
			fn(r)
		}
		if len(rows) < 1000 {
			return nil
		}
		after = rows[len(rows)-1].ID
	}
}

// askMailServers asks each domain once, a few at a time.
func (s *Service) askMailServers(ctx context.Context, domains []string, servers map[string]string) {
	var mu sync.Mutex
	work := make(chan string)
	var wg sync.WaitGroup
	for range mailServerWorkers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for d := range work {
				got := s.deps.Emails.MailServer(ctx, d)
				mu.Lock()
				servers[d] = got
				mu.Unlock()
			}
		}()
	}
	for _, d := range domains {
		work <- d
	}
	close(work)
	wg.Wait()
}

// emailStatus is an address's status as the health rules read it.
func (s *Service) emailStatus(email string, servers map[string]string, noDNS bool) (string, []string) {
	if email == "" {
		return EmailNone, nil
	}
	if s.deps.Emails == nil {
		return EmailUnknown, nil
	}
	server := servers[emailDomainOf(email)]
	if noDNS || server == "" || server == "?" {
		server = "failed" // not asked: well written, still "not checked"
	}
	status, reasons := s.deps.Emails.CheckEmail(email, server)
	if status == EmailUnknown {
		return EmailUnknown, nil // "email not checked" says it
	}
	return status, reasons
}

func nameKey(c Contact) string {
	n := strings.ToLower(strings.Join(strings.Fields(c.FirstName+" "+c.LastName), " "))
	if n == "" || c.Company.ID == "" {
		return ""
	}
	return n + "|" + c.Company.ID
}

func newest(a, b *time.Time) *time.Time {
	switch {
	case a == nil:
		return b
	case b == nil || a.After(*b):
		return a
	}
	return b
}

// reasonKind groups reasons that differ only in their details ("nothing since 2019", "nothing since 2018").
func reasonKind(r string) string {
	for _, k := range []struct{ prefix, kind string }{
		{"nothing since", "nothing for years"}, {"quiet since", "quiet for a while"}, {"active in the last", "active lately"},
		{"the domain ", "the email's domain does not receive mail"}, {"a personal email", "a personal email"},
		{"the email is at ", "an email at another company's domain"}, {"also in JobAdder", "in JobAdder more than once"},
		{"only one name", "only one name"}, {"digits in the name", "digits in the name"}, {"gave ", "gave jobs"},
	} {
		if strings.HasPrefix(r, k.prefix) {
			return k.kind
		}
	}
	if strings.HasSuffix(r, "on their jobs") {
		return "placements on their jobs"
	}
	if strings.Contains(r, "looks like a role or a company") {
		return "a role or company for a name"
	}
	if strings.Contains(r, "is not a name") {
		return "no real name"
	}
	return r
}

func top(m map[string]int, n int) []Counted {
	out := make([]Counted, 0, len(m))
	for k, v := range m {
		out = append(out, Counted{What: k, Count: v})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].What < out[j].What
	})
	return out[:min(n, len(out))]
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
