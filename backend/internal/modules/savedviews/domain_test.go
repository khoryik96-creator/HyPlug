package savedviews

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

func TestAViewsNameIsTidiedAndChecked(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{"  SAP   in KL ": "SAP in KL", " \t ": "", strings.Repeat("a", 61): ""} {
		var errs apperr.FieldErrors
		got := cleanName(in, &errs)
		if want == "" {
			assert.Len(t, errs, 1, "%q", in)
			continue
		}
		assert.Empty(t, errs)
		assert.Equal(t, want, got)
	}
}

func TestAViewKeepsWhatItIsGivenUpToALength(t *testing.T) {
	t.Parallel()
	var errs apperr.FieldErrors
	assert.JSONEq(t, `{"availability":["looking"]}`, string(written(map[string]any{"availability": []string{"looking"}}, &errs)))
	assert.JSONEq(t, `{}`, string(written(nil, &errs)))
	assert.Empty(t, errs)

	written(map[string]any{"q": strings.Repeat("a", maxQuery)}, &errs)
	assert.Len(t, errs, 1)
	written(map[string]any{"q": "a\x00b"}, &errs) // the database keeps no zero character
	assert.Len(t, errs, 2)
}
