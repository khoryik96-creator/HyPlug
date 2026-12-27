// Package audit records who changed what. Call Record inside the same
// transaction as the change, so the trail can never miss a committed change
// or contain one that was rolled back.
package audit

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/requestid"
)

// Entry describes one change. Action is entity.verb, e.g. candidate.updated.
type Entry struct {
	Action     string
	EntityType string
	EntityID   string
	// Changes maps field name to {"from": old, "to": new}. For sensitive
	// fields use Redacted so values never reach the audit log.
	Changes map[string]any
}

// Redacted marks a sensitive field as changed without storing its values.
var Redacted = map[string]any{"changed": true, "redacted": true}

// Record writes e to the audit log of the transaction's tenant.
func Record(ctx context.Context, tx pgx.Tx, e Entry) error {
	changes := e.Changes
	if changes == nil {
		changes = map[string]any{}
	}
	data, err := json.Marshal(changes)
	if err != nil {
		return fmt.Errorf("audit: %w", err)
	}
	var reqID *string
	if id := requestid.From(ctx); id != "" {
		reqID = &id
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, changes, request_id)
		VALUES (app_current_tenant(), coalesce(app_current_user(), 'system'), $1, $2, $3, $4, $5)`,
		e.Action, e.EntityType, e.EntityID, data, reqID)
	if err != nil {
		return fmt.Errorf("audit: %w", err)
	}
	return nil
}

// RecordAll writes many entries in one statement (a change made to many
// records at once, such as a word renamed on thousands of candidates).
func RecordAll(ctx context.Context, tx pgx.Tx, entries []Entry) error {
	if len(entries) == 0 {
		return nil
	}
	var reqID *string
	if id := requestid.From(ctx); id != "" {
		reqID = &id
	}
	actions, types, ids, changes := make([]string, len(entries)), make([]string, len(entries)), make([]string, len(entries)), make([]string, len(entries))
	for i, e := range entries {
		c := e.Changes
		if c == nil {
			c = map[string]any{}
		}
		data, err := json.Marshal(c)
		if err != nil {
			return fmt.Errorf("audit: %w", err)
		}
		actions[i], types[i], ids[i], changes[i] = e.Action, e.EntityType, e.EntityID, string(data)
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, changes, request_id)
		SELECT app_current_tenant(), coalesce(app_current_user(), 'system'), a, t, e, c::jsonb, $5
		FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS x(a, t, e, c)`,
		actions, types, ids, changes, reqID)
	if err != nil {
		return fmt.Errorf("audit: %w", err)
	}
	return nil
}

// Diff returns {field: {"from": before, "to": after}} for every field whose
// value differs. Both maps should have the same keys. A record just made
// (Diff of an empty map) gives {}: webhooks and automations receive these
// changes, and must not start carrying a new record's every field.
func Diff(before, after map[string]any) map[string]any {
	out := map[string]any{}
	for k, b := range before {
		if a := after[k]; !reflect.DeepEqual(a, b) {
			out[k] = map[string]any{"from": b, "to": a}
		}
	}
	return out
}

// Logged is one entry read back from the audit log.
type Logged struct {
	ID         string
	ActorID    string
	Action     string
	EntityType string // filled by Page
	EntityID   string // filled by Page
	Changes    map[string]any
	CreatedAt  time.Time
}

// Lately returns the entities of a type that action was recorded about in the
// last while, in the transaction's tenant: what the upkeep tried and is to
// leave alone for a time, also after a restart.
func Lately(ctx context.Context, tx pgx.Tx, action, entityType string, while time.Duration) ([]string, error) {
	rows, err := tx.Query(ctx, `
		SELECT DISTINCT entity_id FROM audit_log
		WHERE tenant_id = app_current_tenant() AND action = $1 AND entity_type = $2
		  AND created_at > now() - make_interval(secs => $3)`, action, entityType, while.Seconds())
	if err != nil {
		return nil, fmt.Errorf("audit: %w", err)
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// Since says whether an action was done to one of some records after a time,
// in the caller's transaction.
func Since(ctx context.Context, tx pgx.Tx, action, entityType string, entityIDs []string, after time.Time) (done bool, err error) {
	err = tx.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM audit_log
		WHERE tenant_id = app_current_tenant() AND entity_type = $1 AND entity_id = ANY($2) AND action = $3 AND created_at > $4)`,
		entityType, entityIDs, action, after).Scan(&done)
	return done, err
}

// List returns the newest entries about one entity (at most limit), in the
// transaction's tenant.
func List(ctx context.Context, tx pgx.Tx, entityType, entityID string, limit int) ([]Logged, error) {
	rows, err := tx.Query(ctx, `
		SELECT id, actor_id, action, changes, created_at FROM audit_log
		WHERE entity_type = $1 AND entity_id = $2
		ORDER BY created_at DESC, id DESC LIMIT $3`, entityType, entityID, limit)
	if err != nil {
		return nil, fmt.Errorf("audit: %w", err)
	}
	defer rows.Close()
	var out []Logged
	for rows.Next() {
		var l Logged
		var raw []byte
		if err := rows.Scan(&l.ID, &l.ActorID, &l.Action, &raw, &l.CreatedAt); err != nil {
			return nil, fmt.Errorf("audit: %w", err)
		}
		if err := json.Unmarshal(raw, &l.Changes); err != nil {
			return nil, fmt.Errorf("audit: %w", err)
		}
		out = append(out, l)
	}
	return out, rows.Err()
}
