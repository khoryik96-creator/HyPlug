package app

// The JobAdder archive's view of other modules (1.196.0): Bring into HyPlug
// goes through the candidates module's one duplicate check, and keeps an
// archive person's résumés as CVs through the documents module; the import
// finds or makes companies and contacts, and makes jobs and placements,
// through their modules.

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/bin"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/settings"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type jobadderCandidates struct{ c *candidates.Module }

func (j jobadderCandidates) BringIn(ctx context.Context, tx pgx.Tx, p authz.Principal, in jobadder.Incoming, others ...jobadder.Incoming) (jobadder.Brought, error) {
	records := make([]candidates.Archived, len(others))
	for i, o := range others {
		records[i] = archivedOf(o)
	}
	b, err := j.c.BringIn(ctx, tx, p, archivedOf(in), records...)
	return jobadder.Brought{CandidateID: b.CandidateID, Joined: b.Joined, By: b.By, Filled: b.Filled, Flagged: b.Flagged}, err
}

func archivedOf(in jobadder.Incoming) candidates.Archived {
	return candidates.Archived{FirstName: in.FirstName, LastName: in.LastName, KnownName: in.KnownName, Email: in.Email,
		Phone: in.Phone, AltPhone: in.AltPhone, LinkedinURL: in.LinkedinURL, CurrentTitle: in.CurrentTitle,
		CurrentCompany: in.CurrentCompany, Location: in.Location, Extras: extrasOf(in.Extras)}
}

func extrasOf(e jobadder.Extras) candidates.Extras {
	out := candidates.Extras{Skills: e.Skills}
	if w := e.Work; w != nil {
		out.WorkAuthorization = &candidates.WorkAuthorization{Status: w.Status}
		if w.Basis != "" {
			out.WorkAuthorization.Basis = &w.Basis
		}
		if w.Note != "" {
			out.WorkAuthorization.Note = &w.Note
		}
	}
	if c := e.Current; c != nil {
		out.Current = &candidates.SalaryAmount{Amount: c.Amount, Currency: c.Currency, Period: c.Period}
	}
	if x := e.Expected; x != nil {
		out.Expected = &candidates.SalaryRange{Min: x.Min, Max: x.Max, Currency: x.Currency, Period: x.Period}
	}
	return out
}

func (j jobadderCandidates) GiveExtras(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records ...jobadder.Extras) ([]string, bool, error) {
	theirs := make([]candidates.Extras, len(records))
	for i, r := range records {
		theirs[i] = extrasOf(r)
	}
	return j.c.GiveExtras(ctx, tx, p, candidateID, theirs...)
}

// InHyPlug says who archive people already are, by the one duplicate
// check's rules (1.205.0).
func (j jobadderCandidates) InHyPlug(ctx context.Context, tx pgx.Tx, people []jobadder.Looking) ([]jobadder.Match, error) {
	looking := make([]candidates.Looking, len(people))
	for i, p := range people {
		looking[i] = candidates.Looking(p)
	}
	found, err := j.c.ArchiveMatches(ctx, tx, looking)
	out := make([]jobadder.Match, len(found))
	for i, m := range found {
		out[i] = jobadder.Match{CandidateID: m.ID, CandidateName: m.Name, By: m.By, Possible: m.Possible}
	}
	return out, err
}

func (jobadderCandidates) SameName(a, b string) bool    { return candidates.SameName(a, b) }
func (jobadderCandidates) AnotherName(a, b string) bool { return candidates.AnotherName(a, b) }

func (j jobadderCandidates) WhoIs(ctx context.Context, tx pgx.Tx, candidateID string) (jobadder.Looking, error) {
	who, err := j.c.WhoIs(ctx, tx, candidateID)
	return jobadder.Looking(who), err
}

func (j jobadderCandidates) HoldMerging(ctx context.Context, tx pgx.Tx, candidateID string) (bool, error) {
	return j.c.HoldMerging(ctx, tx, candidateID)
}

