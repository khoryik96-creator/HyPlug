package app_test

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// rewrite changes the invitation's text in Outlook at that time, before HyPlug has seen it.
func (c candidateFollowUp) rewrite(text string, at time.Time) {
	c.t.Helper()
	c.outlook(func(f *outlookFixture) {
		for _, e := range f.events {
			e["body"] = map[string]any{"contentType": "text", "content": text}
			e["changeKey"] = "rewritten-in-outlook"
			e["lastModifiedDateTime"] = at.UTC().Format(time.RFC3339Nano)
		}
	})
}

// One deleted in Outlook, or without its candidate there, waits for its
// organizer's word; sent again (the form's Send update does that), it goes out
// with what was changed since.
func TestAMessageChangedWhileItsInvitationIsGoneGoesWithTheNextOne(t *testing.T) {
	t.Parallel()
	for name, take := range map[string]func(c candidateFollowUp){
		"deleted": func(c candidateFollowUp) {
			c.outlook(func(f *outlookFixture) { clear(f.events) })
			refreshOutlook(c.t, c.a, c.user, c.tenant)
		},
		"candidate taken off": func(c candidateFollowUp) {
			c.editInOutlook(func(e map[string]any) {
				e["attendees"] = []any{outlookAttendee("panel.guest@example.test", "required")}
			})
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			c := startOutlookInvitation(t, outlookInvite{bodyHTML: "<p>" + portfolio + "</p>" + signedOff})
			take(c)
			c.change(map[string]any{"instructions": "Bring your IC."})
			state := c.interview().Invitation
			require.NotNil(t, state)
			assert.EqualValues(t, "conflict", state.Status, "nobody is invited anew unasked")
			require.True(t, state.CanSend)

			res := c.a.request(http.MethodPost, c.path+"/outlook-invitation", c.user, inviteInput(c.interview(), false))
			require.Equal(t, 202, res.Status, "%s", res.Body)
			runCoreJobsUntilIdle(t, c.a, c.tenant)
			_, _, body := c.there()
			assert.Contains(t, body, "Bring your IC.")
			assert.Contains(t, body, "Demo, Orbit Recruitment")
			assert.NotContains(t, body, "portfolio")
			assert.EqualValues(t, "sent", c.interview().Invitation.Status)
			c.outlook(func(f *outlookFixture) {
				for _, e := range f.events {
					if people, _ := e["attendees"].([]any); len(people) > 0 {
						assert.Contains(t, fmt.Sprint(people), c.email, "the candidate is on it")
					}
				}
			})
			assert.Empty(t, c.unsent())
		})
	}
}

// A message changed in HyPlug was dropped without a word when Outlook's had
// been changed too: what was saved last goes, and where that is Outlook's, the
// organizer is asked.
func TestAMessageChangedInHyPlugAndInOutlookIsNeverDropped(t *testing.T) {
	t.Parallel()
	const hers = "Bring your IC."
	t.Run("changed in HyPlug last", func(t *testing.T) {
		t.Parallel()
		c := startOutlookInvitation(t, outlookInvite{strict: true, bodyHTML: "<p>" + portfolio + "</p>" + signedOff})
		c.rewrite("Written in Outlook.", time.Now().Add(-time.Minute))
		c.change(map[string]any{"instructions": hers})
		_, _, body := c.there()
		assert.Contains(t, body, hers)
		assert.Empty(t, c.unsent())
	})
	t.Run("changed in Outlook last", func(t *testing.T) {
		t.Parallel()
		c := startOutlookInvitation(t, outlookInvite{strict: true, bodyHTML: "<p>" + portfolio + "</p>" + signedOff})
		c.rewrite("Written in Outlook.", time.Now().Add(time.Hour))
		c.change(map[string]any{"instructions": hers})
		_, _, body := c.there()
		assert.Equal(t, "Written in Outlook.", body)
		state := c.interview().Invitation
		require.NotNil(t, state)
		assert.EqualValues(t, "conflict", state.Status)
		assert.True(t, state.CanSend)
		assert.Contains(t, orEmpty(state.Issue), "Its text was changed in both Outlook and HyPlug.")
		require.Len(t, c.unsent(), 1)

		res := c.a.request(http.MethodPost, c.path+"/outlook-invitation", c.user, inviteInput(c.interview(), false))
		require.Equal(t, 202, res.Status, "%s", res.Body)
		runCoreJobsUntilIdle(t, c.a, c.tenant)
		_, _, body = c.there()
		assert.Contains(t, body, hers)
		assert.EqualValues(t, "sent", c.interview().Invitation.Status)
		assert.Empty(t, c.unsent())
	})
	t.Run("only moved in HyPlug, Outlook's text stays", func(t *testing.T) {
		t.Parallel()
		when := `<p>See you <span data-field="interview.when">soon</span>.</p>`
		c := startOutlookInvitation(t, outlookInvite{strict: true, bodyHTML: when + signedOff})
		c.rewrite("Written in Outlook.", time.Now().Add(-time.Minute))
		c.change(map[string]any{"startsAt": c.iv.StartsAt.Add(time.Hour)})
		_, start, body := c.there()
		assert.Equal(t, "Written in Outlook.", body)
		assert.Contains(t, start, c.iv.StartsAt.Add(time.Hour).UTC().Format("2006-01-02T15:04"))
	})
}

