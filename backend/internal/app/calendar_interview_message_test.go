package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	portfolio = "Please bring your portfolio." // the instructions the test's interview starts with
	signedOff = `<div data-signature="true"><p>Demo, Orbit Recruitment</p></div>`
)

// What was changed in an interview's text after its invitation went out stayed
// in HyPlug whenever the invitation carried a formatted message (a signature is
// enough): Outlook got the old message again. A text added later has to reach
// the candidate whatever the invitation began with.
func TestAnInterviewsTextChangedLaterReachesTheCandidate(t *testing.T) {
	t.Parallel()
	const added = "Bring your IC. The guard at Orbit Tower has your name."
	for name, tc := range map[string]struct {
		invite outlookInvite
		before func(c candidateFollowUp)
		kept   []string // of what the candidate had
		gone   []string
	}{
		"a plain text": {gone: []string{portfolio}},
		"a formatted one, signed": {
			invite: outlookInvite{bodyHTML: "<p><b>Please bring</b> your portfolio.</p><p><br></p>" + signedOff},
			kept:   []string{"Demo, Orbit Recruitment"}, gone: []string{portfolio, "portfolio"},
		},
		"a formatted one, on Teams": {
			invite: outlookInvite{teams: true, strict: true, bodyHTML: "<p>" + portfolio + "</p>" + signedOff},
			kept:   []string{"Demo, Orbit Recruitment", trialJoin}, gone: []string{portfolio},
		},
		"a template's own message above the signature": {
			invite: outlookInvite{bodyHTML: "<p>Hi Nadia,</p><p>We would like to meet you.</p>" + signedOff},
			before: func(c candidateFollowUp) { c.change(map[string]any{"instructions": nil}) },
			kept:   []string{"We would like to meet you.", "Demo, Orbit Recruitment"},
		},
		"rewritten in Outlook meanwhile": {
			before: func(c candidateFollowUp) {
				c.change(map[string]any{"instructions": nil})
				c.editInOutlook(func(e map[string]any) {
					e["body"] = map[string]any{"contentType": "text", "content": strings.Repeat("Parking is at level 2. ", 100)}
				})
			},
			kept: []string{"Parking is at level 2."},
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			c := startOutlookInvitation(t, tc.invite)
			if tc.before != nil {
				tc.before(c)
			}
			patches := c.patches()
			c.change(map[string]any{"instructions": added})
			_, _, body := c.there()
			assert.Contains(t, body, added)
			for _, words := range tc.kept {
				assert.Contains(t, body, words)
			}
			for _, words := range tc.gone {
				assert.NotContains(t, body, words, "the new text takes the place of the old one")
			}
			assert.Equal(t, patches+1, c.patches(), "one update for the candidate")
			assert.EqualValues(t, "sent", c.invitation().Status)

			// Changed once more, only the newest text is there.
			c.change(map[string]any{"instructions": "Come to level 5."})
			_, _, body = c.there()
			assert.Contains(t, body, "Come to level 5.")
			assert.NotContains(t, body, "Bring your IC")
			for _, words := range tc.kept {
				assert.Contains(t, body, words)
			}
			assert.Empty(t, c.unsent())
		})
	}
}

// A new text as long as the old one was taken for no change at all.
func TestAnInterviewsTextOfTheSameLengthIsSaved(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{})
	c.change(map[string]any{"instructions": "Come at 10 am to level 4."})
	c.change(map[string]any{"instructions": "Come at 11 am to level 5."})
	assert.Equal(t, "Come at 11 am to level 5.", orEmpty(c.interview().Instructions))
	_, _, body := c.there()
	assert.Contains(t, body, "Come at 11 am to level 5.")
}

