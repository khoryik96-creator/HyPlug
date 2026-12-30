package jobadder

// The importer's staging: the export's indexes (millions of lines for a
// whole account) are copied, streamed, into temporary tables on one
// connection, so they are joined by the database rather than held in
// memory. These tables are the import's own, gone when it ends; they hold
// ids, routes and object locations only, never a record's values. The
// queries here are on them (not on the module's tables, whose SQL is in
// db/queries/jobadder.sql). No transaction is held open on the staging
// connection while the import runs (it can take hours): one held open would
// keep the database from cleaning up after every other change meanwhile.
// The connection is closed at the end, its tables and cursors with it.

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/export"
)

// stageDB is the staging connection as its queries use it.
type stageDB interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	CopyFrom(ctx context.Context, table pgx.Identifier, columns []string, rows pgx.CopyFromSource) (int64, error)
}

// stage is the staging connection: its own session, each statement its own
// transaction (its cursors are held across them).
type stage struct {
	conn   *pgxpool.Conn
	db     stageDB
	locked bool // holds the company's import lock
}

const stageTables = `
CREATE TEMP TABLE ja_task (id bigint PRIMARY KEY, route text NOT NULL, path text NOT NULL);
CREATE TEMP TABLE ja_fetch (id bigint NOT NULL, task_id bigint NOT NULL, blob_id text NOT NULL, native boolean NOT NULL,
  content_type text NOT NULL, disposition text NOT NULL);
CREATE TEMP TABLE ja_record (entity text NOT NULL, source_id text NOT NULL, blob_id text NOT NULL, pointer text NOT NULL);
CREATE TEMP TABLE ja_edge (from_entity text NOT NULL, from_id text NOT NULL, to_entity text NOT NULL, to_id text NOT NULL);
CREATE TEMP TABLE ja_object (blob_id text PRIMARY KEY, part integer NOT NULL, sha256 text NOT NULL, bytes bigint NOT NULL);
CREATE TEMP TABLE ja_profile (source_id text PRIMARY KEY);    -- candidates with a whole profile
CREATE TEMP TABLE ja_note_kept (source_id text PRIMARY KEY);  -- notes about someone kept`

const stageIndexes = `
CREATE INDEX ON ja_task (route, path text_pattern_ops);
CREATE INDEX ON ja_fetch (blob_id);
CREATE INDEX ON ja_fetch (task_id);
CREATE INDEX ON ja_record (entity, source_id);
CREATE INDEX ON ja_edge (from_entity, from_id);
CREATE INDEX ON ja_edge (to_entity, to_id);
ANALYZE ja_task; ANALYZE ja_fetch; ANALYZE ja_record; ANALYZE ja_edge; ANALYZE ja_object;`

// ErrImportRunning is a run refused because another run of the importer
// for the same company has not finished.
var ErrImportRunning = errors.New("another JobAdder import for this company is running: wait for it to finish")

