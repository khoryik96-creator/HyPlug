package virusscan

import (
	"bytes"
	"net"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/virusscan/virusscantest"
)

func TestScanFindsTheTestVirusAndPassesACleanFile(t *testing.T) {
	s := Scanner{Addr: virusscantest.Clamd(t)}
	found, err := s.Scan([]byte("Siti Aisyah, Accountant, Kuala Lumpur"))
	require.NoError(t, err)
	assert.Empty(t, found)

	big := append(bytes.Repeat([]byte("CV "), 100_000), []byte(virusscantest.EICAR)...) // over several chunks
	found, err = s.Scan(big)
	require.NoError(t, err)
	assert.Equal(t, "Eicar-Test-Signature", found)
}

func TestScanSaysWhenItCannotCheck(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	addr := l.Addr().String()
	require.NoError(t, l.Close())
	_, err = Scanner{Addr: addr}.Scan([]byte("x"))
	assert.Error(t, err, "nothing listening")

	_, err = Answer("INSTREAM size limit exceeded. ERROR")
	assert.Error(t, err)
	found, err := Answer("stream: Win.Test.EICAR_HDB-1 FOUND")
	require.NoError(t, err)
	assert.Equal(t, "Win.Test.EICAR_HDB-1", found)
}
