package app_test

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// change saves the interview with what was changed in it, and runs what follows.
func (c candidateFollowUp) change(fields map[string]any) {
	c.t.Helper()
	fields["version"] = c.interview().Version
	res := c.a.request(http.MethodPatch, c.path, c.user, fields)
	require.Equal(c.t, 200, res.Status, "%s", res.Body)
	runCoreJobsUntilIdle(c.t, c.a, c.tenant)
}

// unsent is what the organizer's Calendar page says is not in Outlook.
func (c candidateFollowUp) unsent() []api.CalendarEvent {
	c.t.Helper()
	res := c.a.request(http.MethodGet, calendarRange(time.Now().UTC()), c.user, nil)
	require.Equal(c.t, 200, res.Status, "%s", res.Body)
	var list api.CalendarEventList
	res.JSON(&list)
	return list.Unsent
}

func (c candidateFollowUp) outlook(change func(f *outlookFixture)) {
	c.f.mu.Lock()
	defer c.f.mu.Unlock()
	change(c.f)
}

// there is the invitation as Outlook has it.
func (c candidateFollowUp) there() (title, start, body string) {
	c.t.Helper()
	c.outlook(func(f *outlookFixture) {
		invitations := 0
		for _, e := range f.events {
			if people, _ := e["attendees"].([]any); len(people) == 0 {
				continue // the organizer's own entry
			}
			invitations++
			from, _ := e["start"].(map[string]any)
			title, start, body = fmt.Sprint(e["subject"]), fmt.Sprint(from["dateTime"]), bodyOf(e)
		}
		require.Equal(c.t, 1, invitations)
	})
	return
}

// An invitation whose update failed stayed as it was for good: the interview's
// next change left it out, and the candidate kept the old time.
func TestAnInterviewsNextChangeTakesItsFailedInvitationAlong(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{})
	assert.Empty(t, c.unsent())
	c.outlook(func(f *outlookFixture) { f.writeStatus = http.StatusBadRequest })
	later := c.iv.StartsAt.Add(2 * time.Hour)
	c.change(map[string]any{"startsAt": later})
	state := c.invitation()
	assert.EqualValues(t, "failed", state.Status)
	assert.True(t, state.CanSend)
	unsent := c.unsent()
	require.Len(t, unsent, 1, "named on the organizer's Calendar page")
	assert.EqualValues(t, "interview_invitation", unsent[0].Source)
	assert.Equal(t, c.iv.Id, orEmpty(unsent[0].SourceId))
	assert.EqualValues(t, "failed", unsent[0].SyncStatus)
	assert.NotEmpty(t, orEmpty(unsent[0].SyncError))

	c.outlook(func(f *outlookFixture) { f.writeStatus = 0 })
	c.change(map[string]any{"title": "Second interview"})
	assert.EqualValues(t, "sent", c.invitation().Status)
	title, start, _ := c.there()
	assert.Contains(t, title, "Second interview")
	assert.Equal(t, outlookPlain(later), start, "with the time that had not gone")
	assert.Empty(t, c.unsent())
}

// Sent from the Calendar page, as its button does.
func TestAFailedInvitationIsSentAgainFromTheCalendar(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{})
	c.editInOutlook(func(e map[string]any) { e["attendees"] = []any{} })
	unsent := c.unsent()
	require.Len(t, unsent, 1)
	assert.Contains(t, orEmpty(unsent[0].SyncError), "The candidate was taken off this invitation in Outlook.")

	in := map[string]any{"version": c.interview().Version, "teams": unsent[0].Teams, "reminderMinutes": 15}
	res := c.a.request(http.MethodPost, c.path+"/outlook-invitation", c.user, in)
	require.Equal(t, 202, res.Status, "%s", res.Body)
	runCoreJobsUntilIdle(t, c.a, c.tenant)
	state := c.invitation()
	assert.EqualValues(t, "sent", state.Status, "%v", state.Issue)
	assert.True(t, *state.CandidateReminder, "its reminder stays as it was chosen")
	c.outlook(func(f *outlookFixture) {
		for _, e := range f.events {
			assert.Len(t, e["attendees"], 1, "the candidate is invited")
		}
	})
	assert.Empty(t, c.unsent())
}

// A Teams interview moved after its candidate answered (which gives it a new
// version in Outlook): the new time reaches them, in the text too, and the
// join details stay.
func TestAMovedTeamsInterviewReachesTheCandidateWithItsJoinDetails(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{teams: true, strict: true,
		bodyHTML: `<p>Dear Nadia, we meet on <span data-field="interview.when">the day</span>.</p>`})
	_, _, before := c.there()
	require.Contains(t, before, trialJoin)
	c.reply("accepted")
	later := c.iv.StartsAt.Add(26 * time.Hour)
	c.change(map[string]any{"startsAt": later})
	state := c.invitation()
	assert.EqualValues(t, "sent", state.Status, "%v", state.Issue)
	assert.Equal(t, trialJoin, orEmpty(state.JoinUrl))
	_, start, body := c.there()
	assert.Equal(t, outlookPlain(later), start)
	assert.NotEqual(t, before, body, "the day in its text is the new one")
	assert.Contains(t, body, "Dear Nadia")
	assert.Contains(t, body, trialJoin)
	assert.Contains(t, body, "Microsoft Teams meeting")
}

// Another account connected: an own appointment with people waits for its
// person (Send all leaves it out), and one press sends it from there.
func TestAnInviteWaitsForItsPersonAfterAnotherAccountIsConnected(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"attendees": invitedAll("hr@maju.test")})
	s.outlook(func(f *outlookFixture) { f.account = "new-work-account" })
	connectOutlook(t, s.a, s.token)
	runCoreJobsUntilIdle(t, s.a, s.tenant)
	s.named("conflict", "You connected another Outlook account since.")
	creates, _ := s.writes()
	assert.Equal(t, 1, creates, "nobody is invited twice by itself")
	s.press("retry")
	s.sent()
	creates, _ = s.writes()
	assert.Equal(t, 2, creates)
}

// An interview's invitation belongs to the account it was sent from. Changed
// while another one is connected, it waits and says so; once the first account
// is back the change goes out, with nobody pressing anything.
func TestAnInvitationGoesOutOnceItsOwnAccountIsBack(t *testing.T) {
	t.Parallel()
	c := startOutlookInvitation(t, outlookInvite{})
	var first string
	c.outlook(func(f *outlookFixture) { first, f.account = f.account, "new-work-account" })
	connectOutlook(t, c.a, c.user)
	later := c.iv.StartsAt.Add(3 * time.Hour)
	c.change(map[string]any{"startsAt": later})
	unsent := c.unsent()
	require.Len(t, unsent, 1)
	assert.EqualValues(t, "failed", unsent[0].SyncStatus)
	assert.Contains(t, orEmpty(unsent[0].SyncError), "Reconnect the original Outlook calendar")
	_, start, _ := c.there()
	assert.NotEqual(t, outlookPlain(later), start, "nothing is sent from the other account")

	c.outlook(func(f *outlookFixture) { f.account = first })
	connectOutlook(t, c.a, c.user)
	runCoreJobsUntilIdle(t, c.a, c.tenant)
	assert.EqualValues(t, "sent", c.invitation().Status)
	_, start, _ = c.there()
	assert.Equal(t, outlookPlain(later), start)
	assert.Empty(t, c.unsent())
}
