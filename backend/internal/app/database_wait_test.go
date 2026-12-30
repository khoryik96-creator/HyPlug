package app_test

import (
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"log/slog"
	"net"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/config"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// When the server itself starts again, the API and the worker start together
// with their database. They used to give up at once and be started again and
// again, each time perhaps at another address, and the web app went on asking
// at the old one: every sign-in got a 502 until somebody restarted it.

// lateDatabase is the test database at an address of its own where nothing
// listens until come is called; the first connections after that are told
// that it is still starting.
type lateDatabase struct {
	addr     string
	url      string
	starting atomic.Int32 // how many connections are still told so
}

func newLateDatabase(t *testing.T) *lateDatabase {
	t.Helper()
	free, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	d := &lateDatabase{addr: free.Addr().String()}
	require.NoError(t, free.Close()) // nothing listens there now
	u, err := url.Parse(testutil.Current.AppURL + "&pool_max_conns=4")
	require.NoError(t, err)
	u.Host = d.addr
	d.url = u.String()
	return d
}

func (d *lateDatabase) come(t *testing.T) {
	t.Helper()
	real, err := url.Parse(testutil.Current.AppURL)
	require.NoError(t, err)
	l, err := net.Listen("tcp", d.addr)
	require.NoError(t, err)
	t.Cleanup(func() { _ = l.Close() })
	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				return
			}
			if d.starting.Add(-1) >= 0 {
				go sayStarting(conn)
				continue
			}
			go passOn(conn, real.Host)
		}
	}()
}

// sayStarting answers as PostgreSQL does while it puts its files right.
func sayStarting(conn net.Conn) {
	defer func() { _ = conn.Close() }()
	size := make([]byte, 4)
	if _, err := io.ReadFull(conn, size); err != nil {
		return
	}
	_, _ = io.CopyN(io.Discard, conn, int64(binary.BigEndian.Uint32(size))-4)
	fields := "SFATAL\x00VFATAL\x00C57P03\x00Mthe database system is starting up\x00\x00"
	answer := append([]byte{'E'}, binary.BigEndian.AppendUint32(nil, uint32(len(fields)+4))...) //nolint:gosec // a short text
	_, _ = conn.Write(append(answer, fields...))
}

func passOn(conn net.Conn, host string) {
	defer func() { _ = conn.Close() }()
	to, err := net.Dial("tcp", host)
	if err != nil {
		return
	}
	defer func() { _ = to.Close() }()
	go func() { _, _ = io.Copy(to, conn); _ = to.Close() }()
	_, _ = io.Copy(conn, to)
}

// syncedLog is a log two goroutines may use.
type syncedLog struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (l *syncedLog) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buf.Write(p)
}
func (l *syncedLog) String() string { l.mu.Lock(); defer l.mu.Unlock(); return l.buf.String() }

func TestTheAppWaitsForADatabaseThatIsNotUpYet(t *testing.T) {
	t.Parallel()
	late := newLateDatabase(t)
	late.starting.Store(2)
	env := map[string]string{
		"HP_ENV": config.EnvTest, "HP_DATABASE_URL": late.url, "HP_AUTH_JWT_SECRET": testutil.JWTSecret,
		"HP_FILES_DIR": filesDir, "HP_FILES_URL_SECRET": "files-secret-for-tests-0123456789abcdef", "HP_INTERNAL_BASE_URL": "http://api.test",
	}
	cfg, err := config.Load(func(k string) string { return env[k] })
	require.NoError(t, err)
	log := &syncedLog{}
	type started struct {
		close func()
		err   error
	}
	up := make(chan started, 1)
	go func() {
		_, closeDeps, err := app.NewDeps(context.Background(), cfg, slog.New(slog.NewJSONHandler(log, nil)))
		up <- started{closeDeps, err}
	}()

	require.Eventually(t, func() bool { return strings.Contains(log.String(), "waiting for the database") }, 10*time.Second, 20*time.Millisecond,
		"nothing listens yet: it says so and waits")
	select {
	case s := <-up:
		t.Fatalf("gave up before the database came: %v", s.err)
	default:
	}
	late.come(t)
	select {
	case s := <-up:
		require.NoError(t, s.err, "the database came, and said twice that it was still starting")
		s.close()
	case <-time.After(30 * time.Second):
		t.Fatal("the database is up, and the app does not find it")
	}
	assert.Equal(t, 1, strings.Count(log.String(), "waiting for the database"), "said once, not every second")
}

func TestADatabaseThatRefusesIsNotWaitedFor(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	u, err := url.Parse(testutil.Current.AppURL)
	require.NoError(t, err)
	u.Path = "/no_such_database"
	began := time.Now()
	_, err = database.ConnectWhenUp(ctx, u.String(), 0, time.Minute, func(why error) { t.Errorf("waited for a refusal: %v", why) })
	require.ErrorContains(t, err, "cannot reach the database")
	assert.Less(t, time.Since(began), 30*time.Second)

	// One that never comes is given up after the wait, and a stop ends the wait.
	late := newLateDatabase(t)
	_, err = database.ConnectWhenUp(ctx, late.url, 0, 1500*time.Millisecond, nil)
	require.ErrorContains(t, err, "cannot reach the database")
	stopped, stop := context.WithCancel(ctx)
	_, err = database.ConnectWhenUp(stopped, late.url, 0, time.Hour, func(error) { stop() })
	require.Error(t, err, "told to stop while it waited")
}
