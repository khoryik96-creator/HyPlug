// Package graphlimit keeps HyPlug's requests to one Outlook mailbox within
// Microsoft Graph's limits. Microsoft lets one app have at most four requests
// in flight at once for a mailbox ("MailboxConcurrency"), and answers any
// more with 429 ApplicationThrottled; when it is busy or HyPlug asked too
// much, it says how long to wait (Retry-After).
//
// Every request for a mailbox (its mail and its calendar alike) takes a turn
// first and gives it back once Microsoft's answer has been read. One process
// takes at most Share turns at once per mailbox; HyPlug's API and its worker
// are separate processes (deploy/docker-compose.yml), so together they keep
// to Microsoft's four. A request waits for its turn, first come first served,
// rather than fail. While Microsoft has asked for a wait (Heed), every
// request for that mailbox waits it out when it is short (Patience), or is
// refused at once (Paused) without asking Microsoft.
//
// A mailbox is known by its address. A request names it by its access token,
// which Name ties to the address: the mail and the calendar each have their
// own token for the same mailbox, and tokens are renewed every hour. A token
// never named counts as a mailbox of its own.
//
// Turns and waits are kept in memory, per process: a process that starts
// again learns of a wait from Microsoft's next answer.
package graphlimit

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/semaphore"
)

const (
	// Share is how many requests one process has in flight at once for one
	// mailbox: the API and the worker, two each, together Microsoft's four.
	Share = 2
	// Patience is the longest a request waits out a wait Microsoft asked
	// for; asked to wait longer, it is refused at once (Paused).
	Patience = 5 * time.Second
	// DefaultPause is the wait after a 429 that names none.
	DefaultPause = 2 * time.Second
	// MaxPause is the longest a mailbox is held: a wait asked longer is
	// learnt again from Microsoft's next answer.
	MaxPause = 10 * time.Minute
	// nameKept is how long a token stays tied to its mailbox (Microsoft's
	// access tokens last about an hour).
	nameKept = 2 * time.Hour
)

// Paused is a request refused without asking Microsoft: it asked HyPlug to
// wait for the mailbox until then.
type Paused struct{ Until time.Time }

func (p *Paused) Error() string {
	return "Microsoft asked HyPlug to wait before asking this mailbox again"
}

// Limiter is one process's turns and waits per mailbox. A nil Limiter limits
// nothing.
type Limiter struct {
	share int
	mu    sync.Mutex
	boxes map[string]*mailbox
	names map[string]name // a token's hash -> its mailbox
}

type mailbox struct {
	turns *semaphore.Weighted
	users int       // requests holding or waiting for a turn
	until time.Time // Microsoft asked for a wait until then
}

type name struct {
	mailbox string
	at      time.Time
}

// New is a limiter giving each mailbox share turns at once (at least one).
func New(share int) *Limiter {
	return &Limiter{share: max(share, 1), boxes: map[string]*mailbox{}, names: map[string]name{}}
}

