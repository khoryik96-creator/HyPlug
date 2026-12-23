package intake

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/intake/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// Service holds the intake use cases.
type Service struct {
	pool *pgxpool.Pool
	deps Deps
}

// Item is one imported file as the user sees it.
type Item struct {
	ID, FileName, Status string
	CandidateID          *string
	CandidateName        *string // nil when none, or one the user may not see
	Error                *string
	UpdatedAt            time.Time
}

// Import is an import with its files.
type Import struct {
	ID, Source string
	CreatedAt  time.Time
	Items      []Item
}

// AIUse is about what reading files files would take of the month's AI, for
// the page to say before they start (aiuse.go).
func (s *Service) AIUse(ctx context.Context, p authz.Principal, files int) (AIUse, error) {
	var out AIUse
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		cost, err := s.deps.Cost.ReadingCVs(ctx, tx, p.TenantID)
		out = UseOf(files, cost)
		return err
	})
	return out, err
}

// Create starts an import whose candidates get source; free: the free rules
// alone read its files (1.254.13).
func (s *Service) Create(ctx context.Context, p authz.Principal, source string, free bool) (Import, error) {
	var out Import
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		ok, err := s.deps.Sources.HasOption(ctx, tx, "candidate_source", source)
		if err != nil {
			return err
		}
		if !ok {
			return apperr.Validation(apperr.FieldErrors{{Field: "source", Message: "is not one of your company's sources (Settings)"}})
		}
		row, err := store.New(tx).InsertImport(ctx, store.InsertImportParams{Source: source, ReadFree: free})
		if err != nil {
			return err
		}
		out = Import{ID: row.ID, Source: row.Source, CreatedAt: row.CreatedAt, Items: []Item{}}
		return audit.Record(ctx, tx, audit.Entry{Action: "cv_import.started", EntityType: "cv_import", EntityID: row.ID, Changes: map[string]any{"source": source, "readFree": free}})
	})
	return out, err
}

