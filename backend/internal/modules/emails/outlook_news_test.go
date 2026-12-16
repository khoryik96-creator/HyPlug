package emails

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
)

// A run checks the Inbox first, then the folders with new mail, then the
// others whose turn it is, each once, and no more folders than fit in the
// run's time: a first connection can find new mail in many folders at once.
func TestARunChecksTheFoldersWithNewMailAfterTheInboxAndKeepsToItsTime(t *testing.T) {
	folder := func(id, kind string) store.EmailOutlookFolder { return store.EmailOutlookFolder{ID: id, Kind: kind} }
	ids := func(list []store.EmailOutlookFolder) []string {
		out := make([]string, 0, len(list))
		for _, f := range list {
			out = append(out, f.ID)
		}
		return out
	}
	inbox, drafts, sent := folder("inbox", "inbox"), folder("drafts", "drafts"), folder("sent", "sentitems")
	jobstreet := folder("jobstreet", "")

	assert.Equal(t, []string{"inbox", "jobstreet", "drafts", "sent"}, ids(withNews([]store.EmailOutlookFolder{inbox, drafts, sent}, []store.EmailOutlookFolder{jobstreet})))
	assert.Equal(t, []string{"inbox", "drafts"}, ids(withNews([]store.EmailOutlookFolder{drafts}, []store.EmailOutlookFolder{inbox, drafts})), "each once; the Inbox first even when only its new mail brings it")

	var news []store.EmailOutlookFolder
	for _, id := range []string{"a", "b", "c", "d", "e", "f", "g", "h"} {
		news = append(news, folder(id, ""))
	}
	got := withNews([]store.EmailOutlookFolder{inbox, drafts, sent, folder("archive", "archive")}, news)
	assert.Len(t, got, outlookFoldersPerRun, "no more folders than a run has time for")
	assert.Equal(t, "inbox", got[0].ID)
	assert.Equal(t, []string{"inbox", "a", "b", "c", "d", "e"}, ids(got), "the rest wait for the next run, 20 seconds on")

	// Refresh clicked with Junk Email on screen: it comes right after the
	// Inbox, ahead of every folder with new mail.
	now := time.Now()
	junk := folder("junk", "junkemail")
	junk.AskedAt = &now
	got = withNews([]store.EmailOutlookFolder{inbox, junk, drafts, sent}, news)
	assert.Equal(t, []string{"inbox", "junk", "a", "b", "c", "d"}, ids(got), "the folder on screen right after the Inbox")
}
