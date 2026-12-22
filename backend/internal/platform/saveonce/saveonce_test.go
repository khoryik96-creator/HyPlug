package saveonce_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/saveonce"
)

func TestPrintTellsWhatWasSentApart(t *testing.T) {
	t.Parallel()
	one := saveonce.Print("cand_1", "Call back Monday", true, []string{"usr_1"})
	assert.Equal(t, one, saveonce.Print("cand_1", "Call back Monday", true, []string{"usr_1"}))
	for _, other := range [][]any{
		{"cand_1", "Call back Tuesday", true, []string{"usr_1"}},
		{"cand_1", "Call back Monday", false, []string{"usr_1"}},
		{"cand_1", "Call back Monday", true, []string{}},
		{"cand_1Call back Monday", "", true, []string{"usr_1"}}, // never run together
	} {
		assert.NotEqual(t, one, saveonce.Print(other...))
	}
	assert.NotContains(t, one, "Monday")
}

func TestCheckKey(t *testing.T) {
	t.Parallel()
	assert.Empty(t, saveonce.CheckKey(""), "none sent")
	assert.Empty(t, saveonce.CheckKey("4f1c8a52-9a70-4b0e-8a4b-0d9d0f6f2b11"))
	for _, bad := range []string{"short", "with spaces in the key", strings.Repeat("a", 65)} {
		assert.NotEmpty(t, saveonce.CheckKey(bad), bad)
	}
}
