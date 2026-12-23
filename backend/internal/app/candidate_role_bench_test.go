package app_test

// How well a search for a role ranks (1.254.4), on a made-up company of 200
// candidates (testdata/role_search_bench.json): many functions and levels,
// heads and chief executives whose CVs mention the lower title, business
// analysts of long ago who are directors now, Malay titles, a title left
// empty, bank grades, assistants to a CEO; and 30 searches as recruiters ask
// Bola. No meaning model: the order by title, level and job function, which
// is shown while the model reads the role or when there is none.

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

type benchPerson struct {
	Name, Title, Company, Place, CV string
	Years                           float64 // since their profile changed
	Functions                       []string
	Level                           int // level.go's
	Work                            []struct{ Title, Company, From, To string }
}

type benchSearch struct {
	Asked, Boolean, Role, Place string
	Functions                   []string // the job functions that are right, and the levels
	From, To                    int
	Level                       *int // the role's own level; none for a role at any level
}

func (s benchSearch) right(p benchPerson) bool {
	return s.sameFunction(p) && p.Level >= s.From && p.Level <= s.To
}

func (s benchSearch) sameFunction(p benchPerson) bool {
	return slices.ContainsFunc(p.Functions, func(f string) bool { return slices.Contains(s.Functions, f) })
}

func (s benchSearch) farLevel(p benchPerson) bool {
	return s.Level != nil && (p.Level-*s.Level >= 3 || *s.Level-p.Level >= 3)
}

// addBench puts the bench's people in a company, and returns them by id.
func addBench(t *testing.T, tenantID, userID string, people []benchPerson) map[string]benchPerson {
	t.Helper()
	ctx := context.Background()
	who := map[string]benchPerson{}
	require.NoError(t, pgx.BeginFunc(ctx, testutil.Current.Admin, func(tx pgx.Tx) error {
		for i, p := range people {
			var id string
			if err := tx.QueryRow(ctx, `INSERT INTO candidate (tenant_id, first_name, current_title, current_company, location, created_by, updated_at)
				VALUES ($1, $2, nullif($3, ''), nullif($4, ''), $5, $6, now() - make_interval(days => $7)) RETURNING id`,
				tenantID, p.Name, p.Title, p.Company, p.Place, userID, int(p.Years*365)).Scan(&id); err != nil {
				return err
			}
			who[id] = p
			cv := p.Title + "\n" + p.CV
			for n, w := range p.Work {
				if _, err := tx.Exec(ctx, `INSERT INTO candidate_work (tenant_id, candidate_id, position, title, company, start_date, end_date, is_current)
					VALUES ($1, $2, $3, $4, $5, $6, nullif($7, ''), $7 = '')`, tenantID, id, n, w.Title, w.Company, w.From, w.To); err != nil {
					return err
				}
				cv += "\n" + w.Title + ", " + w.Company
			}
			if _, err := tx.Exec(ctx, `INSERT INTO document (tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key, status, extracted_text, created_by)
				VALUES ($1, $2, 'original', 'cv.pdf', 'application/pdf', 1, $3, $4, 'extracted', $5, $6)`,
				tenantID, id, fmt.Sprintf("%064x", i), tenantID+"/"+id, cv, userID); err != nil {
				return err
			}
		}
		return nil
	}))
	return who
}

func TestSearchesForARoleListTheRightPeopleOnTop(t *testing.T) {
	t.Parallel()
	raw, err := os.ReadFile("testdata/role_search_bench.json")
	require.NoError(t, err)
	var bench struct {
		People   []benchPerson
		Searches []benchSearch
	}
	require.NoError(t, json.Unmarshal(raw, &bench))
	require.GreaterOrEqual(t, len(bench.People), 150)
	require.GreaterOrEqual(t, len(bench.Searches), 25)
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	user := tenant.Users[api.RoleRecruiter]
	who := addBench(t, tenant.ID, user.ID, bench.People)

	for _, given := range []bool{true, false} { // the role Bola wrote, and the one read from the boolean
		var top, right, possible int
		for _, s := range bench.Searches {
			body := map[string]any{"boolean": s.Boolean, "limit": 51}
			if s.Place != "" {
				body["location"] = s.Place
			}
			if given && s.Role != "" {
				body["role"] = s.Role
			} else {
				body["findRole"] = true
			}
			page := a.roleSearch(user.Token, body)
			shown, fits, found := 0, 0, 0
			for _, h := range page.Items {
				p := who[h.Candidate.Id]
				if s.right(p) {
					found++
				}
				fit, _ := h.Fit.Get()
				if fit.Apart || shown == 10 {
					continue
				}
				shown++
				if s.right(p) {
					fits++
				}
				assert.False(t, s.farLevel(p), "%s: %s is far from its level, among the top 10", s.Asked, p.Title)
			}
			top, right, possible = top+shown, right+fits, possible+min(10, found)
			assert.GreaterOrEqual(t, fits, min(10, found)-1, "%s: right ones found but left out of the top 10", s.Asked)
		}
		t.Logf("role given %v: %d of the top %d right, of %d there could be", given, right, top, possible)
		assert.GreaterOrEqual(t, float64(right), 0.97*float64(possible))
	}
}
