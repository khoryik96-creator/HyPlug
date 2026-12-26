package app_test

import (
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// A CV names what a job asks for in any form of its words, however either of
// them writes it, and never by a word that only looks like one of them.
func TestACVNamesWhatAJobAsksForHoweverEitherWritesIt(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	for name, one := range map[string]struct {
		cv                 string
		named, partly, not []string
	}{
		"account manager": {
			cv: "Account management for retail clients. Excellent English, and I'm an internationally minded person. Audited stock. " +
				"Received cash. Kept a busy shop. Made it grow.",
			named:  []string{"account manager", "stock audits"},
			partly: []string{"management accounting", "IT audit", "internal audit", "accounts receivable", "IT management"},
			not:    []string{"Excel", "M&A", "accountant", "receivables", "business", "IT"},
		},
		"accountant": {
			cv: "Accountant, certified ACCA. Reconciled the accounts of Payable/Receivable at each month-end; MFRS/IFRS reports. " +
				"Trained two juniors. Excel. Mergers: worked with M&A lawyers. Human Resources budgets. Event organiser.",
			named: []string{"accounting", "ACCA certification", "receivables", "accounts payable", "month end reporting", "IFRS", "reconciliations",
				"trainer", "Excel", "M & A", "HR budget", "organizer"},
			partly: []string{"receiving accounts", "Microsoft Excel"},
			not:    []string{"excellent", "manager"},
		},
		"developer": {
			cv: "Developer: C#, ASP.NET Core, .NET Framework 4.8, HTML/CSS, UI/UX, T-SQL, CI/CD, Node.js. Information Technology R&D for S/4HANA.",
			named: []string{"C#", ".NET", ".NET Core", "dotnet", "HTML", "CSS", "UX", "T-SQL", "CI/CD", "NodeJS developer", "IT", "R&D",
				"S/4 HANA"},
			partly: []string{"CI/CD pipelines", "SAP S/4HANA"},
			not:    []string{"C", "C++", "R", "SQL", "Java", "D", "HANA"},
		},
		"salesperson": {
			cv:     "Net profit up. Vitamin C. Plain SQL and invoicing. Block C, Jalan Contoh. contoh@contoh.net.my, https://contoh.net/c++",
			named:  []string{"C", "SQL", "invoices"},
			partly: []string{"C# or plain C"},
			not:    []string{".NET", "C#", "C++", "T-SQL", "e-invoicing", "R"},
		},
	} {
		id := s.people(1, "Example")[0]
		withCV(t, s.a, s.aiConn, s.rec, id, one.cv)
		says := func(asked string) (anywhere, together float64) {
			t.Helper()
			require.NoError(t, database.InTx(t.Context(), s.a.deps.Pool, authz.System(s.tenant.ID), func(tx pgx.Tx) error {
				share, err := s.a.modules.Documents.LineShares(t.Context(), tx, []string{asked}, []string{id})
				require.NoError(t, err)
				each, err := s.a.modules.Documents.LinesSaid(t.Context(), tx, []string{asked}, []string{id})
				require.NoError(t, err)
				assert.InDelta(t, share[id], each[id][0].Anywhere, 1e-5, "%s, %q: the number and the reason say the same", name, asked)
				anywhere, together = each[id][0].Anywhere, each[id][0].Together
				return nil
			}))
			return anywhere, together
		}
		for _, asked := range one.named {
			_, together := says(asked)
			assert.InDelta(t, 1, together, 1e-9, "%s: names %q", name, asked)
		}
		for _, asked := range one.partly {
			anywhere, _ := says(asked)
			assert.Greater(t, anywhere, 0.0, "%s: has a word of %q", name, asked)
			assert.Less(t, anywhere, 1.0, "%s: does not name %q", name, asked)
		}
		for _, asked := range one.not {
			anywhere, _ := says(asked)
			assert.Zero(t, anywhere, "%s: says nothing of %q", name, asked)
		}
	}
}