func tokenKey(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// Name ties an access token to its mailbox's address.
func (l *Limiter) Name(token, address string) {
	address = strings.ToLower(strings.TrimSpace(address))
	if l == nil || token == "" || address == "" {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	for k, n := range l.names {
		if now.Sub(n.at) > nameKept {
			delete(l.names, k)
		}
	}
	l.names[tokenKey(token)] = name{mailbox: "mailbox:" + address, at: now}
}

// box is token's mailbox, counted as used by one more request when use.
func (l *Limiter) box(token string, use bool) (string, *mailbox) {
	key := "token:" + tokenKey(token)
	if n, ok := l.names[tokenKey(token)]; ok && time.Since(n.at) <= nameKept {
		key = n.mailbox
	}
	b := l.boxes[key]
	if b == nil {
		l.sweep()
		b = &mailbox{turns: semaphore.NewWeighted(int64(l.share))}
		l.boxes[key] = b
	}
	if use {
		b.users++
	}
	return key, b
}

// sweep forgets the mailboxes no request uses and none waits for.
func (l *Limiter) sweep() {
	now := time.Now()
	for key, b := range l.boxes {
		if b.users == 0 && !now.Before(b.until) {
			delete(l.boxes, key)
		}
	}
}

func (l *Limiter) leave(key string, b *mailbox) {
	l.mu.Lock()
	defer l.mu.Unlock()
	b.users--
	if b.users == 0 && !time.Now().Before(b.until) && l.boxes[key] == b {
		delete(l.boxes, key)
	}
}

// Take waits for a turn for token's mailbox, and out a short wait Microsoft
// asked for; release gives the turn back (once is enough; more is harmless).
// It fails with *Paused when Microsoft asked for a longer wait (or one
// ending after ctx's deadline), or with ctx's error.
func (l *Limiter) Take(ctx context.Context, token string) (release func(), err error) {
	if l == nil {
		return func() {}, nil
	}
	l.mu.Lock()
	key, b := l.box(token, true)
	l.mu.Unlock()
	if err := l.waitOut(ctx, b); err != nil {
		l.leave(key, b)
		return nil, err
	}
	if err := b.turns.Acquire(ctx, 1); err != nil {
		l.leave(key, b)
		return nil, err
	}
	// Microsoft may have asked for a wait while this waited its turn.
	if err := l.waitOut(ctx, b); err != nil {
		b.turns.Release(1)
		l.leave(key, b)
		return nil, err
	}
	var once sync.Once
	return func() {
		once.Do(func() {
			b.turns.Release(1)
			l.leave(key, b)
		})
	}, nil
}

func (l *Limiter) waitOut(ctx context.Context, b *mailbox) error {
	for {
		l.mu.Lock()
		until := b.until
		l.mu.Unlock()
		wait := time.Until(until)
		if wait <= 0 {
			return nil
		}
		if deadline, ok := ctx.Deadline(); wait > Patience || (ok && deadline.Before(until)) {
			return &Paused{Until: until}
		}
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}

// Pause holds every request for token's mailbox until then (at most MaxPause
// from now): Microsoft asked HyPlug to wait.
func (l *Limiter) Pause(token string, until time.Time) {
	if l == nil {
		return
	}
	until = minTime(until, time.Now().Add(MaxPause))
	l.mu.Lock()
	defer l.mu.Unlock()
	_, b := l.box(token, false)
	if until.After(b.until) {
		b.until = until
	}
}

// Heed reads Microsoft's answer to a request made with token: until when it
// asked HyPlug to wait (Retry-After; zero when it did not). A 429 (too many
// requests), or a 503 (busy) that asks for a wait, holds the mailbox till
// then (Pause); a 429 that names no wait holds it DefaultPause.
func (l *Limiter) Heed(token string, status int, header http.Header) time.Time {
	until := RetryAfter(header)
	if status == http.StatusTooManyRequests && until.IsZero() {
		until = time.Now().Add(DefaultPause)
	}
	if status == http.StatusTooManyRequests || (status == http.StatusServiceUnavailable && !until.IsZero()) {
		l.Pause(token, until)
	}
	return until
}

// RetryAfter is when an answer's Retry-After (seconds, or a date) says to ask
// again: zero when it says nothing usable or more than a day.
func RetryAfter(header http.Header) time.Time {
	raw := strings.TrimSpace(header.Get("Retry-After"))
	if raw == "" {
		return time.Time{}
	}
	now := time.Now()
	if seconds, err := strconv.Atoi(raw); err == nil {
		if seconds > 0 && seconds <= 86400 {
			return now.Add(time.Duration(seconds) * time.Second)
		}
		return time.Time{}
	}
	if at, err := http.ParseTime(raw); err == nil && at.After(now) && at.Sub(now) <= 24*time.Hour {
		return at
	}
	return time.Time{}
}

func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}
