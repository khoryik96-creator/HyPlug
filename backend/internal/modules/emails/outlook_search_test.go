package emails

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// A search's next page is asked for as Microsoft writes it (the chosen folder
// by its name or its id, the mailbox /me or by its id), and only of Microsoft.
func TestOutlookSearchFollowsMicrosoftsNextPage(t *testing.T) {
	everywhere := "https://graph.microsoft.com/v1.0/me/messages"
	assert.True(t, outlookContinuation(everywhere, everywhere+"?$search=%22a%22&$skiptoken=1"))
	assert.True(t, outlookContinuation(everywhere, "https://graph.microsoft.com/v1.0/users('0f1e2d3c-aaaa')/messages?$skiptoken=1"))
	assert.False(t, outlookContinuation(everywhere, "https://example.test/v1.0/me/messages?$skiptoken=1"))
	inbox := "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages"
	assert.True(t, outlookContinuation(inbox, "https://graph.microsoft.com/v1.0/users/x/mailfolders('Ab%2FC')/messages?$skiptoken=1"))
}
