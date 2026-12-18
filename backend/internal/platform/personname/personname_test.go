package personname

import (
	"encoding/json"
	"os"
	"testing"
)

// Examples is testdata/examples.json: whole names, and first and last names
// tidied as parts of the whole (TidyIn). Shared with the database's
// app_name_case (internal/app's TestNameCaseInTheDatabaseMatchesGo) and the
// Python reader's tidy_case (ai/tests/test_name_case.py): keep them in step.
type Examples struct {
	Names [][2]string `json:"names"`
	Parts [][4]string `json:"parts"` // first, last, then the two tidied
}

func TestTidyPutsAllCapitalsWordsInNormalCapitals(t *testing.T) {
	raw, err := os.ReadFile("testdata/examples.json")
	if err != nil {
		t.Fatal(err)
	}
	var ex Examples
	if err := json.Unmarshal(raw, &ex); err != nil {
		t.Fatal(err)
	}
	for _, n := range ex.Names {
		if got := Tidy(n[0]); got != n[1] {
			t.Errorf("Tidy(%q) = %q, want %q", n[0], got, n[1])
		}
		if again := Tidy(n[1]); again != n[1] {
			t.Errorf("Tidy(%q) is not settled: %q", n[1], again)
		}
	}
	for _, p := range ex.Parts {
		whole := p[0] + " " + p[1]
		first, last := TidyIn(p[0], whole), TidyIn(p[1], whole)
		if first != p[2] || last != p[3] {
			t.Errorf("TidyIn(%q, %q) = %q, %q; want %q, %q", p[0], p[1], first, last, p[2], p[3])
		}
		if again := TidyIn(first, first+" "+last); again != first {
			t.Errorf("TidyIn(%q) is not settled: %q", first, again)
		}
	}
}