// An edit made while the one before is on its way to Outlook follows it.
func TestAMessageChangedWhileTheLastOneIsBeingSentFollowsIt(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{strict: true, bodyHTML: "<p>" + portfolio + "</p>" + signedOff})
	var marked []string
	mark := func() {
		var on *string
		assert.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT remote_snapshot->>'hyplugTextChanged' FROM calendar_event WHERE source='interview_invitation' AND source_id=$1`, c.iv.Id).Scan(&on))
		if on == nil {
			on = new(string)
		}
		marked = append(marked, *on)
	}
	c.outlook(func(f *outlookFixture) {
		f.onWrite = func() {
			mark()
			f.onWrite = mark
			res := c.a.request(http.MethodPatch, c.path, c.user, map[string]any{"version": c.interview().Version, "instructions": "Come to level 6."})
			assert.Equal(t, 200, res.Status, "%s", res.Body)
		}
	})
	c.change(map[string]any{"instructions": "Come to level 5."})
	_, _, body := c.there()
	assert.Contains(t, body, "Come to level 6.")
	assert.NotContains(t, body, "level 5")
	assert.Equal(t, []string{"true", "true"}, marked, "the second one is still marked as changed after the first one's receipt")
	mark()
	assert.Empty(t, marked[2])
	assert.Empty(t, c.unsent())
}

// Each interview says where its invitation stands, and who can send it: one
// saved without an invitation looked no different from one that was sent.
func TestAnInterviewSaysWhereItsInvitationStands(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{panel: true})
	list := func(token string) map[string]*api.InterviewInvitationState {
		res := c.a.request(http.MethodGet, "/v1/applications/"+c.iv.ApplicationId+"/interviews", token, nil)
		require.Equal(t, 200, res.Status, "%s", res.Body)
		var all api.InterviewList
		res.JSON(&all)
		states := map[string]*api.InterviewInvitationState{}
		for _, iv := range all.Items {
			states[iv.Title] = iv.Invitation
		}
		return states
	}
	schedule := func(title string) api.Interview {
		return c.a.interview(http.MethodPost, "/v1/applications/"+c.iv.ApplicationId+"/interviews", c.user, map[string]any{
			"title": title, "startsAt": c.iv.StartsAt.Add(24 * time.Hour), "durationMinutes": 30, "mode": "phone", "interviewerIds": []string{c.userID}, "ignoreClashes": true,
		}, http.StatusCreated)
	}
	saved, past := schedule("Saved only"), schedule("Long gone")
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE interview SET starts_at = now() - interval '2 hours', ends_at = now() - interval '90 minutes' WHERE id = $1`, past.Id)
	require.NoError(t, err)
	assert.EqualValues(t, "none", saved.Invitation.Status, "said as it is saved")

	mine := list(c.user)
	assert.EqualValues(t, "sent", mine[c.iv.Title].Status)
	assert.False(t, mine[c.iv.Title].CanSend, "nothing to send")
	assert.EqualValues(t, "none", mine["Saved only"].Status)
	assert.True(t, mine["Saved only"].CanSend)
	assert.Nil(t, mine["Long gone"], "nobody is invited to what is over")
	colleague, manager := c.users[api.RoleOwner].Token, c.users[api.RoleHiringManager].Token
	assert.Nil(t, list(colleague)["Saved only"], "who has no Outlook calendar cannot send it")

	// Outlook refuses the next change.
	c.outlook(func(f *outlookFixture) { f.writeStatus = http.StatusBadRequest })
	c.change(map[string]any{"title": "Second talk"})
	c.outlook(func(f *outlookFixture) { f.writeStatus = 0 })
	state := list(c.user)["Second talk"]
	assert.EqualValues(t, "failed", state.Status)
	assert.True(t, state.CanSend)
	assert.NotEmpty(t, orEmpty(state.Issue))
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE calendar_event SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' WHERE source = 'interview_invitation' AND source_id = $1`, c.iv.Id)
	require.NoError(t, err)
	assert.False(t, list(c.user)["Second talk"].CanSend, "it is over")
	for _, token := range []string{colleague, manager} {
		state := list(token)["Second talk"]
		assert.EqualValues(t, "failed", state.Status)
		assert.False(t, state.CanSend)
		assert.Equal(t, "It is not in Outlook as it is here. Only the person who sent it can send it again.", orEmpty(state.Issue))
	}
}