// The form opens with the message as the candidate has it, and what is saved
// there is what the candidate gets: formatting, signature and all.
func TestAnInvitationsMessageIsChangedAsTheCandidateSeesIt(t *testing.T) {
	t.Parallel()
	first := "<p>Hi Nadia, <b>see you</b> there.</p>" + signedOff
	c := startOutlookInvitation(t, outlookInvite{teams: true, strict: true, bodyHTML: first})
	assert.Equal(t, first, orEmpty(c.invitation().BodyHtml))

	version, patches := c.interview().Version, c.patches()
	second := "<p>Hi Nadia, <b>see you</b> at <i>level 5</i>.</p>" + signedOff
	c.change(map[string]any{"invitation": map[string]any{"bodyHtml": second + "<script>x()</script>"}})
	_, _, body := c.there()
	assert.Contains(t, body, "<b>see you</b> at <i>level 5</i>.")
	assert.Contains(t, body, trialJoin, "its join details stay")
	assert.NotContains(t, body, "script")
	assert.NotContains(t, body, "there.")
	assert.Equal(t, second, orEmpty(c.invitation().BodyHtml))
	assert.Equal(t, patches+1, c.patches())
	iv := c.interview()
	assert.Greater(t, iv.Version, version, "a form opened before is told that it is out of date")
	assert.Equal(t, portfolio, orEmpty(iv.Instructions), "what was not given stays")

	// The same again changes nothing.
	c.change(map[string]any{"invitation": map[string]any{"bodyHtml": second}})
	assert.Equal(t, iv.Version, c.interview().Version)
	assert.Equal(t, patches+1, c.patches())

	// Emptied, only Outlook's join details are left.
	c.change(map[string]any{"instructions": nil, "invitation": map[string]any{"bodyHtml": "<p><br></p>"}})
	_, _, body = c.there()
	assert.NotContains(t, body, "see you")
	assert.Contains(t, body, trialJoin)
	assert.Empty(t, orEmpty(c.invitation().BodyHtml))

	res := c.a.request(http.MethodPatch, c.path, c.user, map[string]any{"version": c.interview().Version,
		"invitation": map[string]any{"bodyHtml": strings.Repeat(`<a href="https://x.test/a">"q"</a>`, 860)}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "too long once made safe: %s", res.Body)
}

// A message rewritten in Outlook is what the form opens with, so nothing
// written there is lost when it is changed in HyPlug.
func TestAMessageRewrittenInOutlookIsChangedInHyPlug(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{bodyHTML: "<p>Hi Nadia.</p>" + signedOff})
	c.editInOutlook(func(e map[string]any) {
		e["body"] = map[string]any{"contentType": "text", "content": "Hi Nadia.\nParking <B2> & lift 3."}
	})
	assert.Equal(t, "<p>Hi Nadia.<br>Parking &lt;B2&gt; &amp; lift 3.</p>", orEmpty(c.invitation().BodyHtml))
	c.change(map[string]any{"invitation": map[string]any{"bodyHtml": "<p>Hi Nadia.</p><p>Parking B2, <b>lift 4</b>.</p>"}})
	_, _, body := c.there()
	assert.Contains(t, body, "<b>lift 4</b>")
	assert.NotContains(t, body, "lift 3")
	// From here on it is HyPlug's again: moved, the message stays.
	c.change(map[string]any{"title": "Second interview"})
	title, _, body := c.there()
	assert.Contains(t, title, "Second interview")
	assert.Contains(t, body, "<b>lift 4</b>")
}

// A colleague who changes the interview changes the organizer's invitation; who
// may only read interviews does not see the message.
func TestAColleaguesChangeToTheMessageGoesOutFromTheOrganizersCalendar(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{panel: true, bodyHTML: "<p>Hi Nadia.</p>" + signedOff})
	colleague := c.users[api.RoleOwner].Token
	read := func(token string) (state api.InterviewInvitation) {
		res := c.a.request(http.MethodGet, c.path+"/outlook-invitation", token, nil)
		require.Equal(t, 200, res.Status, "%s", res.Body)
		res.JSON(&state)
		return state
	}
	assert.Contains(t, orEmpty(read(colleague).BodyHtml), "Hi Nadia.")
	assert.Empty(t, orEmpty(read(c.users[api.RoleHiringManager].Token).BodyHtml), "who cannot change it is not shown it")
	res := c.a.request(http.MethodPatch, c.path, colleague, map[string]any{"version": c.interview().Version,
		"invitation": map[string]any{"bodyHtml": "<p>Hi Nadia, level 5.</p>" + signedOff}})
	require.Equal(t, 200, res.Status, "%s", res.Body)
	runCoreJobsUntilIdle(t, c.a, c.tenant)
	_, _, body := c.there()
	assert.Contains(t, body, "Hi Nadia, level 5.")
}
