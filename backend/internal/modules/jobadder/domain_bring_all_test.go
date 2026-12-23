package jobadder

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"syscall"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

func TestWhatAnErrorOnOnePersonMeansForTheRun(t *testing.T) {
	t.Parallel()
	pg := func(code string) error { return fmt.Errorf("documents: %w", &pgconn.PgError{Code: code}) }
	for name, c := range map[string]struct {
		err  error
		want trouble
	}{
		"a rule of HyPlug":           {apperr.New(api.ErrorCodeCANDIDATEDUPLICATEEMAIL, "Another candidate already has this email."), troubleRefused},
		"brought in meanwhile":       {apperr.New(api.ErrorCodeJOBADDERALREADYBROUGHT, "x"), troubleGone},
		"removed meanwhile":          {apperr.NotFound("person"), troubleGone},
		"changed at the same moment": {apperr.StaleVersion("candidate"), troubleAgain},
		"the scanner is away":        {apperr.New(api.ErrorCodeSERVICEUNAVAILABLE, "x"), troubleScanner},
		"our own fault":              {apperr.New(api.ErrorCodeINTERNAL, "x"), troublePerson},
		"a file is missing":          {fmt.Errorf("blob: %w", fs.ErrNotExist), troublePerson},
		"took too long":              {context.DeadlineExceeded, troublePerson},
		"a value too long":           {pg("22001"), troublePerson},
		"a rule of the database":     {pg("23514"), troublePerson},
		"a statement timeout":        {pg("57014"), troublePerson},
		"deadlock":                   {pg("40P01"), troubleAgain},
		"serialization":              {pg("40001"), troubleAgain},
		"database disk full":         {pg("53100"), troubleDisk},
		"files disk full":            {fmt.Errorf("blob: %w", syscall.ENOSPC), troubleDisk},
		"files read only":            {fmt.Errorf("blob: %w", syscall.EROFS), troubleDisk},
		"out of memory":              {pg("53200"), troubleDatabase},
		"read-only database":         {pg("25006"), troubleDatabase},
		"corrupted":                  {pg("XX001"), troubleDatabase},
		"database restarting":        {pg("57P01"), troubleConnection},
		"too many connections":       {pg("53300"), troubleConnection},
		"connection cut":             {fmt.Errorf("receive message: %w", io.ErrUnexpectedEOF), troubleConnection},
	} {
		assert.Equal(t, c.want, troubleOf(c.err), name)
	}
}

func TestWhySomeoneWasNotBroughtInIsSaidPlainly(t *testing.T) {
	t.Parallel()
	r := refusalOf(apperr.New(api.ErrorCodeCANDIDATEDUPLICATEPHONE, "Another candidate with this name already has this phone number.").
		WithDetail("existingCandidateId", "cnd_1"))
	require.NotNil(t, r.CandidateID)
	assert.Equal(t, refusal{Code: "CANDIDATE_DUPLICATE_PHONE", Message: "Another candidate with this name already has this phone number.", CandidateID: r.CandidateID}, r)
	assert.Equal(t, "cnd_1", *r.CandidateID)

	r = refusalOf(errors.New("ERROR: value too long for Dana Lim (SQLSTATE 22001)"))
	assert.True(t, r.Failed)
	assert.Equal(t, "INTERNAL", r.Code)
	assert.NotContains(t, r.Message, "Dana", "never what the server said")
	assert.Contains(t, refusalOf(fs.ErrNotExist).Message, "missing on the server")
}

func TestARunsPace(t *testing.T) {
	t.Parallel()
	start := time.Date(2026, 12, 23, 8, 0, 0, 0, time.UTC)
	at := func(d time.Duration) time.Time { return start.Add(d) }
	n := func(v int) *int { return &v }

	p := pace{}.roll(0, start)
	assert.Equal(t, 0, p.From)
	assert.Nil(t, p.Per)
	assert.Nil(t, p.perMinute(3, at(5*time.Second)), "too soon to say")
	assert.Equal(t, n(120), p.perMinute(60, at(30*time.Second)), "so far")

	same := p.roll(60, at(30*time.Second))
	assert.Equal(t, p, same, "counts on for two minutes")
	next := p.roll(240, at(2*time.Minute))
	assert.Equal(t, n(120), next.Per)
	assert.Equal(t, 240, next.From)
	after := next.roll(240+400, at(4*time.Minute))
	assert.Equal(t, n(160), after.Per, "half of the last two minutes' 200, half of what it was")
	assert.Equal(t, n(120), pace{Per: n(120)}.roll(50, start).Per, "goes on from the last pace after a pause")

	assert.Equal(t, 667, minutesFor(80_000, 120))
	assert.Equal(t, 1, minutesFor(3, 120))
	assert.Zero(t, minutesFor(0, 120))
	assert.Zero(t, minutesFor(10, 0))
}

func TestTheRoomARunNeeds(t *testing.T) {
	t.Parallel()
	const gb = 1 << 30
	r := roomFor(80_000, 20_000, 40*gb, 60*gb, keepFree, 14, true)
	assert.Greater(t, r.Need, int64(40*gb), "their files are copied, and more")
	assert.True(t, r.Enough())
	assert.False(t, r.ForBackup(), "the first backup copies the new files once more")
	assert.True(t, roomFor(80_000, 20_000, 40*gb, 60*gb, keepFree, 14, false).ForBackup(), "backups on another disk")
	assert.False(t, roomFor(80_000, 20_000, 40*gb, 41*gb, keepFree, 14, true).Enough())
	assert.True(t, roomFor(80_000, 20_000, 40*gb, -1, keepFree, 14, true).Enough(), "not known: not held against it")

	// Each backup kept holds the whole database again, and each file is kept once for all of them.
	one, all := roomFor(80_000, 0, 4*gb, 20*gb, keepFree, 1, true), roomFor(80_000, 0, 4*gb, 20*gb, keepFree, 14, true)
	assert.Equal(t, one.Need, all.Need)
	assert.Equal(t, 14*(one.Backup-4*gb), all.Backup-4*gb)
	assert.True(t, one.ForBackup(), "the first night's fits")
	assert.False(t, all.ForBackup(), "the fourteenth's would not")
	assert.Equal(t, one, roomFor(80_000, 0, 4*gb, 20*gb, keepFree, 0, true), "one is always kept")
	assert.Equal(t, "2.5 GB", gigabytes(5*gb/2))
}

func TestWhyARunIsPausedIsSaidPlainly(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "Paused by Mei Tan.", pausedMessage("person", "Mei Tan", "Dana Lim", keepFree))
	assert.Contains(t, pausedMessage("access", "", "Dana Lim", keepFree), "Dana Lim can no longer sign in")
	for _, why := range []string{"failures", "disk", "database", "scanner", "import", "died"} {
		assert.Contains(t, pausedMessage(why, "", "Dana Lim", keepFree), "Go on", why)
	}
}
