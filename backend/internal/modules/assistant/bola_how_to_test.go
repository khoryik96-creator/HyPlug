package assistant

import (
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

func roleWith(perms ...api.Permission) Role {
	has := map[api.Permission]bool{}
	for _, p := range perms {
		has[p] = true
	}
	return Role{Can: func(p api.Permission) bool { return has[p] }, Says: func(p api.Permission) string { return permissionWords()[p] }}
}

var exportsTopic = HowToTopic{ID: "exports", Title: "Export to Excel or CSV", Parts: []HowToPart{
	{Heading: "Export candidates", Needs: []api.Permission{api.PermissionCandidatesExport}, Points: []string{"Candidates › Export gives an Excel file of what the search finds."}},
	{Heading: "Export jobs", Needs: []api.Permission{api.PermissionJobsExport}, Points: []string{"Jobs › Export gives the jobs list."}},
}}

// The AI worker's prompt names this section, and the Settings menu names the place: the words must stay the same.
func TestHowToSectionIsAsBolaIsToldToReadIt(t *testing.T) {
	assert.Equal(t, "HyPlug's Help (how to use HyPlug, in its own words)", HowToTitle)
	assert.Equal(t, "Settings › Roles and access", RolesPlace)
	routes, err := os.ReadFile("../../../../web/src/routes.tsx")
	require.NoError(t, err)
	assert.Contains(t, string(routes), `label: "Roles and access", href: "#/access"`, "the Settings menu still calls it that")
	assert.Nil(t, HowToSections(nil, roleWith()), "none sent: no section")
}

// Their role decides: a part they may not use comes with no steps, and says so.
func TestHowToGivesNoStepsForWhatTheRoleMayNotUse(t *testing.T) {
	s := HowToSections([]HowToTopic{exportsTopic}, roleWith(api.PermissionJobsExport))
	require.Len(t, s, 1)
	assert.Equal(t, HowToTitle, s[0].Title)
	text := s[0].Text
	assert.Contains(t, text, "- Export candidates (their role may not use this: Export candidates; no steps given)")
	assert.NotContains(t, text, "Candidates › Export gives", "no steps for what they may not do")
	assert.Contains(t, text, "- Export jobs (their role may use this): Jobs › Export gives the jobs list.")
	assert.Contains(t, text, "The agency's owner can change what each role may do, in Settings › Roles and access.")
	assert.NotContains(t, text, "candidates:export", "never a permission's code")

	allowed := HowToSections([]HowToTopic{exportsTopic}, roleWith(api.PermissionCandidatesExport, api.PermissionJobsExport))[0].Text
	assert.Contains(t, allowed, "Candidates › Export gives an Excel file")

	mixed := HowToTopic{ID: "x", Title: "X", Parts: []HowToPart{{Heading: "Both", Needs: []api.Permission{api.PermissionCandidatesExport, api.PermissionJobsExport}, Points: []string{"Do it."}}}}
	assert.Contains(t, HowToSections([]HowToTopic{mixed}, roleWith(api.PermissionJobsExport))[0].Text,
		"- Both (their role may: Export the job list; may not: Export candidates): Do it.")

	free := HowToTopic{ID: "y", Title: "Y", Parts: []HowToPart{{Heading: "Anyone", Points: []string{"Click it."}}}}
	assert.Contains(t, HowToSections([]HowToTopic{free}, roleWith())[0].Text, "- Anyone: Click it.", "no needs: no tag")
}

func TestHowToDropsATopicTheRoleMayNotUse(t *testing.T) {
	audit := HowToTopic{ID: "audit", Title: "Audit log", Needs: []api.Permission{api.PermissionAuditlogRead},
		Parts: []HowToPart{{Heading: "Read it", Points: []string{"Settings › Audit log lists every change."}}}}
	text := HowToSections([]HowToTopic{audit}, roleWith())[0].Text
	assert.Contains(t, text, "## Audit log: their role may not use this (")
	assert.Contains(t, text, "No steps given.")
	assert.NotContains(t, text, "lists every change")
	assert.NotContains(t, text, "Read it")
}

func TestHowToSaysWhoChangesRoles(t *testing.T) {
	owner := roleWith(api.PermissionIdentityRolesManage)
	owner.ManagesRoles = true
	text := HowToSections([]HowToTopic{exportsTopic}, owner)[0].Text
	assert.Contains(t, text, "They may change what each role may do themselves, in Settings › Roles and access.")
	assert.NotContains(t, text, "The agency's owner can change")

	p := authz.NewPrincipal("t", "u", "a@b.c", "Mei Tan", api.RoleOwner)
	assert.True(t, roleOf(p).ManagesRoles)
	assert.False(t, roleOf(authz.NewPrincipal("t", "u", "a@b.c", "Arif Rahman", api.RoleRecruiter)).ManagesRoles)
}

func TestHowToIsCapped(t *testing.T) {
	long := strings.Repeat("word ", 140) // 700 runes
	point := func(i int) string { return string(rune('A'+i)) + " " + long }
	var topics []HowToTopic
	for ti := range 4 {
		topic := HowToTopic{ID: "t", Title: "Topic " + string(rune('1'+ti))}
		for pi := range 5 {
			part := HowToPart{Heading: "Part " + string(rune('1'+pi))}
			for i := range 9 {
				part.Points = append(part.Points, point(i))
			}
			topic.Parts = append(topic.Parts, part)
		}
		topics = append(topics, topic)
	}
	text := HowToSections(topics, roleWith())[0].Text
	assert.LessOrEqual(t, runeLen(text), maxHowToText)
	assert.Contains(t, text, "## Topic 1\n- Part 1: A ", "topic 1's first part stays")
	assert.NotContains(t, text, "Topic 4", "three topics at most")

	// Without the total cap: 4 parts, 8 points, each clipped to 600.
	one := HowToSections([]HowToTopic{{ID: "t", Title: "T", Parts: []HowToPart{
		{Heading: "P1", Points: []string{"a", "b", "c", "d", "e", "f", "g", "h", "i"}},
		{Heading: "P2", Points: []string{"x"}}, {Heading: "P3", Points: []string{"x"}}, {Heading: "P4", Points: []string{"x"}}, {Heading: "P5", Points: []string{"x"}},
	}}}, roleWith())[0].Text
	assert.Contains(t, one, "- P1: a b c d e f g h\n", "eight points at most")
	assert.NotContains(t, one, "P5", "four parts at most")
	clipped := HowToSections([]HowToTopic{{ID: "t", Title: "T", Parts: []HowToPart{{Heading: "P", Points: []string{long}}}}}, roleWith())[0].Text
	_, after, _ := strings.Cut(clipped, "- P: ")
	assert.Equal(t, maxHowToPoint, runeLen(after)+1, "a point is clipped to 600 runes (and trimmed)")
}

// Help carries no money; a salary would be taken out, but a number of rows is kept.
func TestHowToTakesOutSalaryButKeepsCounts(t *testing.T) {
	topic := HowToTopic{ID: "t", Title: "T", Parts: []HowToPart{{Heading: "P", Points: []string{"Expected salary RM 5,000 for Dana Lim.", "Export gives up to 10,000 rows."}}}}
	text := HowToSections([]HowToTopic{topic}, roleWith())[0].Text
	assert.Contains(t, text, "[salary removed]")
	assert.NotContains(t, text, "5,000")
	assert.Contains(t, text, "up to 10,000 rows")
}

func TestPermissionSaysIsWordsNotCodes(t *testing.T) {
	assert.Equal(t, "Export candidates", PermissionSays("Export candidates (what a search finds) to Excel or CSV; salaries only with candidates.compensation:read."))
	assert.Equal(t, "a permission of its own", PermissionSays("candidates:export."))
	for _, d := range authz.Catalog() {
		s := PermissionSays(d.Description)
		assert.NotEmpty(t, s, d.Permission)
		assert.NotRegexp(t, `[\w.]+:\w+`, s, d.Permission)
	}
}

func TestHowToIsForAChatOnly(t *testing.T) {
	_, err := CheckQuestion(Question{SubjectType: "candidate", SubjectID: "cand_1", Kind: "question", Question: ptr("how do I export?"), HowTo: []HowToTopic{exportsTopic}})
	var ae *apperr.Error
	require.ErrorAs(t, err, &ae)
	assert.Contains(t, ae.Details["fields"], apperr.FieldError{Field: "howTo", Message: "only for a chat (subjectType chat)"})
	_, err = CheckQuestion(Question{SubjectType: SubjectChat, SubjectID: "me", Kind: "question", Question: ptr("how do I export?"), HowTo: []HowToTopic{exportsTopic}})
	assert.NoError(t, err)

	assert.Equal(t, map[string]any{"kind": "question", "howTo": []string{"exports"}}, withHowTo(map[string]any{"kind": "question"}, []HowToTopic{exportsTopic}))
	assert.Equal(t, map[string]any{"kind": "question"}, withHowTo(map[string]any{"kind": "question"}, nil))
}