// Changing only what the candidate reads asks nothing about clashes that were
// accepted when the interview got its time.
func TestAnInterviewsTextAloneAsksAboutNoClash(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{panel: true})
	c.a.interview(http.MethodPost, "/v1/applications/"+c.iv.ApplicationId+"/interviews", c.user, map[string]any{
		"title": "At the same time", "startsAt": c.iv.StartsAt, "durationMinutes": 45, "mode": "phone", "interviewerIds": []string{c.userID, c.managerID}, "ignoreClashes": true,
	}, http.StatusCreated)
	c.change(map[string]any{"instructions": "Bring your IC."})
	assert.Equal(t, "Bring your IC.", orEmpty(c.interview().Instructions))
	c.change(map[string]any{"interviewerIds": []string{c.userID}}) // nobody new, the time stands

	patch := func(fields map[string]any) int {
		fields["version"] = c.interview().Version
		return c.a.request(http.MethodPatch, c.path, c.user, fields).Status
	}
	assert.Equal(t, http.StatusConflict, patch(map[string]any{"interviewerIds": []string{c.userID, c.managerID}}), "someone new may be busy")
	assert.Equal(t, http.StatusConflict, patch(map[string]any{"startsAt": c.iv.StartsAt.Add(15 * time.Minute)}))
}

// A Teams meeting chosen after the invitation went out is made by Outlook, and
// the candidate gets its link.
func TestATeamsMeetingIsAddedToAnInvitationLater(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{strict: true, bodyHTML: "<p>" + portfolio + "</p>" + signedOff})
	c.outlook(func(f *outlookFixture) { f.trialJoinURL = trialJoin })
	require.Empty(t, orEmpty(c.invitation().JoinUrl))
	c.change(map[string]any{"location": "Microsoft Teams Meeting", "invitation": map[string]any{"teams": true}})
	state := c.invitation()
	assert.True(t, state.Teams)
	assert.Equal(t, trialJoin, orEmpty(state.JoinUrl))
	_, _, body := c.there()
	assert.Contains(t, body, trialJoin)
	assert.Contains(t, body, portfolio)

	other := startOutlookInvitation(t, outlookInvite{})
	res := other.a.request(http.MethodPatch, other.path, other.user, map[string]any{"version": other.interview().Version, "mode": "phone", "invitation": map[string]any{"teams": true}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "a call is no Teams meeting")
	assert.Contains(t, string(res.Body), "invitation.teams")
}
