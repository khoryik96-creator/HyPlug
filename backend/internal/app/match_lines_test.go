package app_test

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Every line a job's description lists counts, its last ones too: twenty
// people whose CVs say what the last of twenty lines asks for or do not.
// What the AI scored for other jobs teaches that this is what counts most
// (and that it likes one title better, which the fixed rules do not), and
// why names the line.
func TestEveryLineOfAJobsDescriptionCounts(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	asks := map[string]string{
		"kitchens": "Find chefs, bakers and waiters for hotel kitchens",
		"plants":   "Find technicians and welders for semiconductor plants",
	}
	kindOf, partner := map[string]string{}, map[string]bool{}
	var ids []string
	for i, id := range append(s.people(10, "Recruiter"), s.people(10, "Talent Partner")...) {
		partner[id] = i >= 10
		kind := []string{"kitchens", "plants"}[i%2]
		kindOf[id], ids = kind, append(ids, id)
		withCV(t, s.a, s.aiConn, s.rec, id, map[string]string{
			"kitchens": "Recruiter. Prepared weekly headcount sheets of every branch. Filled roles for chefs, bakers and waiters at hotel kitchens.",
			"plants":   "Recruiter. Prepared weekly headcount sheets of every branch. Filled roles for technicians and welders at semiconductor plants.",
		}[kind])
	}
	job := func(where, kind string) string {
		var lines []string
		for i := range 19 {
			lines = append(lines, fmt.Sprintf("- Prepare the weekly headcount sheet of branch %s%c", where, 'A'+i))
		}
		text := strings.Join(append(lines, "- "+asks[kind]), "\n")
		return s.a.createJob(s.rec, map[string]any{"companyId": s.company, "title": "Recruiter", "description": text}).Id
	}
	for i, where := range places {
		kind := []string{"kitchens", "plants"}[i%2]
		aiScored(t, s.tenant.ID, job(where, kind), ids, func(id string) (int, string) {
			fit := 20
			if kindOf[id] == kind {
				fit = 75
			}
			if partner[id] {
				fit += 15
			}
			return fit, ""
		})
	}
	s.learn()
	for kind, other := range map[string]string{"kitchens": "plants", "plants": "kitchens"} {
		got := s.list(job("Langkawi", kind))
		require.True(t, got.Learning.InUse)
		require.Len(t, got.Items, 20)
		for i, one := range got.Items {
			require.Equal(t, i < 10, kindOf[one.CandidateId] == kind, "%s, place %d of someone from %s", kind, i+1, other)
		}
		first, last := got.Items[0], got.Items[19]
		require.NotNil(t, first.ExpectedReasons)
		assert.Contains(t, *first.ExpectedReasons, "CV covers what the job asks for, such as “"+asks[kind]+"”")
		require.NotNil(t, last.ExpectedGaps)
		assert.Contains(t, *last.ExpectedGaps, "CV says little on “"+asks[kind]+"”")
	}
	var weight float64
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT (learned->'weight'->>15)::float FROM match_learning WHERE tenant_id = $1`,
		s.tenant.ID).Scan(&weight))
	assert.Greater(t, weight, 1.0, "what the lines say in their own words is learned from")

	// Learned before that number was: in use still.
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE match_learning SET learned = jsonb_set(jsonb_set(jsonb_set(learned,
		'{weight}', (learned->'weight') - 15), '{usual}', (learned->'usual') - 15), '{spread}', (learned->'spread') - 15) WHERE tenant_id = $1`, s.tenant.ID)
	require.NoError(t, err)
	assert.True(t, s.list(job("Kedah", "plants")).Learning.InUse)
	assert.False(t, s.list(job("Perlis", "plants")).Items[0].Expected.IsNull())
}

// Of each line, the share of its words a CV has, in any form of the word:
// anywhere in it, each line counting the same however long, and together.
func TestHowMuchOfAJobsLinesACVSays(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	ids := s.people(6, "Accountant")
	withCV(t, s.a, s.aiConn, s.rec, ids[0], "Audited group accounts. ACCA. Configured S/4HANA for the auditors.")
	withCV(t, s.a, s.aiConn, s.rec, ids[1], "Sells cars.")
	withCV(t, s.a, s.aiConn, s.rec, ids[2], "Group tax returns, statutory audits, ACCA, S/4HANA configuration.")
	withCV(t, s.a, s.aiConn, s.rec, ids[3], "S/4HANA. "+strings.Repeat("Kept the books of a shop. ", 10)+"Configured the tills.")
	withCV(t, s.a, s.aiConn, s.rec, ids[4], "Embedded C and Python developer. Block C, Jalan Contoh. Net sales up.")
	withCV(t, s.a, s.aiConn, s.rec, ids[5], "Built .NET and C++ services.")
	lines := []string{"statutory auditing group tax", "ACCA", "", "S/4HANA configuration"}
	as := authz.System(s.tenant.ID)
	require.NoError(t, database.InTx(t.Context(), s.a.deps.Pool, as, func(tx pgx.Tx) error {
		shares, err := s.a.modules.Documents.LineShares(t.Context(), tx, lines, ids)
		require.NoError(t, err)
		assert.Len(t, shares, 3, "none of the words, or no CV: left out")
		assert.InDelta(t, (0.5+1+1)/3, shares[ids[0]], 1e-4)
		assert.InDelta(t, 1, shares[ids[2]], 1e-4)
		each, err := s.a.modules.Documents.LinesSaid(t.Context(), tx, lines, ids)
		require.NoError(t, err)
		assert.Len(t, each, 3)
		assert.Len(t, each[ids[0]], 3)
		assert.Equal(t, documents.LineSaid{Anywhere: 0.5, Together: 0.5}, each[ids[0]][0])
		assert.Equal(t, documents.LineSaid{Anywhere: 1, Together: 1}, each[ids[0]][3])
		assert.Equal(t, documents.LineSaid{Anywhere: 1, Together: 0.5}, each[ids[3]][3], "one word at the start, the other far from it")
		signed, err := s.a.modules.Documents.LinesSaid(t.Context(), tx, []string{"C# developer", "Python", "C++", ".NET"}, ids[4:])
		require.NoError(t, err)
		all := documents.LineSaid{Anywhere: 1, Together: 1}
		assert.Equal(t, map[int]documents.LineSaid{0: {Anywhere: 0.5, Together: 0.5}, 1: all, 2: {}, 3: {}}, signed[ids[4]],
			"C is neither C# nor C++, and net sales are not .NET, though the text search reads them as one word")
		assert.Equal(t, map[int]documents.LineSaid{0: {}, 2: all, 3: all}, signed[ids[5]])
		none, err := s.a.modules.Documents.LineShares(t.Context(), tx, []string{"", ""}, ids)
		assert.Empty(t, none)
		return err
	}))
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	require.NoError(t, database.InTx(t.Context(), s.a.deps.Pool, authz.System(other.ID), func(tx pgx.Tx) error {
		shares, err := s.a.modules.Documents.LineShares(t.Context(), tx, lines, ids)
		assert.Empty(t, shares, "another company's CVs")
		return err
	}))
}
