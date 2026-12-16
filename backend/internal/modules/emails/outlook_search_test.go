package emails

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

// A search goes to Microsoft in double quotes: quotes inside are escaped, and
// nothing typed can close it early or make it longer than the list allows.
func TestOutlookSearchQueryStaysOneQuotedSearch(t *testing.T) {
	assert.Equal(t, `"onboarding checklist"`, outlookSearchQuery("  onboarding checklist "))
	assert.Equal(t, `"say \"hello\" to Siti"`, outlookSearchQuery(`say "hello" to Siti`))
	assert.Equal(t, `"Daniel  Tan"`, outlookSearchQuery("Daniel\\\nTan\\"), "a backslash would escape the closing quote")
	assert.Equal(t, `""`, outlookSearchQuery(" \t "))
	long := outlookSearchQuery(strings.Repeat("é", 400))
	assert.Equal(t, outlookSearchLength+2, len([]rune(long)))
}

// A search's next page stays on the same mail: the whole mailbox's, or the
// chosen folder's, whether Microsoft names the mailbox /me or by its id.
func TestOutlookSearchContinuationsStayOnTheSameMail(t *testing.T) {
	everywhere := "https://graph.microsoft.com/v1.0/me/messages"
	assert.True(t, outlookContinuation(everywhere, everywhere+"?$search=%22a%22&$skiptoken=1"))
	assert.True(t, outlookContinuation(everywhere, "https://graph.microsoft.com/v1.0/users/0f1e2d3c-aaaa/messages?$skiptoken=1"))
	assert.False(t, outlookContinuation(everywhere, "https://graph.microsoft.com/v1.0/me/mailFolders/Inbox/messages?$skiptoken=1"))
	assert.False(t, outlookContinuation(everywhere, "https://example.test/v1.0/me/messages?$skiptoken=1"))
	assert.False(t, outlookContinuation(everywhere, "https://graph.microsoft.com/v1.0/me/messages/delta"))
	folder := "https://graph.microsoft.com/v1.0/me/mailFolders/Ab%2FC/messages"
	assert.True(t, outlookContinuation(folder, "https://graph.microsoft.com/v1.0/users/x/mailfolders('Ab%2FC')/messages?$skiptoken=1"))
	assert.False(t, outlookContinuation(folder, "https://graph.microsoft.com/v1.0/me/messages?$skiptoken=1"))
}
