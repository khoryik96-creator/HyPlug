// Package virusscan checks files for viruses with ClamAV's scanning service
// (clamd), which HyPlug's server runs beside it when HP_CLAMAV_ADDR is set.
// A file is sent over clamd's INSTREAM command, in chunks, and clamd answers
// "stream: OK" or "stream: <what it found> FOUND". Nothing is written to disk
// on clamd's side, and the file never leaves the server.
package virusscan

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"time"
)

// chunk is how much is sent at a time (clamd's StreamMaxLength still limits
// the whole file).
const chunk = 64 << 10

// Scanner talks to clamd at Addr (host:port).
type Scanner struct {
	Addr    string
	Timeout time.Duration // for the whole check; 0: 2 minutes
}

// Scan returns what clamd found in data ("" when it is clean). An error
// means it could not be checked (clamd down, still loading its signatures,
// or the file bigger than it accepts).
func (s Scanner) Scan(data []byte) (string, error) {
	timeout := s.Timeout
	if timeout == 0 {
		timeout = 2 * time.Minute
	}
	// Put, which calls it, has no request to follow: the deadline below
	// bounds the whole check instead.
	dialer := net.Dialer{Timeout: 10 * time.Second}
	conn, err := dialer.DialContext(context.Background(), "tcp", s.Addr)
	if err != nil {
		return "", fmt.Errorf("virusscan: %w", err)
	}
	defer func() { _ = conn.Close() }()
	if err := conn.SetDeadline(time.Now().Add(timeout)); err != nil {
		return "", fmt.Errorf("virusscan: %w", err)
	}
	if _, err := conn.Write([]byte("zINSTREAM\x00")); err != nil {
		return "", fmt.Errorf("virusscan: %w", err)
	}
	var size [4]byte
	for rest := data; len(rest) > 0; {
		n := min(len(rest), chunk)
		binary.BigEndian.PutUint32(size[:], uint32(n))
		if _, err := conn.Write(append(size[:], rest[:n]...)); err != nil {
			return "", fmt.Errorf("virusscan: %w", err)
		}
		rest = rest[n:]
	}
	if _, err := conn.Write([]byte{0, 0, 0, 0}); err != nil { // the end
		return "", fmt.Errorf("virusscan: %w", err)
	}
	reply, err := io.ReadAll(conn)
	if err != nil && !errors.Is(err, io.EOF) {
		return "", fmt.Errorf("virusscan: %w", err)
	}
	return Answer(string(bytes.TrimRight(reply, "\x00\n")))
}

// Answer reads clamd's reply to a stream: what it found, "" when clean.
func Answer(reply string) (string, error) {
	reply = strings.TrimPrefix(reply, "stream: ")
	switch {
	case reply == "OK":
		return "", nil
	case strings.HasSuffix(reply, " FOUND"):
		return strings.TrimSuffix(reply, " FOUND"), nil
	}
	return "", fmt.Errorf("virusscan: clamd answered %q", reply)
}
