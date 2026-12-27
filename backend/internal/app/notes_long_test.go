package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The notes of a long call are kept: 30,000 characters, and the line saying
// who made it when that was a colleague. More is refused, on the call and on
// a note typed or edited, saying how much a note holds.
func TestTheNotesOfALongCallAreKept(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token, colleague := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin]
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	long := strings.Repeat("薪", 30000) // counted in characters, not bytes
	path := "/v1/candidates/" + dana.Id + "/screening-calls"
	call := func(notes string) *response {
		return a.request(http.MethodPost, path, token, map[string]any{"version": dana.Version, "notes": notes, "calledBy": colleague.ID})
	}

	assert.Equal(t, []string{"notes"}, fieldNames(t, call(long+"薪").Error()))
	res := call(long)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	kept := a.notesOn(token, "candidate", dana.Id)
	require.Len(t, kept, 1)
	line, body, found := strings.Cut(kept[0].Body, "\n\n")
	require.True(t, found)
	assert.True(t, strings.HasPrefix(line, "Call on ") && strings.Contains(line, " by "), line)
	assert.Equal(t, long, body)

	typed := a.mustNote(token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": long})
	a.mustEdit(token, typed, map[string]any{"body": strings.Repeat("新", 30000)})
	tooLong := strings.Repeat("新", 30201)
	for _, res := range []*response{
		a.noteWith(token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": tooLong}),
		a.editNote(token, typed.Id, map[string]any{"version": typed.Version + 1, "body": tooLong}),
	} {
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Contains(t, string(res.Body), "is too long (at most 30000 characters)")
	}
}
