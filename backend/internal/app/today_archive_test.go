package app_test

import (
	"context"
	"database/sql"
	"net/http"
	"net/url"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Kept for 30 days, by day; never shown older, and deleted then by the
// upkeep, in every company: only from the Archive.
func TestTodayArchiveKeepsThirtyDays(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	rec := s.rec.Token
	start := time.Now()
	at := func(d time.Duration) { a.modules.Today.UseClock(func() time.Time { return start.Add(d) }) }
	const day = 24 * time.Hour

	at(0)
	mention := todayItem(t, a.today(rec, ""), api.TodayKindMention)
	a.pressDone(rec, mention)
	at(2 * day)
	a.pressDone(rec, todayItem(t, a.today(rec, ""), api.TodayKindLeadFollowUp))
	archive := a.todayArchive(rec, "")
	require.Equal(t, 2, archive.Total)
	assert.Equal(t, 30, archive.KeptDays)
	require.Len(t, archive.Days, 2, "%v", archive.Days)
	assert.Equal(t, 1, archive.Days[0].Count)
	assert.Equal(t, 48*time.Hour, archive.Days[0].Day.Sub(archive.Days[1].Day.Time), "newest first")
	assert.Equal(t, archive.Today, archive.Days[0].Day)

	at(30*day - time.Minute)
	assert.Equal(t, 2, a.todayArchive(rec, "").Total)
	at(30*day + time.Minute)
	archive = a.todayArchive(rec, "")
	assert.Equal(t, 1, archive.Total, "older is not shown, whether or not the upkeep ran")
	assert.Equal(t, api.TodayKindLeadFollowUp, archive.Items[0].Kind)

	// The upkeep, for every company: what was done 30 days ago leaves the
	// Archive, and stays off the list; a task keeps its own record.
	at(0)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	todaySQL(t, `INSERT INTO today_done (tenant_id, user_id, item_key, fact_at, how, done_at) VALUES
		($1, $2, 'mention:note_old', now(), 'done', now() - interval '31 days'), ($1, $2, 'mention:note_new', now(), 'done', now() - interval '29 days')`,
		other.ID, other.Users[api.RoleRecruiter].ID)
	a.pressDone(rec, todayItem(t, a.today(rec, ""), api.TodayKindTask))
	todaySQL(t, `UPDATE today_done SET done_at = now() - interval '30 days 1 minute' WHERE tenant_id = $1 AND item_key IN ($2, $3)`, s.tenant.ID, mention.Key, "task:"+s.taskID)
	todaySQL(t, `UPDATE today_mark SET marked_at = now() - interval '30 days 1 minute' WHERE tenant_id = $1`, s.tenant.ID)
	todaySQL(t, `UPDATE recruiter_task SET done_at = now() - interval '30 days 1 minute' WHERE id = $1`, s.taskID)
	n, err := a.modules.Today.ForgetOldDone(context.Background())
	require.NoError(t, err)
	assert.GreaterOrEqual(t, n, 3, "in every company (other tests' too)")
	assert.Zero(t, todayCount(t, `SELECT count(*) FROM today_done WHERE item_key IN ($1, $2, 'mention:note_old')`, mention.Key, "task:"+s.taskID))
	assert.Equal(t, 1, todayCount(t, `SELECT count(*) FROM today_done WHERE item_key = 'mention:note_new'`))
	kinds := todayKinds(a.today(rec, ""))
	assert.NotContains(t, kinds, api.TodayKindMention, "the note still tags them: the row does not come back")
	assert.NotContains(t, kinds, api.TodayKindTask)
	assert.Equal(t, 1, todayCount(t, `SELECT count(*) FROM recruiter_task WHERE id = $1 AND done_at IS NOT NULL`, s.taskID), "the task keeps its own record")
	assert.Equal(t, 1, a.todayArchive(rec, "").Total, "the lead's, 2 days from now")
}

func TestTodayPutBackReturnsTheRow(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	rec := s.rec.Token
	l := a.today(rec, "")
	mention, call, offer := todayItem(t, l, api.TodayKindMention), todayItem(t, l, api.TodayKindTask), todayItem(t, l, api.TodayKindOfferEnds)
	for _, it := range []api.TodayItem{mention, call, offer} {
		a.pressDone(rec, it)
	}
	for _, it := range a.todayArchive(rec, "").Items {
		assert.True(t, it.CanPutBack, it.Kind)
	}
	a.undoDone(rec, mention.Key)
	a.undoDone(rec, call.Key)
	kinds := todayKinds(a.today(rec, ""))
	assert.Contains(t, kinds, api.TodayKindMention)
	assert.Contains(t, kinds, api.TodayKindTask)
	assert.Equal(t, 0, todayCount(t, `SELECT count(*) FROM recruiter_task WHERE id = $1 AND done_at IS NOT NULL`, s.taskID), "open again")
	assert.Equal(t, 1, a.todayArchive(rec, "").Total)
	assert.Equal(t, 1, a.today(rec, "").DoneToday)
	assert.Len(t, a.auditLog(s.owner.Token, "?action=today.unmarked").Items, 2)

	// The offer was taken up meanwhile: its row is no more, so there is nothing to put back.
	todaySQL(t, `UPDATE offer SET status = 'accepted', answered_at = now() WHERE id = $1`, *offer.Refs.OfferId)
	done := a.todayArchive(rec, "").Items
	assert.Equal(t, []string{"offer_ends | Offer ends | Nurul Huda's offer for Finance Manager · Maju Foods Bhd | done"}, doneRows(done))
	assert.False(t, done[0].CanPutBack)

	// A task ticked off on its own page is a done task too, once, and can be opened again from here.
	a.tickTask(rec, s.taskID, true)
	today := a.today(rec, "")
	assert.Equal(t, 2, today.DoneToday)
	task := finishedItem(t, today.Done, api.TodayKindTask)
	assert.Equal(t, "Call back", task.Label)
	assert.True(t, task.CanPutBack)
	a.undoDone(rec, call.Key)
	assert.Contains(t, todayKinds(a.today(rec, "")), api.TodayKindTask)
	a.pressDone(rec, call)
	assert.Equal(t, 2, a.today(rec, "").DoneToday, "listed once, though the list and the task both say so")
	a.tickTask(rec, s.taskID, false)
	assert.Equal(t, 1, a.today(rec, "").DoneToday, "opened again on its page: not done")

	// Done, back for something new, done again: putting the second back leaves the first done.
	quiet := todayItem(t, a.today(rec, ""), api.TodayKindNoFeedback)
	a.pressDone(rec, quiet)
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '7 days 1 minute' WHERE id = $1`, s.app("Mira"))
	a.pressDone(rec, todayItem(t, a.today(rec, ""), api.TodayKindNoFeedback))
	a.undoDone(rec, quiet.Key)
	assert.Contains(t, todayKinds(a.today(rec, "")), api.TodayKindNoFeedback)
	first := finishedItem(t, a.todayArchive(rec, "").Items, api.TodayKindNoFeedback)
	assert.False(t, first.CanPutBack, "its row is on the list")
	todaySQL(t, `UPDATE application SET stage_changed_at = now() WHERE id = $1`, s.app("Mira"))
	assert.NotContains(t, todayKinds(a.today(rec, "")), api.TodayKindNoFeedback, "only what was done the first time is left")
}

// Only your own, whatever your role; its words are the records' as they are now.
func TestTodayArchiveIsYourOwnAndNamesWhatYouMaySee(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	rec := s.rec.Token
	l := a.today(rec, "")
	for _, kind := range []api.TodayKind{api.TodayKindOfferEnds, api.TodayKindNewApplicant, api.TodayKindMention, api.TodayKindNoFeedback, api.TodayKindTask} {
		a.pressDone(rec, todayItem(t, l, kind))
	}
	for _, u := range []testutil.User{s.owner, s.mgr} {
		assert.Zero(t, a.todayArchive(u.Token, "").Total, u.Role)
		assert.Empty(t, a.today(u.Token, "").Done, u.Role)
	}
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/today/archive", "", nil).Status)

	// Renamed since: its name now. Merged: the one kept. Deleted: a plain line.
	title := "Finance Lead"
	todaySQL(t, `UPDATE job_order SET title = $2 WHERE id = $1`, s.job.Id, title)
	kept := a.createCandidate(rec, map[string]any{"firstName": "Aisyah", "lastName": "Abdul Rahman"})
	require.Equal(t, http.StatusOK, a.mergeInto(s.owner.Token, kept, s.apps["Aisyah"].CandidateId).Status)
	todaySQL(t, `DELETE FROM note WHERE id = $1`, s.noteID)
	nurul := s.apps["Nurul"].CandidateId
	res := a.bin(s.owner.Token, map[string]any{"kind": "candidate", "id": nurul})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	items := a.todayArchive(rec, "").Items
	rows := map[api.TodayKind]string{}
	for i, r := range doneRows(items) {
		rows[items[i].Kind] = r
	}
	assert.Equal(t, map[api.TodayKind]string{
		api.TodayKindOfferEnds:    "offer_ends | Offer ends | A candidate no longer in HyPlug | done",
		api.TodayKindNewApplicant: "new_applicant | New applicant | Aisyah Abdul Rahman applied for Finance Lead · Maju Foods Bhd | done",
		api.TodayKindMention:      "mention | You were mentioned | A note no longer in HyPlug | done",
		api.TodayKindNoFeedback:   "no_feedback | No feedback | Daniel Ong at Submitted with no answer · Finance Lead · Maju Foods Bhd | done",
		api.TodayKindTask:         "task | Call back | A task about a record no longer in HyPlug | done",
	}, rows)
	assert.Equal(t, "#/candidates/"+kept.Id, *finishedItem(t, items, api.TodayKindNewApplicant).Href)
	gone := finishedItem(t, items, api.TodayKindOfferEnds)
	assert.True(t, gone.Gone)
	assert.Nil(t, gone.Href)
	assert.False(t, gone.CanPutBack)

	todaySQL(t, `DELETE FROM recruiter_task WHERE id = $1`, s.taskID)
	assert.Contains(t, doneRows(a.todayArchive(rec, "").Items), "task | Task | A task no longer in HyPlug | done")
}

// Thirty days of 60 a day: paged, each once, in one go.
func TestTodayArchivePagesALongMonth(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	todaySQL(t, `INSERT INTO today_done (tenant_id, user_id, item_key, fact_at, how, done_at, candidate_id, application_id, job_id)
		SELECT $1, $2, 'new_applicant:app_' || d || '_' || n, now(), 'done', now() - make_interval(days => d, mins => n), $3, $4, $5
		FROM generate_series(0, 28) d, generate_series(1, 60) n`, s.tenant.ID, s.rec.ID, s.apps["Siti"].CandidateId, s.app("Siti"), s.job.Id)
	seen := map[string]bool{}
	cursor, pages := "", 0
	for {
		page := a.todayArchive(s.rec.Token, "?limit=100"+cursor)
		require.Equal(t, 29*60, page.Total)
		sum := 0
		for _, d := range page.Days {
			sum += d.Count
		}
		require.Equal(t, page.Total, sum)
		for _, it := range page.Items {
			require.False(t, seen[it.Key], it.Key)
			seen[it.Key] = true
		}
		pages++
		if page.NextCursor.IsNull() {
			break
		}
		cursor = "&cursor=" + url.QueryEscape(page.NextCursor.MustGet())
	}
	assert.Len(t, seen, 29*60)
	assert.Equal(t, 18, pages)
	assert.Len(t, a.todayArchive(s.rec.Token, "").Items, 50)
	for _, bad := range []string{"?cursor=x", "?limit=0", "?limit=101"} {
		assert.Equal(t, http.StatusBadRequest, a.request(http.MethodGet, "/v1/today/archive"+bad, s.rec.Token, nil).Status, bad)
	}
}

// What was marked done in the 30 days before 1.259.0 is in the Archive, and
// stays off the list, an offer about to lapse too; an interview done then is
// back when it is moved.
func TestRowsMarkedDoneBeforeTheArchiveAreInIt(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_today"
	_, err := testutil.Current.Admin.Exec(ctx, "CREATE DATABASE "+name)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	u, err := url.Parse(testutil.Current.AdminURL)
	require.NoError(t, err)
	u.Path = "/" + name
	cfg, err := pgx.ParseConfig(u.String())
	require.NoError(t, err)
	sqlDB := stdlib.OpenDB(*cfg)
	defer func() { _ = sqlDB.Close() }()
	migrations, err := goose.NewProvider(goose.DialectPostgres, sqlDB, db.Migrations())
	require.NoError(t, err)
	version := migrationVersion(t, "today_archive")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)
	add := func(sql string, args ...any) (id string) {
		t.Helper()
		require.NoError(t, sqlDB.QueryRowContext(ctx, sql+` RETURNING id`, args...).Scan(&id))
		return id
	}
	tenant := add(`INSERT INTO tenant (name) VALUES ('Agency')`)
	user := add(`INSERT INTO app_user (tenant_id, email, name, role) VALUES ($1, 'farah@agency.example', 'Farah Aziz', 'recruiter')`, tenant)
	company := add(`INSERT INTO company (tenant_id, name, created_by) VALUES ($1, 'Northwind Trading', $2)`, tenant, user)
	job := add(`INSERT INTO job_order (tenant_id, company_id, title, created_by) VALUES ($1, $2, 'Accountant', $3)`, tenant, company, user)
	person := add(`INSERT INTO candidate (tenant_id, first_name, last_name, created_by) VALUES ($1, 'Dana', 'Lim', $2)`, tenant, user)
	application := add(`INSERT INTO application (tenant_id, job_order_id, candidate_id, stage, created_by) VALUES ($1, $2, $3, 'interview', $4)`, tenant, job, person, user)
	interview := add(`INSERT INTO interview (tenant_id, application_id, title, starts_at, ends_at, duration_minutes, mode, interviewer_ids, created_by)
		VALUES ($1, $2, '1st interview', '2026-12-01 02:00+00', '2026-12-01 03:00+00', 60, 'video', ARRAY[$3], $3)`, tenant, application, user)
	offer := add(`INSERT INTO offer (tenant_id, application_id, status, expires_on, decided_at, sent_at, created_by)
		VALUES ($1, $2, 'sent', '2036-12-25', now(), now(), $3)`, tenant, application, user)
	task := add(`INSERT INTO recruiter_task (tenant_id, user_id, title, due_on, application_id) VALUES ($1, $2, 'Call Dana', current_date, $3)`, tenant, user, application)
	marks := map[string]string{"offer_ends:" + offer: "1 hour", "task:" + task: "5 days", "interview:" + interview: "2 days", "possible_match:" + job + ":1765500000": "3 days", "mention:note_gone": "4 days",
		"waiting:" + job: "1 day", "client_answer:ans_gone:approved": "29 days", "offer_ends:off_old": "31 days"}
	for key, ago := range marks {
		_, err = sqlDB.ExecContext(ctx, `INSERT INTO today_mark (tenant_id, user_id, item_key, mark, marked_at) VALUES ($1, $2, $3, 'done', now() - $4::interval)`, tenant, user, key, ago)
		require.NoError(t, err)
	}
	_, err = sqlDB.ExecContext(ctx, `INSERT INTO today_mark (tenant_id, user_id, item_key, mark) VALUES ($1, $2, $3, 'stop')`, tenant, user, "no_feedback:"+job)
	require.NoError(t, err)

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	rows, err := sqlDB.QueryContext(ctx, `SELECT item_key, CASE WHEN fact_at = done_at THEN 0 ELSE extract(epoch FROM fact_at) END::bigint, coalesce(candidate_id, ''), coalesce(application_id, ''), coalesce(job_id, '')
		FROM today_done WHERE tenant_id = $1 AND user_id = $2 AND how = 'done' ORDER BY done_at DESC`, tenant, user)
	require.NoError(t, err)
	defer func() { _ = rows.Close() }()
	var got [][]string // with each one's fact; "0": when it was marked, as nothing else says what it was about
	for rows.Next() {
		var key, candidateID, applicationID, jobID string
		var fact int64
		require.NoError(t, rows.Scan(&key, &fact, &candidateID, &applicationID, &jobID))
		got = append(got, []string{key, strconv.FormatInt(fact, 10), candidateID, applicationID, jobID})
	}
	require.NoError(t, rows.Err())
	unix := func(y, m, d, h int) string {
		return strconv.FormatInt(time.Date(y, time.Month(m), d, h, 0, 0, 0, time.UTC).Unix(), 10)
	}
	starts, lapses := unix(2026, 12, 1, 2), unix(2036, 12, 25, 0)
	assert.Equal(t, [][]string{
		{"offer_ends:" + offer, lapses, person, application, job},
		{"interview:" + interview, starts, person, application, job},
		{"possible_match:" + job + ":1765500000", "1765500000", "", "", job},
		{"mention:note_gone", "0", "", "", ""},
		{"task:" + task, "0", person, application, job},
		{"client_answer:ans_gone:approved", "0", "", "", ""},
	}, got, "not the kind taken off the list, not older, not stopped")
	for key, want := range map[string]string{"interview:" + interview: starts, "offer_ends:" + offer: lapses} { // the same facts as the rows': not new
		var fact sql.NullTime
		require.NoError(t, sqlDB.QueryRowContext(ctx, `SELECT fact_at FROM today_mark WHERE item_key = $1`, key).Scan(&fact))
		assert.Equal(t, want, strconv.FormatInt(fact.Time.Unix(), 10), key)
	}
	_, err = migrations.DownTo(ctx, version-1)
	require.NoError(t, err)
}