func (j jobadderCandidates) MergedIn(ctx context.Context, tx pgx.Tx, candidateID string) ([]json.RawMessage, error) {
	return j.c.MovedInto(ctx, tx, candidateID, "jobadder")
}

type jobadderDocuments struct {
	d   *documents.Module
	bin *bin.Module
}

// AddCV keeps a file as one of the candidate's CVs (its document id); one
// the profile has no room for, of a kind HyPlug does not take, too large to
// upload, or with a virus in it stays on the archive page (""). It came
// with an import: no paid AI reads it (documents.AddImported).
func (j jobadderDocuments) AddCV(ctx context.Context, tx pgx.Tx, tenantID, candidateID string, cv jobadder.CVIn) (jobadder.CVKept, func(), error) {
	if int64(len(cv.Data)) > j.d.MaxUploadBytes() {
		return jobadder.CVKept{}, nil, nil
	}
	added, undo, err := j.d.AddImported(ctx, tx, tenantID, candidateID, "original", cv.FileName, cv.Data,
		documents.Imported{TextSHA256: cv.Known.TextSHA256, Answers: cv.Known.Answers, Waited: cv.Waited,
			Place: &documents.Place{At: cv.Dated, Behind: cv.Behind}, Over: cv.Over, Under: cv.Under, Replace: cv.Replace})
	var e *apperr.Error
	if errors.As(err, &e) {
		switch e.Code {
		case api.ErrorCodeDOCUMENTLIMIT, api.ErrorCodeFILELIMIT, api.ErrorCodeUNSUPPORTEDMEDIATYPE, api.ErrorCodeFILEINFECTED:
			return jobadder.CVKept{}, undo, nil
		default: // any other refusal stops the bring-in
		}
	}
	if err != nil {
		return jobadder.CVKept{}, undo, err
	}
	return jobadder.CVKept{ID: added.ID, Added: added.New, Replaced: added.Replaced}, undo, nil
}

func (j jobadderDocuments) CountAgain(ctx context.Context, tx pgx.Tx, tenantID string, ids []string) error {
	return j.d.CountAgain(ctx, tx, tenantID, ids)
}

