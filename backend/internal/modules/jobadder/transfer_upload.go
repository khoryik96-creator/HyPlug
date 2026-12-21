package jobadder

// Send to HyPlug's files arriving (1.250.0): each part and manifest in
// pieces, from where HyPlug's copy ends, so a send cut short goes on; a
// file checked once whole and kept, or refused and dropped. A file held
// whole already is never sent again (the session lists what is here).

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/export"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// diskRoom is the free space kept beyond a file that arrives (the database
// and the import's own work need some too).
const diskRoom = 256 << 20

// Session is what MigratorX needs to send only what HyPlug lacks.
type Session struct {
	ChunkBytes, Free int64
	Files            []store.JobadderTransferFile
	Run              *store.JobadderTransferRun // the newest
}

// Session lists the files held (whole or part-way), the piece size and the newest run.
func (s *Service) Session(ctx context.Context, p authz.Principal) (Session, error) {
	if err := s.transferOn(); err != nil {
		return Session{}, err
	}
	out := Session{ChunkBytes: ChunkBytes(s.deps.MaxUploadBytes), Free: freeBytes(s.deps.TransferDir)}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		var err error
		if out.Files, err = q.JobadderTransferFiles(ctx); err != nil {
			return err
		}
		runs, err := q.ListJobadderTransferRuns(ctx, 1)
		if len(runs) > 0 {
			out.Run = &runs[0]
		}
		return err
	})
	return out, err
}

func badFile(why string) *apperr.Error {
	return apperr.New(api.ErrorCodeJOBADDERTRANSFERBADFILE, "The file sent is not what MigratorX said it is, so it was not kept: "+why)
}

// UploadPiece keeps one piece of a file and, once the file is whole,
// checks it: kept if it is what MigratorX said, else dropped (and refused).
func (s *Service) UploadPiece(ctx context.Context, p authz.Principal, in PieceIn) (store.JobadderTransferFile, error) {
	if err := s.transferOn(); err != nil {
		return store.JobadderTransferFile{}, err
	}
	if bad := pieceProblems(in, ChunkBytes(s.deps.MaxUploadBytes)); len(bad) > 0 {
		var fields apperr.FieldErrors
		for f, why := range bad {
			fields.Add(f, why)
		}
		return store.JobadderTransferFile{}, fields.Err()
	}
	if err := os.MkdirAll(s.transferDir(p.TenantID), 0o750); err != nil {
		return store.JobadderTransferFile{}, err
	}
	var out store.JobadderTransferFile
	var refused error // the file dropped: its row's removal is kept, the request still fails
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.JobadderTransferFileForUpdate(ctx, store.JobadderTransferFileForUpdateParams{Kind: in.Kind, Digest: in.Digest})
		if database.IsNoRows(err) {
			row, err = s.newTransferFile(ctx, q, in)
		}
		if err != nil {
			return err
		}
		if row.CompletedAt != nil { // here whole already
			out = row
			return nil
		}
		if row.Size != in.Size || (in.Kind == "part" && (*row.FirstOrdinal != in.First || *row.LastOrdinal != in.Last || *row.Objects != in.Files)) {
			if in.Offset != 0 {
				return badFile("its size or range is not what was said before. Send it again from the start.")
			}
			// Sent again from the start, packed otherwise (another MigratorX): what
			// was kept of it is dropped and it starts afresh.
			if err := q.DeleteJobadderTransferFile(ctx, row.ID); err != nil {
				return err
			}
			_ = os.Remove(transferFileName(s.deps.TransferDir, p.TenantID, in.Kind, in.Digest, false))
			if row, err = s.newTransferFile(ctx, q, in); err != nil {
				return err
			}
		}
		if in.Offset != row.Received {
			return apperr.New(api.ErrorCodeJOBADDERTRANSFEROFFSET,
				fmt.Sprintf("HyPlug holds %d bytes of this file: send it on from there.", row.Received)).WithDetail("received", row.Received)
		}
		partial := transferFileName(s.deps.TransferDir, p.TenantID, in.Kind, in.Digest, false)
		if err := writePiece(partial, row.Received, in.Chunk); err != nil {
			return err
		}
		row.Received += int64(len(in.Chunk))
		if row.Received < row.Size {
			out = row
			return q.SetJobadderTransferFileReceived(ctx, store.SetJobadderTransferFileReceivedParams{ID: row.ID, Received: row.Received})
		}
		exportedAt, why := checkTransferFile(partial, in)
		if why != "" {
			_ = os.Remove(partial)
			refused = badFile(why)
			if err := q.DeleteJobadderTransferFile(ctx, row.ID); err != nil {
				return err
			}
			return s.audit(ctx, tx, "jobadder.transfer_file_refused", "jobadder_transfer_file", row.ID,
				map[string]any{"kind": in.Kind, "digest": in.Digest, "size": in.Size})
		}
		if err := os.Rename(partial, transferFileName(s.deps.TransferDir, p.TenantID, in.Kind, in.Digest, true)); err != nil {
			return err
		}
		if err := q.CompleteJobadderTransferFile(ctx, store.CompleteJobadderTransferFileParams{ID: row.ID, ExportedAt: exportedAt}); err != nil {
			return err
		}
		now := time.Now()
		row.CompletedAt, row.ExportedAt, out = &now, exportedAt, row
		return s.audit(ctx, tx, "jobadder.transfer_file_received", "jobadder_transfer_file", row.ID,
			map[string]any{"kind": in.Kind, "digest": in.Digest, "size": in.Size})
	})
	if err == nil && refused != nil {
		return store.JobadderTransferFile{}, refused
	}
	return out, err
}

