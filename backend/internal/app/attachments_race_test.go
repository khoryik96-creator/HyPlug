package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The virus check of a file being added can take seconds. A contact merged
// into another meanwhile is gone: the file is refused, not left with them.
func TestAFileAddedToAContactBeingMergedIsNeverLeftBehind(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	token := tenant.Users[api.RoleOwner].Token
	company := a.createCompany(token, map[string]any{"name": "Contoh Berhad"})
	keep := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "Dana", "lastName": "Lim"})
	merge := func(duplicateID string) {
		var now api.Contact
		a.request(http.MethodGet, "/v1/contacts/"+keep.Id, token, nil).JSON(&now)
		res := a.request(http.MethodPost, "/v1/contacts/"+keep.Id+"/merge", token, map[string]any{"duplicateId": duplicateID, "version": now.Version})
		assert.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	rows := func() string {
		return adminText(t, `SELECT count(*)::text FROM attachment WHERE tenant_id = $1`, tenant.ID)
	}

	t.Run("merged during its virus check", func(t *testing.T) {
		twin := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "Dana", "lastName": "Lim"})
		a.deps.Files.ScanWith(func([]byte) (string, error) { merge(twin.Id); return "", nil })
		defer a.deps.Files.ScanWith(nil)
		assert.Equal(t, http.StatusNotFound, a.attach(token, "contact", twin.Id, "card.pdf", minimalPDF).Status)
		assert.Equal(t, "0", rows())
	})

	t.Run("merged while it is being added: the merge waits, and takes it along", func(t *testing.T) {
		twin := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "Dana", "lastName": "Lim"})
		whileWaiting(t, func(tx pgx.Tx) { // as adding it does
			_, err := tx.Exec(context.Background(), `SELECT pg_advisory_xact_lock_shared(hashtextextended('attachment subjects:' || $1, 0))`, tenant.ID)
			require.NoError(t, err)
			_, err = tx.Exec(context.Background(), `INSERT INTO attachment (tenant_id, subject_type, subject_id, file_name, content_type, size_bytes, sha256, storage_key, created_by)
				VALUES ($1, 'contact', $2, 'card.pdf', 'application/pdf', 1, repeat('a', 64), 'k', 'system')`, tenant.ID, twin.Id)
			require.NoError(t, err)
		}, func() { merge(twin.Id) })
		assert.Equal(t, []string{"card.pdf"}, a.attachments(token, "contact", keep.Id))
	})
}
