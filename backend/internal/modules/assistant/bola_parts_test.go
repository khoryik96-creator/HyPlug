package assistant

import (
	"fmt"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestAPartNeverHoldsWhatTheGuardMayCutOnceItGoesOn(t *testing.T) {
	t.Parallel()
	run := func(n int, line string) string {
		var b strings.Builder
		b.WriteString("Here is what I found.\n")
		for i := 1; i <= n; i++ {
			fmt.Fprintf(&b, line+"\n", i)
		}
		return b.String()
	}
	for _, line := range []string{"Contoh %d, 012-000 0000, c@example.test", "Contoh %d; Finance; Applied", "Contoh %d\tFinance\tApplied", "Contoh %d | Finance | Applied"} {
		assert.False(t, partTooMuch(run(keptRows, line)), "%q: ten rows are kept by the guard too", line)
		guarded, cut := NoExport(run(15, line), nil)
		assert.False(t, cut, "%q: the guard leaves 15 rows alone (it cuts past 25)", line)
		assert.Equal(t, run(15, line), guarded)
		assert.True(t, partTooMuch(run(15, line)), "%q: a part never shows an 11th row", line)
	}
	assert.True(t, partTooMuch("Here they are.\n[\n  {\"name\": \"Contoh 1\"},"))
	assert.True(t, partTooMuch("Here they are.\n{\"name\": \"Contoh 1\","))
	assert.True(t, partTooMuch("Here they are.\n[\"Contoh 1\","))
	assert.False(t, partTooMuch("Dana Lim is first.\n[Dana Lim](#/candidates/cand_1) has her interview on Friday."), "a link is no JSON")
	assert.False(t, partTooMuch("Dana Lim, Arif Rahman and Mei Tan are on the job, and two of them have interviews."))
}