// openStage takes a connection of its own and makes the staging tables. A
// run that writes (not a dry run) holds the company's import lock for as
// long as the connection is open: two runs at once would each find the
// other's companies missing and make them twice.
func openStage(ctx context.Context, pool *pgxpool.Pool, tenantID string, write bool) (*stage, error) {
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return nil, err
	}
	s := &stage{conn: conn, db: conn}
	if write {
		var locked bool
		if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock(hashtextextended('hp.jobadder-import:' || $1::text, 0))`, tenantID).Scan(&locked); err != nil {
			s.close(ctx)
			return nil, err
		}
		if !locked {
			s.close(ctx)
			return nil, ErrImportRunning
		}
		s.locked = true
	}
	if _, err := conn.Exec(ctx, stageTables); err != nil {
		s.close(ctx)
		return nil, fmt.Errorf("staging the export: %w", err)
	}
	return s, nil
}

// close ends the staging session: its temporary tables, cursors and lock go
// with it (the connection is not given back to the pool with them). The lock
// is let go first, so that a run started right after finds it free.
func (s *stage) close(ctx context.Context) {
	ctx = context.WithoutCancel(ctx)
	if s.locked {
		_, _ = s.conn.Exec(ctx, `SELECT pg_advisory_unlock_all()`)
	}
	_ = s.conn.Hijack().Close(ctx)
}

// routes are the requests whose answers the archive reads.
var routes = map[string]bool{
	routeCandidate: true, routeCandidates: true, routeNote: true, routeNotes: true, routeCandidateNotes: true,
	routeCandidateFiles: true, routeCandidateFile: true, routeNoteFile: true,
	routeCompany: true, routeCompanies: true, routeContact: true, routeContacts: true, routeCompanyContacts: true,
	routeCompanyFiles: true, routeCompanyFile: true, routeContactFiles: true, routeContactFile: true,
	routeJobFiles: true, routeJobFile: true, routePlacementFiles: true, routePlacementFile: true,
	routeJob: true, routeJobs: true, routeCompanyJobs: true, routeContactJobs: true, routePlacement: true, routePlacements: true,
	routeJobPlacements: true, routePersonPlacements: true, routeCompanyPlaces: true, routeJobInvoices: true, routeJobInvoice: true,
	routeApplication: true, routeApplications: true, routePersonApplications: true, routeJobApplications: true,
	routePersonApplications + activeOnly: true, routeJobApplications + activeOnly: true,
}

// entities are the records the archive reads.
var entities = map[string]bool{"candidates": true, "notes": true, "companies": true, "contacts": true, "jobs": true, "placements": true,
	"applications": true}

// load copies the manifest's indexes into the staging tables: the tasks of
// the routes read, every fetch (a blob's request), the records of the
// entities read, and the links between notes and candidates.
func (s *stage) load(ctx context.Context, m *export.Manifest) error {
	steps := []struct {
		member  string
		table   string
		columns []string
		row     func(*export.Lines) ([]any, bool, error)
	}{
		{export.Tasks, "ja_task", []string{"id", "route", "path"}, func(l *export.Lines) ([]any, bool, error) {
			for {
				var t export.Task
				ok, err := l.Next(&t)
				if !ok || err != nil {
					return nil, false, err
				}
				if routes[t.Route] {
					return []any{t.ID, t.Route, t.Path}, true, nil
				}
			}
		}},
		{export.Fetches, "ja_fetch", []string{"id", "task_id", "blob_id", "native", "content_type", "disposition"}, func(l *export.Lines) ([]any, bool, error) {
			var f export.Fetch
			ok, err := l.Next(&f)
			if !ok || err != nil {
				return nil, false, err
			}
			return []any{f.ID, f.TaskID, f.BlobID, bool(f.Native), f.Metadata.ContentType, f.Metadata.ContentDisposition}, true, nil
		}},
		{export.Records, "ja_record", []string{"entity", "source_id", "blob_id", "pointer"}, func(l *export.Lines) ([]any, bool, error) {
			for {
				var r export.Record
				ok, err := l.Next(&r)
				if !ok || err != nil {
					return nil, false, err
				}
				if entities[r.Entity] {
					return []any{r.Entity, r.SourceID, r.BlobID, r.Pointer}, true, nil
				}
			}
		}},
		{export.Relationships, "ja_edge", []string{"from_entity", "from_id", "to_entity", "to_id"}, func(l *export.Lines) ([]any, bool, error) {
			for {
				var e export.Edge
				ok, err := l.Next(&e)
				if !ok || err != nil {
					return nil, false, err
				}
				if (e.FromEntity == "notes" && e.ToEntity == "candidates") || (e.FromEntity == "candidates" && e.ToEntity == "notes") {
					return []any{e.FromEntity, e.FromID, e.ToEntity, e.ToID}, true, nil
				}
			}
		}},
	}
	for _, step := range steps {
		lines, err := m.Lines(step.member)
		if err != nil {
			return err
		}
		_, err = s.db.CopyFrom(ctx, pgx.Identifier{step.table}, step.columns, &linesSource{lines: lines, row: step.row})
		_ = lines.Close()
		if err != nil {
			return fmt.Errorf("reading %s: %w", step.member, err)
		}
	}
	return nil
}

// objects copies the verified objects' locations (VerifyParts tells each).
func (s *stage) objects(ctx context.Context, rows [][]any) error {
	_, err := s.db.CopyFrom(ctx, pgx.Identifier{"ja_object"}, []string{"blob_id", "part", "sha256", "bytes"}, pgx.CopyFromRows(rows))
	return err
}

// index indexes the staging tables once loaded, and notes which candidates
// have a whole profile (those an archive row is kept for).
func (s *stage) index(ctx context.Context) error {
	if _, err := s.db.Exec(ctx, stageIndexes); err != nil {
		return err
	}
	_, err := s.db.Exec(ctx, `INSERT INTO ja_profile SELECT source_id FROM (`+peopleQuery+`) p`)
	return err
}

// missing counts the records and native files the indexes point at whose
// objects no part holds: an export missing them is refused.
func (s *stage) missing(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM ja_record r WHERE NOT EXISTS (SELECT 1 FROM ja_object o WHERE o.blob_id = r.blob_id))
		     + (SELECT count(*) FROM ja_fetch f JOIN ja_task t ON t.id = f.task_id
		        WHERE NOT EXISTS (SELECT 1 FROM ja_object o WHERE o.blob_id = f.blob_id))`).Scan(&n)
	return n, err
}

// linesSource streams an index member into COPY.
type linesSource struct {
	lines *export.Lines
	row   func(*export.Lines) ([]any, bool, error)
	cur   []any
	err   error
}

func (s *linesSource) Next() bool {
	s.cur, _, s.err = s.row(s.lines)
	return s.err == nil && s.cur != nil
}
func (s *linesSource) Values() ([]any, error) { return s.cur, nil }
func (s *linesSource) Err() error             { return s.err }

// cursor reads a staging query a batch at a time (other staging queries
// may run between batches: it is held across the session's transactions).
type cursor struct {
	s    *stage
	name string
}

func (s *stage) cursor(ctx context.Context, name, query string, args ...any) (*cursor, error) {
	if _, err := s.db.Exec(ctx, "DECLARE "+name+" NO SCROLL CURSOR WITH HOLD FOR "+query, args...); err != nil {
		return nil, err
	}
	return &cursor{s: s, name: name}, nil
}

// fetch reads the next n rows (none at the end).
func (c *cursor) fetch(ctx context.Context, n int) (pgx.Rows, error) {
	return c.s.db.Query(ctx, fmt.Sprintf("FETCH %d FROM %s", n, c.name))
}

func (c *cursor) close(ctx context.Context) {
	_, _ = c.s.db.Exec(ctx, "CLOSE "+c.name)
}