func (j jobadderDocuments) OwnerOf(ctx context.Context, tx pgx.Tx, id string) (string, error) {
	owner, _, err := j.d.DocumentOwner(ctx, tx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return owner, err
}

func (j jobadderDocuments) RestoreReplaced(ctx context.Context, tx pgx.Tx, ids []string) error {
	for _, id := range ids {
		if _, err := j.bin.RestoreReplaced(ctx, tx, id); err != nil {
			return err
		}
	}
	return nil
}

func (j jobadderDocuments) MoveCVs(ctx context.Context, tx pgx.Tx, fromID, toID string, ids []string) error {
	return j.d.MoveCVs(ctx, tx, fromID, toID, ids)
}

func (j jobadderDocuments) GiveAnswers(ctx context.Context, tx pgx.Tx, tenantID, documentID string, known jobadder.Answered) error {
	return j.d.GiveAnswers(ctx, tx, tenantID, documentID, documents.Imported{TextSHA256: known.TextSHA256, Answers: known.Answers})
}

func (j jobadderDocuments) ImportedWaiting(ctx context.Context, tx pgx.Tx) (int, error) {
	return j.d.ImportedWaiting(ctx, tx)
}

// jobadderClients finds or makes JobAdder's companies and contacts through
// the companies and contacts modules' duplicate rules.
type jobadderClients struct {
	co *companies.Module
	ct *contacts.Module
	st *settings.Module
}

func importedCompany(in jobadder.CompanyIn) companies.ImportedCompany {
	return companies.ImportedCompany{Name: in.Name, Website: in.Website, LinkedinURL: in.LinkedinURL, Phone: in.Phone, CreatedAt: in.CreatedAt}
}

func importedContact(in jobadder.ContactIn) contacts.ImportedContact {
	return contacts.ImportedContact{CompanyID: in.CompanyID, FirstName: in.FirstName, LastName: in.LastName,
		Title: in.Title, Email: in.Email, Phone: in.Phone, Mobile: in.Mobile, CreatedAt: in.CreatedAt}
}

// matchedBy is what matched, in the archive's words (the Bin above all).
func matchedBy(by string) string {
	if by == companies.MatchedInBin || by == contacts.MatchedInBin {
		return jobadder.InBin
	}
	return by
}

func (j jobadderClients) Company(ctx context.Context, tx pgx.Tx, in jobadder.CompanyIn) (string, string, error) {
	id, by, err := j.co.ImportCompany(ctx, tx, importedCompany(in))
	return id, matchedBy(by), err
}

func (j jobadderClients) Contact(ctx context.Context, tx pgx.Tx, in jobadder.ContactIn) (string, string, error) {
	id, by, err := j.ct.ImportContact(ctx, tx, importedContact(in))
	return id, matchedBy(by), err
}

func (j jobadderClients) FindCompanies(ctx context.Context, tx pgx.Tx, ins []jobadder.CompanyIn) ([]jobadder.InPlace, error) {
	if len(ins) == 0 {
		return nil, nil
	}
	in := make([]companies.ImportedCompany, len(ins))
	for i, c := range ins {
		in[i] = importedCompany(c)
	}
	found, err := j.co.MatchImportedCompanies(ctx, tx, in)
	out := make([]jobadder.InPlace, len(found))
	for i, f := range found {
		out[i] = jobadder.InPlace{ID: f.ID, By: matchedBy(f.By)}
	}
	return out, err
}

func (j jobadderClients) FindContacts(ctx context.Context, tx pgx.Tx, ins []jobadder.ContactIn) ([]jobadder.InPlace, error) {
	if len(ins) == 0 {
		return nil, nil
	}
	in := make([]contacts.ImportedContact, len(ins))
	for i, c := range ins {
		in[i] = importedContact(c)
	}
	found, err := j.ct.MatchImportedContacts(ctx, tx, in)
	out := make([]jobadder.InPlace, len(found))
	for i, f := range found {
		out[i] = jobadder.InPlace{ID: f.ID, By: matchedBy(f.By)}
	}
	return out, err
}

func (j jobadderClients) CompaniesNamed(ctx context.Context, tx pgx.Tx, ids []string) ([]jobadder.Named, error) {
	return j.companies(ctx, tx, true, ids, len(ids))
}

func (j jobadderClients) SearchCompanies(ctx context.Context, tx pgx.Tx, words []string, limit int) ([]jobadder.Named, error) {
	return j.companies(ctx, tx, false, words, limit)
}

func (j jobadderClients) companies(ctx context.Context, tx pgx.Tx, byID bool, wanted []string, limit int) ([]jobadder.Named, error) {
	if limit == 0 {
		return nil, nil
	}
	found, err := j.co.CompaniesToPutOn(ctx, tx, byID, wanted, limit)
	out := make([]jobadder.Named, len(found))
	for i, c := range found {
		out[i] = jobadder.Named{ID: c.ID, Name: c.Name, Detail: c.Website}
	}
	return out, err
}

func (j jobadderClients) ContactsNamed(ctx context.Context, tx pgx.Tx, ids []string) ([]jobadder.Named, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	found, err := j.ct.Briefs(ctx, tx, ids)
	out := make([]jobadder.Named, 0, len(found))
	for id, b := range found {
		out = append(out, jobadder.Named{ID: id, Name: b.Name, Detail: b.Title, CompanyID: b.CompanyID})
	}
	return out, err
}

func (j jobadderClients) SearchContacts(ctx context.Context, tx pgx.Tx, companyID string, words []string, limit int) ([]jobadder.Named, error) {
	found, err := j.ct.ContactsToName(ctx, tx, companyID, words, limit)
	out := make([]jobadder.Named, len(found))
	for i, c := range found {
		out[i] = jobadder.Named{ID: c.ID, Name: c.Name, Detail: c.Title, CompanyID: companyID}
	}
	return out, err
}

// CheckCompany is the company form's checks.
func (jobadderClients) CheckCompany(in jobadder.CompanyIn) (jobadder.CompanyIn, apperr.FieldErrors) {
	d, errs := companies.Normalize(companies.Details{Name: in.Name, Website: in.Website, Phone: in.Phone, Category: in.Category,
		LinkedinURL: in.LinkedinURL, Industry: in.Industry, Size: in.Size, Address: in.Address, City: in.City, Country: in.Country, About: in.About})
	in.Name, in.Website, in.Phone, in.Category, in.LinkedinURL, in.Industry = d.Name, d.Website, d.Phone, d.Category, d.LinkedinURL, d.Industry
	in.Size, in.Address, in.City, in.Country, in.About = d.Size, d.Address, d.City, d.Country, d.About
	return in, errs
}

// Categories are the agency's company categories (Settings), without
// Unknown: that is having none.
func (j jobadderClients) Categories(ctx context.Context, tx pgx.Tx) ([]jobadder.Category, error) {
	list, err := j.st.Choices(ctx, tx, "company_category")
	out := make([]jobadder.Category, 0, len(list))
	for _, o := range list {
		if o.Key != settings.UnknownCategory {
			out = append(out, jobadder.Category{Key: o.Key, Label: o.Label})
		}
	}
	return out, err
}

// FillCompany puts what else is known of a company in what is empty of it.
func (j jobadderClients) FillCompany(ctx context.Context, tx pgx.Tx, companyID string, in jobadder.CompanyIn) ([]string, bool, error) {
	filled, err := j.co.FillImported(ctx, tx, companyID, companies.ImportedDetails{Category: in.Category, Website: in.Website,
		LinkedinURL: in.LinkedinURL, Industry: in.Industry, Size: in.Size, Phone: in.Phone, Address: in.Address, City: in.City,
		Country: in.Country, About: in.About})
	if errors.Is(err, companies.ErrNotThere) {
		return nil, false, nil
	}
	return filled, true, err
}

func (j jobadderClients) AddCompanyFile(ctx context.Context, tx pgx.Tx, tenantID, companyID, section, fileName string, data []byte) (string, func(), error) {
	return j.co.AddImportedDocument(ctx, tx, tenantID, companyID, section, fileName, data)
}

// CheckContact is the contact form's checks (its title is the archive's position).
func (jobadderClients) CheckContact(in jobadder.ContactIn) (jobadder.ContactIn, apperr.FieldErrors) {
	d, errs := contacts.Normalize(contacts.Details{FirstName: in.FirstName, LastName: in.LastName, Title: in.Title, Email: in.Email,
		Phone: in.Phone, Mobile: in.Mobile})
	in.FirstName, in.LastName, in.Title, in.Email, in.Phone, in.Mobile = d.FirstName, d.LastName, d.Title, d.Email, d.Phone, d.Mobile
	for i := range errs {
		if errs[i].Field == "title" {
			errs[i].Field = "position"
		}
	}
	return in, errs
}

// jobadderBin says which companies, contacts and jobs are in HyPlug's Bin.
type jobadderBin struct {
	co *companies.Module
	ct *contacts.Module
	j  *jobs.Module
}

func (b jobadderBin) InBin(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error) {
	out := map[string]bool{}
	if len(ids) == 0 {
		return out, nil
	}
	for _, binned := range []func(context.Context, pgx.Tx, []string) ([]string, error){b.co.InBin, b.ct.InBin, b.j.InBin} {
		found, err := binned(ctx, tx, ids)
		if err != nil {
			return nil, err
		}
		for _, id := range found {
			out[id] = true
		}
	}
	return out, nil
}

type jobadderJobs struct {
	j        *jobs.Module
	matching *matching.Module
}

// ImportJob writes the job, and notes it as it reads now: thousands made
// live at once never each have the AI check their possible candidates.
func (j jobadderJobs) ImportJob(ctx context.Context, tx pgx.Tx, id string, version int, in jobadder.JobIn) (string, int, bool, error) {
	newID, v, changed, err := j.j.ImportJob(ctx, tx, id, version, jobs.ImportedJob{CompanyID: in.CompanyID, ContactID: in.ContactID, Title: in.Title,
		Status: in.Status, SourceStatus: in.SourceStatus, Location: in.Location, Description: in.Description, CreatedAt: in.CreatedAt})
	if err == nil && (changed || id == "") {
		err = j.matching.NoteImported(ctx, tx, newID)
	}
	return newID, v, changed, err
}

func (j jobadderJobs) JobsThere(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error) {
	out := map[string]bool{}
	if len(ids) == 0 {
		return out, nil
	}
	found, err := j.j.Briefs(ctx, tx, ids)
	for id := range found {
		out[id] = true
	}
	return out, err
}

// CheckJob is the job form's checks.
func (jobadderJobs) CheckJob(in jobadder.JobIn) (jobadder.JobIn, apperr.FieldErrors) {
	d, errs := jobs.Normalize(jobs.Details{Title: in.Title, Status: in.Status, Location: in.Location, Description: in.Description})
	in.Title, in.Status, in.Location, in.Description = d.Title, d.Status, d.Location, d.Description
	return in, errs
}

type jobadderPlacements struct{ p *placements.Module }

func (j jobadderPlacements) ImportPlacement(ctx context.Context, tx pgx.Tx, id string, in jobadder.PlacementIn) (string, error) {
	m := in.Money
	out := placements.ImportedPlacement{JobID: in.JobID, PersonID: in.PersonID, CandidateName: in.CandidateName, SourceStatus: in.SourceStatus,
		Status: in.Status, StartDate: in.StartDate, EndDate: in.EndDate, GuaranteeDays: in.GuaranteeDays, JobTitle: in.JobTitle,
		CompanyName: in.CompanyName, JobType: in.JobType, CreatedAt: in.CreatedAt, FeeAmount: m.FeeAmount, FeePercent: m.FeePercent,
		FeeCurrency: m.FeeCurrency, SalaryAndFeeOK: m.SalaryAmount != nil || m.FeeAmount != nil}
	if m.SalaryAmount != nil {
		out.Salary = &placements.Salary{Amount: *m.SalaryAmount, Currency: *m.SalaryCurrency, Period: *m.SalaryPeriod}
	}
	return j.p.ImportPlacement(ctx, tx, id, out)
}

func (j jobadderPlacements) ArchivePeopleInUse(ctx context.Context, tx pgx.Tx) ([]string, error) {
	return j.p.ArchivePeopleInUse(ctx, tx)
}

// placementArchive names imported placements' people from the archive.
type placementArchive struct{ a *jobadder.Module }

func (p placementArchive) People(ctx context.Context, tx pgx.Tx, ids []string) (map[string]placements.ArchivePerson, error) {
	named, err := p.a.People(ctx, tx, ids)
	out := make(map[string]placements.ArchivePerson, len(named))
	for id, n := range named {
		out[id] = placements.ArchivePerson{Name: n.Name, CandidateID: n.CandidateID}
	}
	return out, err
}

// jobadderEmails: the contacts module's email check, for migrated contacts' health (1.226.0).
type jobadderEmails struct{ contacts *contacts.Module }

func (a jobadderEmails) MailServer(ctx context.Context, domain string) string {
	return a.contacts.MailServer(ctx, domain)
}

func (jobadderEmails) CheckEmail(email, mailServer string) (string, []string) {
	return contacts.CheckEmail(email, mailServer)
}
