package jobadder

// Send to HyPlug (1.250.0): MigratorX sends its export here with a code
// made in Settings › JobAdder import, and the import, the contacts'
// sorting and the release run on the job queue (transfer_run.go), with
// their progress on that page. This file: the codes, the page's status,
// the runs asked for, and deleting what was sent. transfer_upload.go:
// the files arriving.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/export"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authn"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Transfer is Settings › JobAdder import's page.
type Transfer struct {
	Enabled    bool
	Address    string
	Codes      []store.JobadderTransferCode
	MakerNames map[string]string // the codes' makers' names
	Parts      int
	Bytes      int64
	Manifests  int
	Newest     *time.Time
	Free       int64
	Holding    bool
	Runs       []store.JobadderTransferRun
}

func (s *Service) transferOn() error {
	if s.deps.TransferDir == "" {
		return apperr.New(api.ErrorCodeJOBADDERTRANSFEROFF,
			"This server keeps no folder for exports sent from MigratorX. Ask whoever runs it to set HP_JOBADDER_TRANSFER_DIR.")
	}
	return nil
}

// transferDir is the company's folder of files MigratorX sent.
func (s *Service) transferDir(tenant string) string { return filepath.Join(s.deps.TransferDir, tenant) }

func busy() error {
	return apperr.New(api.ErrorCodeJOBADDERTRANSFERBUSY,
		"A JobAdder import, sorting or release is queued or running. Wait for it to finish, then try again.")
}

// Transfer is the page: codes, what was sent, the archive's hold and the runs.
func (s *Service) Transfer(ctx context.Context, p authz.Principal) (Transfer, error) {
	t := Transfer{Enabled: s.deps.TransferDir != "", Address: s.deps.PublicURL, Free: -1, MakerNames: map[string]string{}}
	if t.Enabled {
		t.Free = freeBytes(s.deps.TransferDir)
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		var err error
		if t.Codes, err = q.ListJobadderTransferCodes(ctx); err != nil {
			return err
		}
		for _, c := range t.Codes {
			if _, done := t.MakerNames[c.CreatedBy]; done {
				continue
			}
			maker, _, err := s.deps.Users.PrincipalFor(ctx, tx, c.CreatedBy)
			if err != nil {
				return err
			}
			t.MakerNames[c.CreatedBy] = maker.Name
		}
		files, err := q.JobadderTransferFiles(ctx)
		if err != nil {
			return err
		}
		for _, f := range files {
			t.Bytes += f.Received
			switch {
			case f.CompletedAt == nil:
			case f.Kind == "part":
				t.Parts++
			default:
				t.Manifests++
				if f.ExportedAt != nil && (t.Newest == nil || f.ExportedAt.After(*t.Newest)) {
					t.Newest = f.ExportedAt
				}
			}
		}
		if _, err := q.GetJobadderHold(ctx); err == nil {
			t.Holding = true
		} else if !database.IsNoRows(err) {
			return err
		}
		t.Runs, err = q.ListJobadderTransferRuns(ctx, 10)
		return err
	})
	return t, err
}

// CreateTransferCode makes a Send to HyPlug code, acting for p but only
// able to send the export (jobadder.transfer:send). It is returned once.
func (s *Service) CreateTransferCode(ctx context.Context, p authz.Principal) (string, store.JobadderTransferCode, error) {
	if !strings.HasPrefix(p.UserID, "usr_") { // an API key: a code acts for a person, who may lose the right
		return "", store.JobadderTransferCode{}, apperr.New(api.ErrorCodeFORBIDDEN, "Only a person signed in can make a Send to HyPlug code.")
	}
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", store.JobadderTransferCode{}, err
	}
	code := TransferCodePrefix + hex.EncodeToString(b)
	var row store.JobadderTransferCode
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		row, err = store.New(tx).InsertJobadderTransferCode(ctx, store.InsertJobadderTransferCodeParams{
			CodeHash: HashTransferCode(code), Prefix: transferCodePrefix(code), CreatedBy: p.UserID,
			ExpiresAt: time.Now().Add(TransferCodeLife)})
		if err != nil {
			return err
		}
		return s.audit(ctx, tx, "jobadder.transfer_code_created", "jobadder_transfer_code", row.ID, map[string]any{"expiresAt": row.ExpiresAt})
	})
	return code, row, err
}

