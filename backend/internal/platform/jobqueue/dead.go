package jobqueue

// Jobs that fail for good on the AI queue. The Python worker records the
// failure only; the database then queues a core notice (background_job.ended,
// migration 00199) in that same transaction, and the Go worker runs the
// kind's dead-job handler (Worker.OnDead) here, so what the job was for (a
// CV being read) does not wait forever. Also: whether a company already has
// a job under way for a record, so asking again never queues a second one.

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/requestid"
)

// IsWorkerKind reports whether the Go worker handles kind itself (the
// database's notice of a dead job), with no module's handler.
func IsWorkerKind(kind api.JobKind) bool { return kind == api.JobKindBackgroundJobEnded }

// jobEnded queues the job a notice names again with a new link when its
// file's link was what failed (whether or not its kind has a dead-job
// handler: reading a receipt or a JD has none), and otherwise runs its
// kind's dead-job handler, with that job as it ended (its payload and last
// error). Nothing to do when the job is no longer dead (tried again since)
// or gone (pruned).
func (w *Worker) jobEnded(ctx context.Context, tx pgx.Tx, notice Job) error {
	var n api.BackgroundJobEndedJob
	if err := notice.Decode(&n); err != nil {
		return err
	}
	handler := w.OnDead[api.JobKind(n.Kind)]
	if handler == nil && w.Relink == nil {
		return nil
	}
	var dead Job
	var kind string
	err := tx.QueryRow(ctx, `SELECT id, tenant_id, queue, kind, payload, attempts, max_attempts,
		coalesce(request_id, ''), coalesce(last_error, ''), priority
		FROM job WHERE id = $1 AND tenant_id = $2 AND status = 'dead'`, n.JobId, notice.TenantID).
		Scan(&dead.ID, &dead.TenantID, &dead.Queue, &kind, &dead.Payload, &dead.Attempts, &dead.MaxAttempts, &dead.RequestID, &dead.LastError, &dead.Rank)
	if database.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	dead.Kind = api.JobKind(kind)
	if again, err := w.relinked(ctx, tx, dead); err != nil || again || handler == nil {
		return err
	}
	return handler(ctx, tx, dead)
}

// linkRecords are the payload fields that name the record an AI-queue job
// with a file link works on: one job of a kind at a time per record.
var linkRecords = []string{"documentId", "jdFileId", "claimId", "checkId", "studioCvId", "previewId"}

// LinkExpired starts the reason an AI-queue job gives up when the file
// server refused its link (the Python worker records its error's name first:
// "LinkExpiredError: link expired (HTTP 403): ...").
const LinkExpired = "LinkExpiredError:"

// relinked queues an AI-queue job again with a new link to its file when it
// died because its link no longer works (it waited past the link's life, in
// the queue or held after a restore, or the backup came from another
// server): the file is still there, so the work is not lost. A link that
// still works here is not renewed, so a refusal for another reason cannot
// go round for ever. When the record already has a job of that kind under
// way (asked again meanwhile), that one does the work: none is queued, and
// the dead one's handler does not end it either. The new job keeps the dead
// one's request id, so the logs follow the work across both, and its rank
// (one queued low waits as low again).
func (w *Worker) relinked(ctx context.Context, tx pgx.Tx, dead Job) (bool, error) {
	if w.Relink == nil || dead.Queue != QueueAI || !strings.HasPrefix(dead.LastError, LinkExpired) {
		return false, nil
	}
	var payload map[string]any
	if err := json.Unmarshal(dead.Payload, &payload); err != nil {
		return false, nil //nolint:nilerr // not a payload with a link
	}
	old, _ := payload["downloadUrl"].(string)
	link, ok := w.Relink(old)
	if !ok {
		return false, nil
	}
	for _, key := range linkRecords {
		if id, _ := payload[key].(string); id != "" {
			if active, err := Active(ctx, tx, []api.JobKind{dead.Kind}, key, id); err != nil || active {
				return active, err
			}
			break
		}
	}
	payload["downloadUrl"] = link
	_, err := enqueue(requestid.With(ctx, dead.RequestID), tx, dead.TenantID, dead.Kind, payload, time.Time{}, dead.Rank)
	return err == nil, err
}

// FileLinkLive reports whether a running AI job carries the file link
// signed sig for key (job_file_link_live(), every company's: the file server
// serves workers, signed in as no one). A link is bound to its job: a worker
// opens it only while it runs the job, so before that, and once the job is
// done, failed or held, it does not open the file, whatever its expiry says.
func FileLinkLive(ctx context.Context, db Querier, key, sig string) (bool, error) {
	var live bool
	err := db.QueryRow(ctx, `SELECT job_file_link_live($1, $2)`, key, sig).Scan(&live)
	return live, err
}

// Active reports whether the caller's company (the transaction's tenant)
// has a job of one of kinds waiting, running or held after a restore (it
// may still run) whose payload has key = value, such as a CV's reading by
// its documentId.
func Active(ctx context.Context, db Querier, kinds []api.JobKind, key, value string) (bool, error) {
	return ActiveBesides(ctx, db, kinds, key, value, "")
}

// ActiveBesides is Active leaving out the job with the id given: a job
// that queues its own next run asks whether another one is on its way.
func ActiveBesides(ctx context.Context, db Querier, kinds []api.JobKind, key, value, except string) (bool, error) {
	var active bool
	err := db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM job WHERE tenant_id = app_current_tenant()
		AND status IN ('pending', 'running', 'held') AND kind = ANY ($1) AND payload->>$2 = $3 AND id <> $4)`,
		names(kinds), key, value, except).Scan(&active)
	return active, err
}

// ActiveFor tells, for each of values (such as documentIds), how far its job
// of one of kinds is in the caller's company: "running", "waiting" (pending),
// or "held" (after a restore); values with none are left out.
// IS NOT DISTINCT FROM (= here): see Raise.
func ActiveFor(ctx context.Context, db Querier, kinds []api.JobKind, key string, values []string) (map[string]string, error) {
	out := map[string]string{}
	if len(values) == 0 {
		return out, nil
	}
	rows, err := db.Query(ctx, `SELECT payload->>$2, CASE min(CASE status WHEN 'running' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END)
		  WHEN 1 THEN 'running' WHEN 2 THEN 'waiting' ELSE 'held' END
		FROM job WHERE tenant_id IS NOT DISTINCT FROM app_current_tenant() AND status IN ('pending', 'running', 'held')
		  AND kind = ANY ($1) AND payload->>$2 = ANY ($3)
		GROUP BY 1`, names(kinds), key, values)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var value, state string
		if err := rows.Scan(&value, &state); err != nil {
			return nil, err
		}
		out[value] = state
	}
	return out, rows.Err()
}
