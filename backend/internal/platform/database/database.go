// Package database connects to PostgreSQL and runs every unit of work inside
// a transaction scoped to one tenant and one principal.
//
// InTx is the only way application code should touch the database. It sets
// app.tenant_id, app.user_id, app.permissions and the candidate scope
// (app.scope_users, app.scope_jobs) with SET LOCAL semantics, so row-level
// security limits every query to that tenant, salary rows to permitted users
// and candidates to those the user may see, and nothing leaks to the next
// transaction on a pooled connection.
package database

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Connect opens a connection pool and checks the database is reachable.
func Connect(ctx context.Context, url string) (*pgxpool.Pool, error) {
	return ConnectWhenUp(ctx, url, 0, 0, nil)
}

// ConnectWhenUp is Connect for a program that starts together with its
// database (the whole server started again): one that is not up yet gets as
// long as wait to come, and waiting is told once why there is a wait. A
// database that is there and refuses (a wrong password, no such database)
// fails at once: waiting would not mend it. The pool may open at least n
// connections (pgx allows one per processor, 4 at least); an address that
// says how many itself (pool_max_conns) is taken at its word.
func ConnectWhenUp(ctx context.Context, url string, n int32, wait time.Duration, waiting func(why error)) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("database: %w", err)
	}
	if !strings.Contains(url, "pool_max_conns") {
		cfg.MaxConns = max(cfg.MaxConns, n)
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("database: %w", err)
	}
	giveUp := time.Now().Add(wait)
	for told := false; ; told = true {
		err := pool.Ping(ctx)
		if err == nil {
			return pool, nil
		}
		if ctx.Err() != nil || !notUpYet(err) || !time.Now().Before(giveUp) {
			pool.Close()
			return nil, fmt.Errorf("database: cannot reach the database: %w", err)
		}
		if !told && waiting != nil {
			waiting(err)
		}
		select {
		case <-ctx.Done():
		case <-time.After(time.Second):
		}
	}
}

// notUpYet reports whether a failed connection means the database is not
// there yet: nothing listens, its name is not known yet, or it says that it
// is starting or stopping (57P01 to 57P03).
func notUpYet(err error) bool {
	var said *pgconn.PgError
	if errors.As(err, &said) {
		return said.Code == "57P01" || said.Code == "57P02" || said.Code == "57P03"
	}
	var connect *pgconn.ConnectError
	return errors.As(err, &connect)
}

// InTx runs fn in a transaction scoped to p. If fn returns an error (or
// panics) everything it did is rolled back.
func InTx(ctx context.Context, pool interface {
	Begin(context.Context) (pgx.Tx, error)
}, p authz.Principal, fn func(pgx.Tx) error) error {
	if p.TenantID == "" {
		return errors.New("database: InTx needs a principal with a tenant")
	}
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx,
			`SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true), set_config('app.permissions', $3, true),
			        set_config('app.scope_users', $4, true), set_config('app.scope_jobs', $5, true)`,
			p.TenantID, p.UserID, p.PermissionCSV(), p.ScopeUsersSetting(), p.ScopeJobsSetting(),
		); err != nil {
			return fmt.Errorf("database: scoping transaction: %w", err)
		}
		return fn(tx)
	})
}

// PlanAfresh has PostgreSQL plan each query of the rest of tx for the tables
// as they are now. It otherwise goes on with the plan a connection made
// earlier, until the tables are next counted: one made while they were nearly
// empty compares every row with every other, and takes hours once an import
// has filled them (1.286.0). For a query over a whole company's records, where
// planning costs next to nothing.
func PlanAfresh(ctx context.Context, tx pgx.Tx) error {
	if _, err := tx.Exec(ctx, `SELECT set_config('plan_cache_mode', 'force_custom_plan', true)`); err != nil {
		return fmt.Errorf("database: planning afresh: %w", err)
	}
	return nil
}

