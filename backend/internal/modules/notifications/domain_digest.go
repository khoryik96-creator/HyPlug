package notifications

import (
	"fmt"
	"strings"
	"time"
)

// The morning email: what it lists and its words.
// DigestFor picks what the morning email lists: everything, except
// applicants, clients' answers, AI limit notices, notes that mention you,
// replies and security notices from before since (the last email's morning:
// that email had them).
func DigestFor(items []Item, since time.Time) []Item {
	var out []Item
	for _, it := range items {
		if it.Kind == KindCVFormatted || it.Kind == KindProfileCreated || it.Kind == KindJobCreated || it.Kind == KindCompanyCreated || it.Kind == KindBlindAd || it.Kind == KindAdPublished || it.Kind == KindJobadderBrought || it.Kind == KindLinkedInFix { // for the moment it happens, in the bell
			continue
		}
		if it.Kind == KindStaleRecords { // its own monthly line (stale.go), never an item
			continue
		}
		if (it.Kind == KindApplicant || it.Kind == KindClientAnswer || it.Kind == KindAILimit || it.Kind == KindMention || it.Kind == KindNoteReply || it.Kind == KindSecurity) && it.At.Before(since) {
			continue
		}
		if it.Kind == KindMention || it.Kind == KindNoteReply { // the words stay in HyPlug
			it.Detail = MentionEmailDetail
		}
		if it.EmailTitle != "" {
			it.Title = it.EmailTitle
		}
		out = append(out, it)
	}
	return out
}

// DigestSince is when the applicants in a morning email start: the morning
// of the last email (emailedOn, a day; zero when there was none), or a day
// before now for the first.
func DigestSince(emailedOn time.Time, now time.Time, loc *time.Location) time.Time {
	if emailedOn.IsZero() {
		return now.Add(-24 * time.Hour)
	}
	y, m, d := emailedOn.Date()
	return time.Date(y, m, d, MorningHour, 0, 0, 0, loc)
}

// NextDayMorning is MorningHour o'clock on the agency's day after now's: a
// morning's job queues the next from its own day, so a worker whose clock
// is a little behind the database's never queues the same morning again.
func NextDayMorning(now time.Time, loc *time.Location) time.Time {
	y, m, d := now.In(loc).Date()
	return time.Date(y, m, d+1, MorningHour, 0, 0, 0, loc)
}

var digestSections = []struct{ kind, heading string }{
	{KindInterview, "Interviews today and tomorrow"},
	{KindTask, "Tasks due"},
	{KindOfferApproval, "Offers waiting for your approval"},
	{KindApplicant, "New applicants on your jobs"},
	{KindClientAnswer, "Clients' answers on your shortlist links"},
	{KindMention, "Notes and meetings that tag you"},
	{KindNoteReply, "Replies to your notes, and to notes you replied to or are tagged in"},
	{KindAILimit, "The company's AI use this month"},
	{KindSecurity, "Security"},
}

// DigestText writes the morning email; false when there is nothing to say.
func DigestText(items []Item, publicURL string) (subject, body string, ok bool) {
	if len(items) == 0 {
		return "", "", false
	}
	count := map[string]int{}
	for _, it := range items {
		count[it.Kind]++
	}
	var parts []string
	var b strings.Builder
	b.WriteString("Good morning. Here is what needs you today.\n")
	for _, sec := range digestSections {
		n := count[sec.kind]
		if n == 0 {
			continue
		}
		parts = append(parts, countText(sec.kind, n))
		b.WriteString("\n" + sec.heading + "\n")
		for _, it := range items {
			if it.Kind == sec.kind {
				fmt.Fprintf(&b, "- %s (%s)\n  %s/%s\n", it.Title, it.Detail, strings.TrimRight(publicURL, "/"), it.Href)
			}
		}
	}
	b.WriteString("\nTo choose what you get, or stop these emails: Settings > Your account > Notifications.\n\nHyPlug")
	return "Today: " + strings.Join(parts, ", "), b.String(), true
}

func countText(kind string, n int) string {
	unit := map[string][2]string{
		KindInterview:     {"interview", "interviews"},
		KindTask:          {"task due", "tasks due"},
		KindOfferApproval: {"offer to approve", "offers to approve"},
		KindApplicant:     {"new applicant", "new applicants"},
		KindClientAnswer:  {"client answer", "client answers"},
		KindMention:       {"mention", "mentions"},
		KindNoteReply:     {"note with replies", "notes with replies"},
		KindAILimit:       {"AI limit notice", "AI limit notices"},
		KindSecurity:      {"security notice", "security notices"},
	}[kind]
	if n == 1 {
		return "1 " + unit[0]
	}
	return fmt.Sprintf("%d %s", n, unit[1])
}
