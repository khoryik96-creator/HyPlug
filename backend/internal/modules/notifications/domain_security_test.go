package notifications

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func failedSignIns(n int, subject string, from time.Time) []SecurityEntry {
	out := make([]SecurityEntry, n)
	for i := range out {
		out[i] = SecurityEntry{ID: fmt.Sprintf("aud_%s_%d", subject, i), Action: "user.sign_in_failed", At: from.Add(time.Duration(i) * time.Minute),
			Actor: "Automatic", SubjectID: subject, Subject: "Aisha Rahman", Changes: map[string]any{"from": fmt.Sprintf("203.0.113.%d", i)}}
	}
	return out
}

func TestFailedSignInsOnlyMakeANoticeOnceTheyKeepComing(t *testing.T) {
	loc := kl(t)
	morning := time.Date(2026, 12, 7, 9, 0, 0, 0, loc)
	assert.Empty(t, securityItems(failedSignIns(FailedSignInsAlert-1, "usr_1", morning), loc), "a few are people mistyping")

	entries := failedSignIns(FailedSignInsAlert-1, "usr_1", morning)
	entries = append(entries, SecurityEntry{ID: "aud_x", Action: "user.two_step_failed", At: morning.Add(time.Hour), SubjectID: "usr_1",
		Subject: "Aisha Rahman", Changes: map[string]any{"from": "198.51.100.7"}})
	entries = append(entries, failedSignIns(3, "usr_2", morning)...)
	items := securityItems(entries, loc)
	require.Len(t, items, 1, "wrong codes count too; another person's few do not")
	it := items[0]
	assert.Equal(t, KindSecurity, it.Kind)
	assert.Equal(t, "5 failed sign-ins as Aisha Rahman", it.Title)
	assert.Equal(t, "A wrong password or two-step code, the last from 198.51.100.7", it.Detail)
	assert.Equal(t, morning.Add(time.Hour), it.At)
	assert.Equal(t, "#/settings/audit-log?what=sign-ins&from=2026-12-07&to=2026-12-07", it.Href)

	// Each day of the agency's own is counted apart, and keeps its own notice.
	late := time.Date(2026, 12, 7, 23, 58, 0, 0, loc)
	split := securityItems(failedSignIns(8, "usr_1", late), loc) // 2 before midnight, 6 after
	require.Len(t, split, 1)
	assert.Equal(t, "6 failed sign-ins as Aisha Rahman", split[0].Title)
	assert.Contains(t, split[0].Href, "from=2026-12-08")
}

func TestSecurityNoticesForChangesThatMatter(t *testing.T) {
	at := time.Date(2026, 12, 7, 2, 0, 0, 0, time.UTC)
	entry := func(action string, changes map[string]any) SecurityEntry {
		return SecurityEntry{ID: "aud_" + action, Action: action, At: at, Actor: "Farid Kamal", SubjectID: "usr_9", Subject: "Siti Aisyah", Changes: changes}
	}
	items := securityItems([]SecurityEntry{
		entry("user.updated", map[string]any{"role": map[string]any{"from": "recruiter", "to": "admin"}}),
		entry("user.updated", map[string]any{"teamId": map[string]any{"from": "", "to": "tm_1"}}),
		entry("user.updated", map[string]any{"namedRoleId": map[string]any{"from": "", "to": "nrole_1"}}),
		entry("user.two_step_disabled", nil),
		entry("user.two_step_reset", nil),
		entry("role.access_changed", map[string]any{"role": "recruiter"}),
		entry("api_key.created", map[string]any{"name": "Zapier"}),
		entry("candidate.exported", map[string]any{"count": float64(1234)}),
		entry("contact.exported", map[string]any{"count": float64(BigExport - 1)}),
		entry("company.exported", map[string]any{"count": float64(BigExport)}),
	}, time.UTC)
	var titles []string
	for _, it := range items {
		titles = append(titles, it.Title+" | "+it.Detail)
		assert.Equal(t, KindSecurity, it.Kind)
		assert.Equal(t, at, it.At)
	}
	assert.Equal(t, []string{
		"Siti Aisyah is now an admin | By Farid Kamal, was a recruiter",
		"What Siti Aisyah may do changed | By Farid Kamal, given another role",
		"Two-step sign-in turned off for Siti Aisyah | By Farid Kamal",
		"Two-step sign-in reset for Siti Aisyah | By Farid Kamal",
		"What a role may do changed | By Farid Kamal",
		"New API key | By Farid Kamal",
		"Farid Kamal exported 1,234 candidates | A download of many records at once",
		"Farid Kamal exported 500 companies | A download of many records at once",
	}, titles, "a team change and a small export are not notices")
	assert.Equal(t, "#/settings/audit-log", items[0].Href, "a person's role: in the whole log (Roles and access is what roles may do)")
	assert.Equal(t, "#/settings/audit-log?what=roles", items[4].Href)
}

func TestSecurityNoticesAreInTheMorningEmail(t *testing.T) {
	now := time.Date(2026, 12, 7, 8, 0, 0, 0, time.UTC)
	items := []Item{
		{ID: "security:a", Kind: KindSecurity, Title: "New API key", Detail: "By Farid Kamal", Href: "#/settings/audit-log", At: now.Add(-2 * time.Hour)},
		{ID: "security:b", Kind: KindSecurity, Title: "Old", At: now.Add(-48 * time.Hour)},
	}
	picked := DigestFor(items, now.Add(-24*time.Hour))
	require.Len(t, picked, 1, "only those since the last email")
	subject, body, ok := DigestText(picked, "https://hyplug.example")
	require.True(t, ok)
	assert.Equal(t, "Today: 1 security notice", subject)
	assert.Contains(t, body, "\nSecurity\n- New API key (By Farid Kamal)\n  https://hyplug.example/#/settings/audit-log\n")
	assert.Contains(t, Kinds, KindSecurity, "it can be turned off like the others")
}