// newTransferFile starts a file's row, if there is room for it on disk.
func (s *Service) newTransferFile(ctx context.Context, q *store.Queries, in PieceIn) (store.JobadderTransferFile, error) {
	if in.Offset != 0 {
		return store.JobadderTransferFile{}, apperr.New(api.ErrorCodeJOBADDERTRANSFEROFFSET,
			"HyPlug holds none of this file: send it from the start.").WithDetail("received", 0)
	}
	if free := freeBytes(s.deps.TransferDir); free >= 0 && free < in.Size+diskRoom {
		return store.JobadderTransferFile{}, apperr.New(api.ErrorCodeJOBADDERTRANSFERDISKFULL,
			fmt.Sprintf("The server has %d MB free, too little for this file (%d MB). Free some space, or delete an export sent before.", free>>20, in.Size>>20)).
			WithDetail("freeBytes", free)
	}
	params := store.InsertJobadderTransferFileParams{Kind: in.Kind, Digest: in.Digest, Size: in.Size}
	if in.Kind == "part" {
		params.FirstOrdinal, params.LastOrdinal, params.Objects = &in.First, &in.Last, &in.Files
	}
	return q.InsertJobadderTransferFile(ctx, params)
}

// writePiece writes a piece at offset, after the first offset bytes (what
// a send cut short wrote beyond them is dropped).
func writePiece(path string, offset int64, chunk []byte) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY, 0o640) //nolint:gosec // a name made of a checked kind and digest
	if err != nil {
		return err
	}
	if err := f.Truncate(offset); err != nil {
		_ = f.Close()
		return err
	}
	if _, err := f.WriteAt(chunk, offset); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	return f.Close()
}

// checkTransferFile checks a file arrived whole: a part, by its objects
// (its digest, range and count as said, every object's SHA-256); a
// manifest, by its SHA-256 and as an export MigratorX made, recent enough
// to list its parts' digests. why is "" for a file as said; exportedAt is
// when a manifest was made.
func checkTransferFile(path string, in PieceIn) (exportedAt *time.Time, why string) {
	if in.Kind == "part" {
		part, err := export.CheckPart(path)
		switch {
		case err != nil:
			return nil, err.Error()
		case part.Digest != in.Digest:
			return nil, "its objects are not the ones its digest names."
		case part.First != in.First || part.Last != in.Last || part.Files != in.Files:
			return nil, "its objects' range or count is not what was said."
		}
		return nil, ""
	}
	sum, err := fileSHA256(path)
	if err != nil {
		return nil, err.Error()
	}
	if sum != in.Digest {
		return nil, "its SHA-256 differs (it changed on the way). Send it again."
	}
	m, err := export.OpenManifest(path)
	if err != nil {
		return nil, err.Error()
	}
	defer func() { _ = m.Close() }()
	for _, part := range m.Parts {
		if part.Digest == "" {
			return nil, "it was made by a MigratorX too old to send. Update MigratorX and download the export again."
		}
	}
	at := m.CreatedAt
	return &at, ""
}

func fileSHA256(path string) (string, error) {
	f, err := os.Open(path) //nolint:gosec // a name made of a checked kind and digest
	if err != nil {
		return "", err
	}
	defer func() { _ = f.Close() }()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// StartImport queues the import of an export MigratorX sent (its manifest's digest).
func (s *Service) StartImport(ctx context.Context, p authz.Principal, manifest string) (store.JobadderTransferRun, error) {
	return s.StartRun(ctx, p, RunIn{Action: "import", Manifest: manifest})
}
