package attachments

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/attachments/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// Service holds the attachments use cases.
type Service struct {
	pool     *pgxpool.Pool
	files    *blob.Store
	subjects Subjects
	users    Users
}

// mayUse checks that p may see a record's files, or with change also add
// one, and that the record is there for them.
func (s *Service) mayUse(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID string, change bool) error {
	subject, known := s.subjects[subjectType]
	if !known {
		return apperr.Validation(apperr.FieldErrors{{Field: "subjectType", Message: "files cannot be kept with this kind of record"}})
	}
	needed := subject.See
	if change {
		needed = append(needed[:len(needed):len(needed)], subject.Change...)
	}
	for _, perm := range needed {
		if !p.Can(perm) {
			return apperr.New(api.ErrorCodeFORBIDDEN, "Your role does not allow this.").WithDetail("permission", perm)
		}
	}
	there, err := subject.Exists(ctx, tx, subjectID)
	if err == nil && !there {
		err = apperr.NotFound(subjectType)
	}
	return err
}

// List returns a record's files, newest first.
func (s *Service) List(ctx context.Context, p authz.Principal, subjectType, subjectID string) ([]Attachment, error) {
	var out []Attachment
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if err := s.mayUse(ctx, tx, p, subjectType, subjectID, false); err != nil {
			return err
		}
		rows, err := store.New(tx).ListAttachments(ctx, store.ListAttachmentsParams{SubjectType: subjectType, SubjectID: subjectID})
		if err != nil {
			return err
		}
		ids := make([]string, len(rows))
		for i, r := range rows {
			ids[i] = r.CreatedBy
		}
		names := map[string]string{}
		if len(ids) > 0 {
			if names, err = s.users.UserNames(ctx, tx, ids); err != nil {
				return err
			}
		}
		out = make([]Attachment, len(rows))
		for i, r := range rows {
			out[i] = fromRow(r)
			if n, ok := names[r.CreatedBy]; ok && r.ImportedFrom == nil {
				out[i].CreatedByName = &n
			}
		}
		return nil
	})
	return out, err
}

// PlacementCounts are how many files each placement has that has any: none
// for someone who may not see placements or their pay (row-level security
// says so too).
func (s *Service) PlacementCounts(ctx context.Context, p authz.Principal) (map[string]int, error) {
	out := map[string]int{}
	for _, perm := range s.subjects["placement"].See {
		if !p.Can(perm) {
			return out, nil
		}
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).CountPlacementAttachments(ctx)
		for _, r := range rows {
			out[r.SubjectID] = int(r.Files)
		}
		return err
	})
	return out, err
}

// Add keeps a file with a record. Its type is told from its bytes, never
// from its name alone. The file is stored (and checked for viruses, which can
// take seconds) between two looks at the record: the second, in the
// transaction that adds it, holds off a merge or a deletion for good, so the
// file never stays behind with a record that is gone.
func (s *Service) Add(ctx context.Context, p authz.Principal, subjectType, subjectID, fileName string, data []byte) (Attachment, error) {
	if len(data) == 0 {
		return Attachment{}, apperr.Validation(apperr.FieldErrors{{Field: "file", Message: "is required and must not be empty"}})
	}
	name := FileName(fileName)
	ctype, ok := filekind.Detect(name, data)
	if !ok || len(data) > maxBytes {
		return Attachment{}, apperr.Validation(apperr.FieldErrors{{Field: "file", Message: "upload " + filekind.Accepted}})
	}
	key := newKey(p.TenantID)
	var out Attachment
	if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		return s.mayUse(ctx, tx, p, subjectType, subjectID, true)
	}); err != nil {
		return out, err
	}
	if err := s.files.Put(key, data); err != nil {
		return out, err
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.HoldAttachmentSubjects(ctx); err != nil {
			return err
		}
		if err := s.mayUse(ctx, tx, p, subjectType, subjectID, true); err != nil {
			return err
		}
		row, err := q.InsertAttachment(ctx, store.InsertAttachmentParams{SubjectType: subjectType, SubjectID: subjectID, FileName: name,
			ContentType: ctype, SizeBytes: int32(len(data)), Sha256: sha256Hex(data), StorageKey: key}) //nolint:gosec // at most maxBytes
		if err != nil {
			return err
		}
		out = fromRow(row)
		out.CreatedByName = &p.Name
		return record(ctx, tx, "file_added", row)
	})
	if err != nil {
		_ = s.files.Delete(key)
	}
	return out, err
}

// Delete removes a file (attachments:delete), the stored one after the
// transaction commits.
func (s *Service) Delete(ctx context.Context, p authz.Principal, id string) error {
	var key string
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := s.get(ctx, tx, p, id)
		if err != nil {
			return err
		}
		key, err = store.New(tx).DeleteAttachment(ctx, id)
		if database.IsNoRows(err) { // someone else was first
			return apperr.NotFound("file")
		}
		if err != nil {
			return err
		}
		return record(ctx, tx, "file_deleted", row)
	})
	if err == nil {
		if err := s.files.Delete(key); err != nil {
			logx.From(ctx).Warn("could not remove a deleted attachment's file", "error", err)
		}
	}
	return err
}

// Download is a file to download.
type Download struct {
	FileName string
	Body     io.ReadCloser // sent as it is read (closed when sent)
	Size     int64
}

// File returns a file as it was added.
func (s *Service) File(ctx context.Context, p authz.Principal, id string) (Download, error) {
	var row store.Attachment
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) (err error) {
		row, err = s.get(ctx, tx, p, id)
		return err
	})
	if err != nil {
		return Download{}, err
	}
	f, err := s.files.Open(row.StorageKey)
	if errors.Is(err, os.ErrNotExist) {
		return Download{}, apperr.NotFound("file")
	}
	if err != nil {
		return Download{}, err
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return Download{}, err
	}
	return Download{FileName: row.FileName, Body: f, Size: info.Size()}, nil
}

// get is a file whose record p may see (one in the Bin is not there).
func (s *Service) get(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (store.Attachment, error) {
	row, err := store.New(tx).GetAttachment(ctx, id)
	if database.IsNoRows(err) {
		return row, apperr.NotFound("file")
	}
	if err != nil {
		return row, err
	}
	return row, s.mayUse(ctx, tx, p, row.SubjectType, row.SubjectID, false)
}

// record audits a change on the file's record. A placement's file is named by
// its id alone: its name may say who, and for how much.
func record(ctx context.Context, tx pgx.Tx, what string, row store.Attachment) error {
	changes := map[string]any{"attachmentId": row.ID}
	if row.SubjectType != "placement" {
		changes["fileName"] = row.FileName
	}
	return audit.Record(ctx, tx, audit.Entry{Action: row.SubjectType + "." + what, EntityType: row.SubjectType, EntityID: row.SubjectID, Changes: changes})
}

func fromRow(r store.Attachment) Attachment {
	return Attachment{ID: r.ID, FileName: r.FileName, ContentType: r.ContentType, SizeBytes: int(r.SizeBytes), ImportedFrom: r.ImportedFrom,
		SourceType: r.SourceType, CreatedAt: r.CreatedAt}
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// newKey is where a new file goes in the file store.
func newKey(tenantID string) string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	return tenantID + "/att_" + hex.EncodeToString(b[:])
}