// AddFile adds one file to an import: a candidate named after it, owned by
// the user, with the file read like any CV. A file that is not a CV file is
// recorded as failed (the import shows it), and makes no candidate.
// linkedinURL ("" none) is the LinkedIn profile the file was saved from: the
// candidate gets it, and when a candidate already has that profile the file
// is a duplicate linked to them (1.150.0). Who sent it is never asked: only
// the CV says who they are (1.220.1).
func (s *Service) AddFile(ctx context.Context, p authz.Principal, importID, fileName, linkedinURL string, data []byte) (Item, error) {
	if linkedinURL != "" {
		url, ok := ProfileURL(linkedinURL)
		if !ok {
			return Item{}, apperr.Validation(apperr.FieldErrors{{Field: "linkedinUrl", Message: "is not a LinkedIn profile address, e.g. linkedin.com/in/name"}})
		}
		linkedinURL = url
	}
	var out Item
	var undo func()
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		imp, err := q.GetImport(ctx, importID)
		if database.IsNoRows(err) {
			return apperr.NotFound("CV import")
		}
		if err != nil {
			return err
		}
		params := store.InsertItemParams{ImportID: importID, FileName: fileName, Status: Reading}
		sameOwner, sameName, sameFile, same, err := s.deps.Documents.SameCV(ctx, tx, data)
		if err != nil {
			return err
		}
		profileOwner := ""
		if linkedinURL != "" { // held until this ends: the same profile imported at once waits, then finds this one
			if profileOwner, err = s.deps.Candidates.WithLinkedin(ctx, tx, linkedinURL); err != nil {
				return err
			}
		}
		switch {
		case !s.deps.Documents.IsCVFile(fileName, data): // recorded, so the import shows it; no candidate
			msg := "Not a CV file that can be read: PDF, Word, text (.txt, .rtf, .odt) or a picture (PNG, JPG, TIFF, BMP, WEBP)."
			params.Status, params.Error = Failed, &msg
		case profileOwner != "": // a candidate already has this LinkedIn profile: skipped, linked to them
			names, err := s.deps.Candidates.Names(ctx, tx, []string{profileOwner})
			if err != nil {
				return err
			}
			msg := clip(SameProfile(names[profileOwner]))
			params.Status, params.Error, params.CandidateID = Duplicate, &msg, &profileOwner
		case same: // exactly a CV already here: skipped, linked to whose it is
			msg := clip("Already in HyPlug: the same file as " + sameName + "'s CV (" + sameFile + "). Skipped.")
			params.Status, params.Error, params.CandidateID = Duplicate, &msg, &sameOwner
		default:
			owner := p.UserID
			candidateID, err := s.deps.Candidates.CreatePlaceholder(ctx, tx, fileName, imp.Source, linkedinURL, &owner)
			if err != nil {
				return err
			}
			add := s.deps.Documents.AddFileAs
			if imp.ReadFree {
				add = s.deps.Documents.AddFree
			}
			docID, u, err := add(ctx, tx, p.TenantID, candidateID, documentSource(imp.Source), fileName, data)
			undo = u
			if err != nil {
				return err
			}
			params.DocumentID, params.CandidateID = &docID, &candidateID
		}
		row, err := q.InsertItem(ctx, params)
		if err != nil {
			return err
		}
		names := map[string]string{}
		if row.CandidateID != nil { // named after the file until read
			if names, err = s.deps.Candidates.Names(ctx, tx, []string{*row.CandidateID}); err != nil {
				return err
			}
		}
		out = itemFromRow(row, names)
		changes := map[string]any{"status": params.Status}
		if linkedinURL != "" {
			changes["linkedinUrl"] = linkedinURL
		}
		if profileOwner != "" && params.Status == Duplicate {
			changes["duplicateOf"] = profileOwner // the candidate who has the profile (an id only)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "cv_import.file_added", EntityType: "cv_import", EntityID: importID, Changes: changes})
	})
	if err != nil && undo != nil {
		undo()
	}
	return out, err
}

// LinkedinOwner is who already has a LinkedIn profile: found is true when
// any candidate in the company has it; id and name are given only when the
// user may see them (nil otherwise).
type LinkedinOwner struct {
	Found    bool
	ID, Name *string
}

// CheckLinkedin says whether a LinkedIn profile is in HyPlug already,
// across the whole company as AddFile checks it, before its PDF is saved.
// It changes nothing (no audit entry).
func (s *Service) CheckLinkedin(ctx context.Context, p authz.Principal, raw string) (LinkedinOwner, error) {
	url, ok := ProfileURL(raw)
	if !ok {
		return LinkedinOwner{}, apperr.Validation(apperr.FieldErrors{{Field: "linkedinUrl", Message: "is not a LinkedIn profile address, e.g. linkedin.com/in/name"}})
	}
	var out LinkedinOwner
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		owner, err := s.deps.Candidates.WithLinkedin(ctx, tx, url) // an import of it under way is waited for
		if err != nil || owner == "" {
			return err
		}
		names, err := s.deps.Candidates.Names(ctx, tx, []string{owner})
		if err != nil {
			return err
		}
		out = LinkedinOwner{Found: true}
		if name := names[owner]; name != "" {
			out.ID, out.Name = &owner, &name
		}
		return nil
	})
	return out, err
}

// documentSource is the document's source for a candidate source: a
// LinkedIn import's files are LinkedIn PDFs.
func documentSource(candidateSource string) string {
	if candidateSource == "linkedin" {
		return "linkedin"
	}
	return "original"
}

