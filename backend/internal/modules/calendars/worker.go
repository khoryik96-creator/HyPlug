package calendars

import (
	"context"
	"errors"
	"net/url"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

type reconnectError struct{ message string }

func (e *reconnectError) Error() string { return e.message }
func needsReconnect(err error) bool {
	var r *reconnectError
	var p *providerError
	return errors.As(err, &r) || (errors.As(err, &p) && (p.Status == 401 || p.Status == 403))
}

// networkConns bounds the database connections Outlook work holds at once
// (each holds one while it waits on Microsoft); the rest wait their turn.
const networkConns = 4

// networkTime is the most time one piece of Outlook work takes.
const networkTime = 3 * time.Minute

// signInLeft is how long a sign-in must still last to be used: longer than any
// work that starts with it. One that ended half-way through a long calendar
// would read as access refused, and stop the sync until the person reconnected.
const signInLeft = networkTime + 2*time.Minute

// A pooled connection serializes this user's provider operations without
// holding business-row locks or a transaction while Microsoft answers; at
// most networkConns background ones are held at once, so Outlook syncs never
// starve the pool (they used to open a new database connection per job).
// Background work (sync, push) waits for a slot; a person connecting or
// disconnecting does not queue behind it.
func (s *Service) network(ctx context.Context, tenant, user string, background bool, fn func(context.Context, *pgx.Conn) error) error {
	ctx, cancel := context.WithTimeout(ctx, networkTime)
	defer cancel()
	if background {
		select {
		case s.netSlots <- struct{}{}:
			defer func() { <-s.netSlots }()
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	pc, err := s.pool.Acquire(ctx)
	if err != nil {
		return err
	}
	conn := pc.Conn()
	q := store.New(conn)
	if err := q.LockCalendarNetwork(ctx, store.LockCalendarNetworkParams{TenantID: tenant, UserID: user}); err != nil {
		pc.Release()
		return err
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if q.UnlockCalendarNetwork(cleanup, store.UnlockCalendarNetworkParams{TenantID: tenant, UserID: user}) != nil {
			_ = pc.Hijack().Close(cleanup) // never return a connection that may still hold the lock
			return
		}
		pc.Release()
	}()
	return fn(ctx, conn)
}

// connectionByID reads a connection in its own short transaction (jobs that
// talk to Outlook hold none while they wait).
func (s *Service) connectionByID(ctx context.Context, tenant, id string) (store.CalendarConnection, error) {
	var row store.CalendarConnection
	err := database.InTx(ctx, s.pool, authz.System(tenant), func(tx pgx.Tx) error {
		var err error
		row, err = store.New(tx).CalendarConnectionByID(ctx, id)
		return err
	})
	return row, err
}

func (s *Service) access(ctx context.Context, conn *pgx.Conn, expected store.CalendarConnection) (string, error) {
	var token string
	err := database.InTx(ctx, conn, authz.System(expected.TenantID), func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.LockCalendarUser(ctx, expected.UserID); err != nil {
			return err
		}
		row, err := q.CalendarConnection(ctx, expected.UserID)
		if err != nil {
			return err
		}
		if row.ID != expected.ID {
			return &reconnectError{"Your Outlook connection was changed meanwhile. Check it on the Calendar page."}
		}
		active, err := s.deps.Users.CalendarUserActive(ctx, tx, row.UserID)
		if err != nil {
			return err
		}
		if !active {
			return &reconnectError{"Your HyPlug account may no longer use the calendar. Ask your HyPlug admin."}
		}
		app, err := s.deps.Apps.MicrosoftApp(ctx, tx, row.TenantID)
		if err != nil {
			return err
		}
		if app.ClientID != row.AppClientID || app.ClientSecret == "" {
			return &reconnectError{"Your company's Microsoft connection was changed. Press Reconnect on the Calendar page."}
		}
		var secret tokens
		if err := s.open(row.TenantID, row.UserID, "tokens", row.SealedTokens, &secret); err != nil {
			return &reconnectError{"HyPlug can no longer open your saved Outlook sign-in. Press Reconnect on the Calendar page."}
		}
		if secret.ExpiresAt.Sub(s.now()) > signInLeft {
			token = secret.AccessToken
			s.turns.Name(token, row.Address) // its requests take the mailbox's turns (graphlimit)
			return nil
		}
		if secret.RefreshToken == "" {
			return &reconnectError{"Your Outlook sign-in has ended. Press Reconnect on the Calendar page."}
		}
		next, err := s.exchange(ctx, app, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {secret.RefreshToken}})
		if err != nil {
			var provider *providerError
			if errors.As(err, &provider) && provider.Status == 400 {
				return &reconnectError{"Your Outlook sign-in has ended. Press Reconnect on the Calendar page."}
			}
			return err
		}
		if next.RefreshToken == "" {
			next.RefreshToken = secret.RefreshToken
		}
		if next.Scope == "" {
			next.Scope = secret.Scope
		}
		if !writeScope(next.Scope) {
			return &reconnectError{accessWords}
		}
		sealed, err := s.seal(row.TenantID, row.UserID, "tokens", next)
		if err != nil {
			return err
		}
		if _, err := q.RefreshCalendarTokens(ctx, store.RefreshCalendarTokensParams{ID: row.ID, SealedTokens: sealed}); err != nil {
			return err
		}
		token = next.AccessToken
		s.turns.Name(token, row.Address)
		return nil
	})
	return token, err
}
