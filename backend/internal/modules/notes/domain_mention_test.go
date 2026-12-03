package notes

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

func TestOthersTaggedOnceEachWithoutTheAuthor(t *testing.T) {
	assert.Equal(t, []string{"usr_b", "usr_c"}, OthersTagged([]string{"usr_b", "usr_a", "", "usr_c", "usr_b"}, "usr_a"))
	assert.Equal(t, []string{}, OthersTagged(nil, "usr_a"))
}

func TestCannotRead(t *testing.T) {
	recruiter := authz.NewPrincipal("t", "usr_r", "", "", api.RoleRecruiter)
	sourcer := authz.NewPrincipal("t", "usr_s", "", "", api.RoleSourcer)
	none := authz.NewPrincipal("t", "usr_n", "", "", "")
	plain := Draft{SubjectType: "candidate", Kind: "general"}
	sensitive := Draft{SubjectType: "candidate", Kind: "call", Sensitive: true}
	call := Draft{SubjectType: "candidate", Kind: KindTranscript, Sensitive: true}

	assert.Empty(t, CannotRead("Ana", sourcer, true, plain))
	assert.Equal(t, "Ana cannot see this candidate", CannotRead("Ana", sourcer, false, plain), "out of their scope")
	assert.Equal(t, "Ana cannot see this company", CannotRead("Ana", none, true, Draft{SubjectType: "company"}), "no notes:read")
	assert.Equal(t, "Ana cannot read sensitive notes", CannotRead("Ana", sourcer, true, sensitive))
	assert.Empty(t, CannotRead("Ana", recruiter, true, sensitive))
	assert.Empty(t, CannotRead("Ana", recruiter, true, call), "recruiters see salaries")
	assert.Equal(t, "Ana cannot read a whole call", CannotRead("Ana", authz.NewPrincipalWithAccess("t", "usr_x", "", "", api.RoleRecruiter,
		[]api.Permission{api.PermissionNotesRead, api.PermissionNotesSensitiveRead}, authz.Scope{}), true, call))
}