// readDone handles the end of reading an imported file.
func (s *Service) readDone(ctx context.Context, tx pgx.Tx, documentID string, profile *api.ParsedProfile) error {
	q := store.New(tx)
	item, err := q.ReadingItemByDocument(ctx, &documentID)
	if database.IsNoRows(err) {
		return nil // not an imported file, or already done
	}
	if err != nil {
		return err
	}
	finish := store.FinishItemParams{ID: item.ID, Status: Unread, CandidateID: item.CandidateID}
	if profile != nil && item.CandidateID != nil {
		// A problem here must not undo the CV's reading (this runs in its
		// transaction): the file is then shown as one to fill in by hand.
		status, candidateID, err := s.fill(ctx, tx, *item.CandidateID, item.Merged, *profile)
		if err != nil {
			logx.From(ctx).Warn("an imported CV could not fill its candidate in", "item_id", item.ID, "error", err)
			msg := "The details read from the file could not be saved: fill them in."
			finish.Error = &msg
		} else {
			finish.Status, finish.CandidateID = status, &candidateID
		}
	}
	if err := q.FinishItem(ctx, finish); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{
		Action: "cv_import.file_read", EntityType: "cv_import", EntityID: item.ImportID, Changes: map[string]any{"status": finish.Status},
	})
}

// fill fills the file's candidate in from the CV, or merges them into the
// candidate already here (the one duplicate check), in a savepoint.
func (s *Service) fill(ctx context.Context, tx pgx.Tx, candidateID string, merged bool, profile api.ParsedProfile) (status, finalID string, err error) {
	sp, err := tx.Begin(ctx)
	if err != nil {
		return "", "", err
	}
	defer func() { _ = sp.Rollback(ctx) }()
	finalID, joined, err := s.deps.Candidates.SettleCV(ctx, sp, candidateID, profile)
	if err != nil {
		return "", "", err
	}
	status = Created
	if merged || joined { // its new candidate was merged into one already here
		status = Added
	}
	return status, finalID, sp.Commit(ctx)
}

// List returns the user's latest imports with their files.
func (s *Service) List(ctx context.Context, p authz.Principal) ([]Import, error) {
	var out []Import
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).ListImports(ctx)
		if err != nil {
			return err
		}
		out, err = s.withItems(ctx, tx, rows)
		return err
	})
	return out, err
}

// Get returns one of the user's imports.
func (s *Service) Get(ctx context.Context, p authz.Principal, id string) (Import, error) {
	var out Import
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).GetImport(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("CV import")
		}
		if err != nil {
			return err
		}
		all, err := s.withItems(ctx, tx, []store.CvImport{row})
		out = all[0]
		return err
	})
	return out, err
}

func (s *Service) withItems(ctx context.Context, tx pgx.Tx, imports []store.CvImport) ([]Import, error) {
	ids := make([]string, len(imports))
	for i, imp := range imports {
		ids[i] = imp.ID
	}
	rows, err := store.New(tx).ListItems(ctx, ids)
	if err != nil {
		return nil, err
	}
	var candidateIDs []string
	for _, r := range rows {
		if r.CandidateID != nil {
			candidateIDs = append(candidateIDs, *r.CandidateID)
		}
	}
	names, err := s.deps.Candidates.Names(ctx, tx, candidateIDs)
	if err != nil {
		return nil, err
	}
	byImport := map[string][]Item{}
	for _, r := range rows {
		byImport[r.ImportID] = append(byImport[r.ImportID], itemFromRow(r, names))
	}
	out := make([]Import, len(imports))
	for i, imp := range imports {
		items := byImport[imp.ID]
		if items == nil {
			items = []Item{}
		}
		out[i] = Import{ID: imp.ID, Source: imp.Source, CreatedAt: imp.CreatedAt, Items: items}
	}
	return out, nil
}

func itemFromRow(r store.CvImportItem, names map[string]string) Item {
	it := Item{ID: r.ID, FileName: r.FileName, Status: r.Status, CandidateID: r.CandidateID, Error: r.Error, UpdatedAt: r.UpdatedAt}
	if r.CandidateID != nil {
		if n, ok := names[*r.CandidateID]; ok {
			it.CandidateName = &n
		} else {
			it.CandidateID = nil // one the user may not see
		}
	}
	return it
}
