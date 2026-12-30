package app_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// "What is Mei Tan's number?": the AI writes where it goes, and HyPlug puts
// it there whenever the answer is read. It is never stored in the answer, nor
// told to the AI, then or with the next question.
func TestBolaGivesAPhoneNumberTheAINeverSees(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	conn := aiConnFor(t)
	var sent []api.AssistantAskJob
	// asks has question answered by what say makes of the person's label, and
	// returns the label and the answer as the recruiter reads it.
	asks := func(question, name string, say func(label string) string) (label, read string) {
		t.Helper()
		a := d.ask(t, question)
		lookedUpFirst(t, d.a, a.Id)
		for _, p := range d.a.answers(d.token, "chat", "me")[0].People {
			if p.Name.GetOrEmpty() == name {
				label = p.Label
			}
		}
		require.NotEmpty(t, label, name)
		sent = append(sent, aiAnswers(t, d.a, conn, a.Id, done(say(label))))
		return label, d.a.answers(d.token, "chat", "me")[0].Answer.GetOrEmpty()
	}

	mei, read := asks("what is the phone number of Mei Tan at northwind?", "Mei Tan", func(is string) string {
		return is + " is on [phone of " + is + "], or write to [email of " + is + "]."
	})
	assert.Equal(t, mei+" is on +60 12-345 6789 (office), or write to mei.tan@northwind.test.", read)
	var stored string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT answer FROM assistant_answer WHERE answer IS NOT NULL AND user_id = $1`,
		d.tenant.Users[api.RoleRecruiter].ID).Scan(&stored))
	assert.Equal(t, mei+" is on [phone of "+mei+"], or write to [email of "+mei+"].", stored)

	_, read = asks("and Dana Lim's?", "Dana Lim", func(is string) string { return "[phone of " + is + "] and [email of " + is + "]" })
	assert.Equal(t, "+60132221111 and dana.lim@example.com", read)
	_, read = asks("thanks, and Siti Aisyah?", "Siti Aisyah", func(is string) string { return "[phone of " + is + "]" })
	assert.Equal(t, "(no phone number saved)", read)

	raw, err := json.Marshal(sent)
	require.NoError(t, err)
	for _, private := range []string{"3456789", "345 6789", "mei.tan@", "2221111", "222 1111", "dana.lim@"} {
		assert.NotContains(t, string(raw), private)
	}
}