// RevokeTransferCode stops a code working.
func (s *Service) RevokeTransferCode(ctx context.Context, p authz.Principal, id string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		n, err := store.New(tx).RevokeJobadderTransferCode(ctx, id)
		if err != nil {
			return err
		}
		if n == 0 {
			return apperr.NotFound("Send to HyPlug code")
		}
		return s.audit(ctx, tx, "jobadder.transfer_code_revoked", "jobadder_transfer_code", id, nil)
	})
}

// AuthenticateTransferCode signs MigratorX in with a code: as the person
// who made it, while they may still sign in and manage the transfer, with
// only jobadder.transfer:send and no candidate in sight.
func (s *Service) AuthenticateTransferCode(ctx context.Context, code string) (authz.Principal, error) {
	row, err := store.New(s.pool).JobadderTransferCodeByHash(ctx, HashTransferCode(code))
	if database.IsNoRows(err) {
		return authz.Principal{}, fmt.Errorf("%w: unknown, expired or revoked Send to HyPlug code", authn.ErrInvalidToken)
	}
	if err != nil {
		return authz.Principal{}, err
	}
	var maker authz.Principal
	var active bool
	err = database.InTx(ctx, s.pool, authz.TenantOnly(row.TenantID), func(tx pgx.Tx) error {
		maker, active, err = s.deps.Users.PrincipalFor(ctx, tx, row.CreatedBy)
		return err
	})
	if err != nil {
		return authz.Principal{}, err
	}
	if !active || !maker.Can(api.PermissionJobadderTransferManage) {
		return authz.Principal{}, fmt.Errorf("%w: the Send to HyPlug code's maker can no longer manage the import", authn.ErrInvalidToken)
	}
	return authz.NewPrincipalWithAccess(row.TenantID, maker.UserID, maker.Email, maker.Name, maker.Role,
		[]api.Permission{api.PermissionJobadderTransferSend}, authz.Scope{Users: []string{}}), nil
}

// RunIn is a run asked for.
type RunIn struct {
	Action   string         // import, score_contacts or release
	Manifest string         // import: the manifest's digest ("": the newest sent whole)
	Buckets  []string       // release: the contacts' buckets made live (none: every contact)
	Chosen   *WaitingChosen // release: only these, with what they hang off (nil: everything waiting)
	WithAll  bool           // and all that waits with them (companies and jobs)
}

// StartRun queues a run: an import of an export sent whole (its manifest
// and every part it lists here), the contacts' sorting, or a release. One
// at a time for the company.
func (s *Service) StartRun(ctx context.Context, p authz.Principal, in RunIn) (store.JobadderTransferRun, error) {
	if in.Action == "import" {
		if err := s.transferOn(); err != nil {
			return store.JobadderTransferRun{}, err
		}
	}
	if in.Buckets == nil {
		in.Buckets = []string{}
	}
	var run store.JobadderTransferRun
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.LockJobadderWaitingChanges(ctx); err != nil { // a change to the Waiting list is kept first, or refused
			return err
		}
		if active, err := q.ActiveJobadderTransferRun(ctx); err != nil {
			return err
		} else if active {
			return busy()
		}
		if in.Action == "release" && len(in.Buckets) > 0 {
			if err := sorted(ctx, q); err != nil {
				return err
			}
		}
		var chosen []string
		var count *int32
		if in.Chosen != nil {
			var err error
			if chosen, err = s.chosenToMakeLive(ctx, tx, q, *in.Chosen, in.WithAll); err != nil {
				return err
			}
			n := int32(len(chosen)) //nolint:gosec // at most the archive's records
			count = &n
		}
		var manifest *string
		if in.Action == "import" {
			digest, err := s.readyManifest(ctx, q, p.TenantID, in.Manifest)
			if err != nil {
				return err
			}
			manifest = &digest
		}
		var err error
		run, err = q.InsertJobadderTransferRun(ctx, store.InsertJobadderTransferRunParams{Action: in.Action, Manifest: manifest,
			Buckets: in.Buckets, Chosen: count, StartedBy: p.UserID})
		if database.IsUniqueViolation(err, "jobadder_transfer_run_one_idx") {
			return busy()
		}
		if err != nil {
			return err
		}
		if len(chosen) > 0 {
			if err := q.ChooseJobadderTransferRunRecords(ctx, store.ChooseJobadderTransferRunRecordsParams{RunID: run.ID, Ids: chosen}); err != nil {
				return err
			}
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindJobadderTransferRun, api.JobadderTransferRunJob{RunId: run.ID}); err != nil {
			return err
		}
		said := map[string]any{"action": in.Action, "buckets": in.Buckets}
		if in.Chosen != nil {
			said["chosen"] = map[string]any{"entity": in.Chosen.Entity, "records": len(chosen), "withAll": in.WithAll}
		}
		return s.audit(ctx, tx, "jobadder.transfer_run_queued", "jobadder_transfer_run", run.ID, said)
	})
	return run, err
}

