package documents

import (
	"testing"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
)

// "HyPlug's free rules read it" is never said of a CV the AI read in the
// archive, its answer given back.
func TestAnImportedCVSaysTheFreeRulesReadItOnlyWhenTheyDidAlone(t *testing.T) {
	rules, withAI := "rules@17", "rules@17+ai-history"
	for _, c := range []struct {
		imported bool
		parser   *string
		want     bool
	}{{true, nil, true}, {true, &rules, true}, {true, &withAI, false}, {false, &rules, false}, {false, &withAI, false}} {
		if got := fromRow(store.Document{ReadFree: c.imported, Parser: c.parser}).FreeReading; got != c.want {
			t.Errorf("imported %v, read by %v: %v, want %v", c.imported, c.parser, got, c.want)
		}
	}
}
