package personname

import (
	"encoding/json"
	"os"
	"testing"
)

// testdata/examples.json is shared with the database's app_name_case
// (internal/app's TestNameCaseInTheDatabaseMatchesGo); the Python reader's
// test (ai/tests/test_name_case.py) repeats it. Keep them in step.
func TestTidyPutsAllCapitalsWordsInNormalCapitals(t *testing.T) {
	raw, err := os.ReadFile("testdata/examples.json")
	if err != nil {
		t.Fatal(err)
	}
	var examples [][2]string
	if err := json.Unmarshal(raw, &examples); err != nil {
		t.Fatal(err)
	}
	for _, ex := range examples {
		if got := Tidy(ex[0]); got != ex[1] {
			t.Errorf("Tidy(%q) = %q, want %q", ex[0], got, ex[1])
		}
		if again := Tidy(ex[1]); again != ex[1] {
			t.Errorf("Tidy(%q) is not settled: %q", ex[1], again)
		}
	}
}