// sorted refuses a release by bucket while contacts are not sorted: with
// none, it would make every contact live, whatever was ticked; with some,
// it stops (errScoresOld).
func sorted(ctx context.Context, q *store.Queries) error {
	sc, err := q.CountJobadderContactScores(ctx)
	if err != nil || sc.NotScored == 0 {
		return err
	}
	said := fmt.Sprintf("The %d contacts waiting are not sorted yet, so the ones ticked cannot be picked. Press Sort contacts first.", sc.NotScored)
	if sc.Scored > 0 {
		contacts := "contacts are"
		if sc.NotScored == 1 {
			contacts = "contact is"
		}
		said = fmt.Sprintf("%d %s not sorted yet (new, or changed since they were sorted). Press Sort contacts first, then Make live.",
			sc.NotScored, contacts)
	}
	return apperr.New(api.ErrorCodeJOBADDERCONTACTSNOTSORTED, said).WithDetail("notSorted", sc.NotScored)
}

// readyManifest is the digest of the manifest to import (digest, or the
// newest sent whole for ""), once it and every part it lists are here whole.
func (s *Service) readyManifest(ctx context.Context, q *store.Queries, tenant, digest string) (string, error) {
	notYet := func(missing int) error {
		return apperr.New(api.ErrorCodeJOBADDERTRANSFERINCOMPLETE,
			fmt.Sprintf("Not every file of the export is here yet (%d missing). Send it from MigratorX again: it goes on where it stopped.", missing)).
			WithDetail("missing", missing)
	}
	if digest == "" {
		row, err := q.NewestJobadderTransferManifest(ctx)
		if database.IsNoRows(err) {
			return "", notYet(1)
		}
		if err != nil {
			return "", err
		}
		digest = row.Digest
	}
	rows, err := q.CompleteJobadderTransferFiles(ctx, store.CompleteJobadderTransferFilesParams{Kind: "manifest", Digests: []string{digest}})
	if err != nil {
		return "", err
	}
	if len(rows) == 0 {
		return "", notYet(1)
	}
	parts, err := manifestParts(transferFileName(s.deps.TransferDir, tenant, "manifest", digest, true))
	if err != nil {
		return "", err
	}
	have, err := q.CompleteJobadderTransferFiles(ctx, store.CompleteJobadderTransferFilesParams{Kind: "part", Digests: parts})
	if err != nil {
		return "", err
	}
	if missing := len(parts) - len(have); missing > 0 {
		return "", notYet(missing)
	}
	return digest, nil
}

// manifestParts are the digests of the parts a manifest kept here lists.
func manifestParts(path string) ([]string, error) {
	m, err := export.OpenManifest(path)
	if err != nil {
		return nil, err
	}
	defer func() { _ = m.Close() }()
	digests := make([]string, len(m.Parts))
	for i, part := range m.Parts {
		digests[i] = part.Digest
	}
	return digests, nil
}

// DeleteTransferFiles deletes every file MigratorX sent (the migration
// done): what was imported stays.
func (s *Service) DeleteTransferFiles(ctx context.Context, p authz.Principal) error {
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if active, err := q.ActiveJobadderTransferRun(ctx); err != nil {
			return err
		} else if active {
			return busy()
		}
		if err := q.DeleteJobadderTransferFiles(ctx); err != nil {
			return err
		}
		return s.audit(ctx, tx, "jobadder.transfer_files_deleted", "jobadder_transfer", p.TenantID, nil)
	})
	if err != nil || s.deps.TransferDir == "" {
		return err
	}
	return os.RemoveAll(s.transferDir(p.TenantID))
}