// TenantOf is the company tx is scoped to, for work in it that has no
// principal at hand to ask ("" outside any company).
func TenantOf(ctx context.Context, tx pgx.Tx) (string, error) {
	var id string
	if err := tx.QueryRow(ctx, `SELECT coalesce(app_current_tenant(), '')`).Scan(&id); err != nil {
		return "", fmt.Errorf("database: reading the company: %w", err)
	}
	return id, nil
}

// AsSystem runs fn in tx scoped to the whole company (the system principal),
// then puts the caller's scope back. It is for checks a caller's own limits
// must not narrow: whether an interview still exists is not the same as
// whether this user may see it. It stays in tx, so it sees and waits on
// nothing tx does not (a second transaction would wait on tx's own locks).
func AsSystem(ctx context.Context, tx pgx.Tx, tenantID string, fn func() error) error {
	return AsPrincipal(ctx, tx, authz.System(tenantID), fn)
}

// AsPrincipal temporarily applies the actor's scope in the caller's
// transaction, restoring the original actor before any other work.
func AsPrincipal(ctx context.Context, tx pgx.Tx, p authz.Principal, fn func() error) error {
	const keys = `'app.tenant_id','app.user_id','app.permissions','app.scope_users','app.scope_jobs'`
	var saved []string
	if err := tx.QueryRow(ctx, `SELECT array_agg(coalesce(current_setting(k, true), '') ORDER BY n) FROM unnest(ARRAY[`+keys+`]) WITH ORDINALITY AS t(k, n)`).Scan(&saved); err != nil {
		return fmt.Errorf("database: reading scope: %w", err)
	}
	set := func(v []string) error {
		_, err := tx.Exec(ctx, `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true), set_config('app.permissions', $3, true),
			set_config('app.scope_users', $4, true), set_config('app.scope_jobs', $5, true)`, v[0], v[1], v[2], v[3], v[4])
		return err
	}
	if err := set([]string{p.TenantID, p.UserID, p.PermissionCSV(), p.ScopeUsersSetting(), p.ScopeJobsSetting()}); err != nil {
		return fmt.Errorf("database: changing actor: %w", err)
	}
	err := fn()
	if restore := set(saved); restore != nil && err == nil {
		err = fmt.Errorf("database: restoring scope: %w", restore)
	}
	return err
}

// CheckRestrictedRole refuses to run the app as a database role that would
// bypass row-level security: a superuser, a role with BYPASSRLS, or the owner
// of the tables. Called at startup by the API and the worker.
func CheckRestrictedRole(ctx context.Context, pool *pgxpool.Pool) error {
	var user string
	var super, bypass, ownsTables bool
	err := pool.QueryRow(ctx, `
		SELECT current_user, r.rolsuper, r.rolbypassrls,
		       EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
		               WHERE n.nspname = 'public' AND c.relkind = 'r' AND pg_get_userbyid(c.relowner) = current_user)
		FROM pg_roles r WHERE r.rolname = current_user`).Scan(&user, &super, &bypass, &ownsTables)
	if err != nil {
		return fmt.Errorf("database: checking role: %w", err)
	}
	switch {
	case super:
		return fmt.Errorf("database: HP_DATABASE_URL connects as %q, a superuser, which bypasses tenant isolation; use the restricted app role", user)
	case bypass:
		return fmt.Errorf("database: role %q has BYPASSRLS, which bypasses tenant isolation; use the restricted app role", user)
	case ownsTables:
		return fmt.Errorf("database: role %q owns the tables, which bypasses tenant isolation; connect as the restricted app role, not the migration role", user)
	}
	return nil
}

// IsUniqueViolation reports whether err is a unique-constraint violation on
// the named constraint or index.
func IsUniqueViolation(err error, constraint string) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == constraint
}

// IsCheckViolation reports whether err is a value the named check of a table
// refuses.
func IsCheckViolation(err error, constraint string) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23514" && pgErr.ConstraintName == constraint
}

// IsForeignKeyViolation reports whether err is a foreign-key violation: a
// record still referred to (often by rows the user cannot see).
func IsForeignKeyViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503"
}

// IsNoRows reports whether err means the query returned no row.
func IsNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
