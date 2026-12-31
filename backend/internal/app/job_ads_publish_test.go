package app_test

import (
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Once the AI has written an ad's blind version, the ad goes on the careers
// page by itself (1.307.0), unless it was to stay a draft or something
// changed meanwhile.

type adDesk struct {
	*testApp
	conn         *pgx.Conn
	token, owner string // who writes the ads, and the job's owner
	job          api.JobOrder
	page         string
}

func newAdDesk(t *testing.T) adDesk {
	t.Helper()
	d := adDesk{testApp: newTestApp(t, matchingOn), conn: aiConnFor(t)}
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	d.token, d.owner = tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	company := d.createCompany(d.owner, map[string]any{"name": "Maju Logistik Sdn Bhd"})
	d.job = d.createJob(d.owner, map[string]any{"companyId": company.Id, "title": "Hub Manager"})
	var me api.Me
	d.request(http.MethodGet, "/v1/me", d.token, nil).JSON(&me)
	d.page = "/v1/public/careers/" + me.Tenant.CareersSlug
	return d
}

// write adds an ad of the job, long enough for the AI, with fields besides.
func (d adDesk) write(fields map[string]any) api.JobAd {
	d.t.Helper()
	body := map[string]any{"title": "Hub Manager", "description": longAd}
	for k, v := range fields {
		body[k] = v
	}
	return d.adRequest(http.MethodPost, "/v1/jobs/"+d.job.Id+"/ads", d.token, body, http.StatusCreated)
}

func (d adDesk) read(ad api.JobAd) api.JobAd {
	d.t.Helper()
	return d.adRequest(http.MethodGet, "/v1/job-ads/"+ad.Id, d.token, nil, http.StatusOK)
}

func (d adDesk) change(ad api.JobAd, fields map[string]any) api.JobAd {
	d.t.Helper()
	body := map[string]any{"version": d.read(ad).Version}
	for k, v := range fields {
		body[k] = v
	}
	return d.adRequest(http.MethodPatch, "/v1/job-ads/"+ad.Id, d.token, body, http.StatusOK)
}

// run is the ad's latest rewrite by the AI.
func (d adDesk) run(ad api.JobAd) api.BlindRewrite {
	d.t.Helper()
	var runs api.BlindRewriteList
	d.request(http.MethodGet, "/v1/job-ads/"+ad.Id+"/blind-rewrites", d.token, nil).JSON(&runs)
	require.NotEmpty(d.t, runs.Items)
	return runs.Items[0]
}

func (d adDesk) rewrite(ad api.JobAd, fields map[string]any) api.BlindRewrite {
	d.t.Helper()
	body := map[string]any{"tone": "professional", "strength": "medium"}
	for k, v := range fields {
		body[k] = v
	}
	res := d.request(http.MethodPost, "/v1/job-ads/"+ad.Id+"/blind-rewrites", d.token, body)
	require.Equal(d.t, http.StatusAccepted, res.Status, "%s", res.Body)
	return d.run(ad)
}

// theAIWrites answers the ad's latest rewrite: written, or why not.
func (d adDesk) theAIWrites(ad api.JobAd, about, why string) api.BlindRewrite {
	d.t.Helper()
	id := d.run(ad).Id
	jd := &api.BlindJd{JobTitle: "Hub Manager", AboutClient: about, AboutRole: "Lead a busy hub.", TechStack: []string{"SAP"},
		Responsibilities: []string{"Run the hub."}, Requirements: []string{"Lead a team."}, NiceToHave: []string{}, WhyJoin: []string{}, AltTitles: []string{}}
	if why != "" {
		jd = nil
	}
	answerAIJob(d.t, d.testApp, d.conn, claimAIJobWhere(d.t, d.conn, "rewriteId", id), api.JobKindJdBlinded, rewriteAnswer(id, jd, why))
	return d.run(ad)
}

// live is what the careers page shows, seen by anyone.
func (d adDesk) live() []api.PublicJobAd {
	d.t.Helper()
	res := d.request(http.MethodGet, d.page, "", nil)
	require.Equal(d.t, http.StatusOK, res.Status, "%s", res.Body)
	assert.NotContains(d.t, string(res.Body), "Maju", "the client is never named there")
	var page api.CareersPage
	res.JSON(&page)
	return page.Ads
}

const aRegionalGroup = "A regional logistics group."

func TestANewAdGoesOnTheCareersPageOnceItsBlindVersionIsWritten(t *testing.T) {
	t.Parallel()
	d := newAdDesk(t)
	ad := d.write(nil)
	assert.Equal(t, api.JobAdStatusDraft, ad.Status)
	assert.True(t, d.run(ad).Publish, "it goes up once written")
	assert.Empty(t, d.live(), "not before the AI has written it")

	run := d.theAIWrites(ad, aRegionalGroup, "")
	assert.Equal(t, api.BlindRewriteStatusDone, run.Status)
	assert.True(t, run.Publish, "it put the ad up")
	assert.True(t, run.PublishProblem.IsNull())
	up := d.read(ad)
	assert.Equal(t, api.JobAdStatusPublished, up.Status)
	assert.False(t, up.PublishedAt.IsNull())
	shown := d.live()
	require.Len(t, shown, 1)
	assert.Contains(t, shown[0].Description, aRegionalGroup, "the blind version the AI wrote")

	// Whoever wrote it is told once, that it is written and up; the job's owner that an ad is up.
	mine := d.bellOf(t, d.token, api.NotificationKindBlindAd)
	require.Len(t, mine, 1)
	assert.Equal(t, "Blind ad on your careers page: Hub Manager", mine[0].Title)
	assert.Empty(t, d.bellOf(t, d.token, api.NotificationKindAdPublished), "not a second time")
	theirs := d.bellOf(t, d.owner, api.NotificationKindAdPublished)
	require.Len(t, theirs, 1)
	assert.Equal(t, "Ad published: Hub Manager", theirs[0].Title)

	assert.Equal(t, []map[string]any{{"status": map[string]any{"from": "draft", "to": "published"}}}, auditChanges(t, ad.Id, "job_ad.updated"))

	// Set to show the ad as written: the blind one is not what is on the careers page.
	d.change(ad, map[string]any{"publishBlind": false})
	assert.Equal(t, "Blind ad ready: Hub Manager", d.bellOf(t, d.token, api.NotificationKindBlindAd)[0].Title)
	d.change(ad, map[string]any{"publishBlind": true})

	// Taken down, it is ready but not up; put up again by hand, that is told as any ad's.
	d.change(ad, map[string]any{"status": "draft"})
	assert.Equal(t, "Blind ad ready: Hub Manager", d.bellOf(t, d.token, api.NotificationKindBlindAd)[0].Title)
	assert.Empty(t, d.live())
	d.change(ad, map[string]any{"status": "published"})
	assert.Len(t, d.bellOf(t, d.token, api.NotificationKindAdPublished), 1)
}

func TestAnAdIsNotPutUpByItself(t *testing.T) {
	t.Parallel()
	d := newAdDesk(t)
	for name, c := range map[string]struct {
		fields    map[string]any
		meanwhile func(ad api.JobAd)
		about     string
		why       string
		status    api.JobAdStatus
		problem   string
	}{
		"kept a draft when it was written":     {fields: map[string]any{"publishWhenBlind": false}},
		"the careers page shows it as written": {fields: map[string]any{"publishBlind": false}},
		"the AI could not write it":            {why: "the AI's answer could not be read"},
		"the AI still names the client":        {about: "Maju Logistik is a regional logistics group."},
		"closed meanwhile": {status: api.JobAdStatusClosed, meanwhile: func(ad api.JobAd) {
			d.change(ad, map[string]any{"status": "closed", "description": longAd + "\n- Also run the Penang hub"}) // told nothing of the change either
		}},
		"set to show as written meanwhile": {meanwhile: func(ad api.JobAd) { d.change(ad, map[string]any{"publishBlind": false}) }},
		"put up and taken down meanwhile": {meanwhile: func(ad api.JobAd) {
			d.change(ad, map[string]any{"status": "published"})
			d.change(ad, map[string]any{"status": "draft"})
		}},
		"its text changed meanwhile": {
			meanwhile: func(ad api.JobAd) {
				d.change(ad, map[string]any{"description": longAd + "\n- Also run the Penang hub"})
			},
			problem: "The ad was changed while the AI was writing: read the blind ad, then publish it.",
		},
		"its closing date passed": {
			fields:  map[string]any{"closesOn": klDay(t, 1)},
			problem: "The closing date has passed; change it before publishing.",
		},
		"the AI took too long": {
			meanwhile: func(ad api.JobAd) {
				todaySQL(t, `UPDATE job_ad_blind_rewrite SET created_at = now() - interval '31 minutes' WHERE ad_id = $1`, ad.Id)
			},
			problem: "The AI took too long: read the blind ad, then publish it.",
		},
	} {
		t.Run(name, func(t *testing.T) {
			ad := d.write(c.fields)
			if c.meanwhile != nil {
				c.meanwhile(ad)
			}
			if c.about == "" {
				c.about = aRegionalGroup
			}
			if c.status == "" {
				c.status = api.JobAdStatusDraft
			}
			run := d.theAIWrites(ad, c.about, c.why)
			assert.False(t, run.Publish, "it did not put it up")
			assert.Equal(t, c.status, d.read(ad).Status)
			assert.Empty(t, d.live())
			told := d.bellOf(t, d.token, api.NotificationKindBlindAd)[0]
			assert.NotContains(t, told.Title, "careers page")
			if c.problem != "" {
				assert.Equal(t, c.problem, run.PublishProblem.MustGet(), "and whoever wrote it is told why")
				assert.Equal(t, "Not on your careers page yet. "+c.problem, told.Detail)
			} else {
				assert.True(t, run.PublishProblem.IsNull(), "nothing to say of what they chose themselves")
			}
		})
	}

	t.Run("its job is on hold", func(t *testing.T) {
		ad := d.write(nil)
		job := d.job
		d.request(http.MethodGet, "/v1/jobs/"+job.Id, d.owner, nil).JSON(&job)
		require.Equal(t, http.StatusOK, d.request(http.MethodPatch, "/v1/jobs/"+job.Id, d.owner, map[string]any{"version": job.Version, "status": "on_hold"}).Status)
		run := d.theAIWrites(ad, aRegionalGroup, "")
		assert.Equal(t, "Only open jobs can be advertised; this job is on hold.", run.PublishProblem.MustGet())
		assert.Equal(t, api.JobAdStatusDraft, d.read(ad).Status)

		// Said only while it holds: the job open again, neither the ad nor the bell speaks of it.
		require.Equal(t, http.StatusOK, d.request(http.MethodPatch, "/v1/jobs/"+job.Id, d.owner, map[string]any{"version": job.Version + 1, "status": "open"}).Status)
		assert.True(t, d.run(ad).PublishProblem.IsNull())
		assert.NotContains(t, d.bellOf(t, d.token, api.NotificationKindBlindAd)[0].Detail, "on hold")
	})
}

func TestAnAdWhoseClosingDateIsPutRightIsNoLongerToldOfIt(t *testing.T) {
	t.Parallel()
	d := newAdDesk(t)
	ad := d.write(map[string]any{"closesOn": klDay(t, 1)})
	past := "The closing date has passed; change it before publishing."
	assert.Equal(t, past, d.theAIWrites(ad, aRegionalGroup, "").PublishProblem.MustGet())
	assert.Contains(t, d.bellOf(t, d.token, api.NotificationKindBlindAd)[0].Detail, past)
	d.change(ad, map[string]any{"closesOn": klDay(t, -30)})
	assert.True(t, d.run(ad).PublishProblem.IsNull())
	assert.Equal(t, "Written by the AI without the client's name. Read it before sharing.", d.bellOf(t, d.token, api.NotificationKindBlindAd)[0].Detail)
}

func TestARewriteAskedForPutsADraftUp(t *testing.T) {
	t.Parallel()
	d := newAdDesk(t)
	ad := d.write(map[string]any{"publishWhenBlind": false})
	d.theAIWrites(ad, aRegionalGroup, "")
	assert.False(t, d.rewrite(ad, map[string]any{"publish": false}).Publish)
	d.theAIWrites(ad, "A logistics group.", "")
	assert.Equal(t, api.JobAdStatusDraft, d.read(ad).Status, "kept a draft, as chosen")

	assert.True(t, d.rewrite(ad, nil).Publish)
	d.theAIWrites(ad, "A large logistics group.", "")
	require.Len(t, d.live(), 1)
	assert.Contains(t, d.live()[0].Description, "A large logistics group.")

	// On the careers page already: it shows the new text at once, and is not published a second time.
	before := d.read(ad).PublishedAt.MustGet()
	assert.False(t, d.rewrite(ad, nil).Publish)
	assert.False(t, d.theAIWrites(ad, "A growing logistics group.", "").Publish)
	assert.Contains(t, d.live()[0].Description, "A growing logistics group.")
	assert.True(t, before.Equal(d.read(ad).PublishedAt.MustGet()))

	// Taken down before the rewrite is asked for: it goes up again, as asked.
	d.change(ad, map[string]any{"status": "draft"})
	d.rewrite(ad, nil)
	assert.True(t, d.theAIWrites(ad, aRegionalGroup, "").Publish)
	assert.Len(t, d.live(), 1)

	// Closed stays closed.
	d.change(ad, map[string]any{"status": "closed"})
	assert.False(t, d.rewrite(ad, map[string]any{"publish": true}).Publish)
	d.theAIWrites(ad, aRegionalGroup, "")
	assert.Equal(t, api.JobAdStatusClosed, d.read(ad).Status)
	assert.Empty(t, d.live())
}

func TestABlindVersionWrittenWhileItsClientIsInTheBin(t *testing.T) {
	t.Parallel()
	d := newAdDesk(t)
	ad := d.write(nil)
	id := d.run(ad).Id
	require.Equal(t, http.StatusCreated, d.bin(d.owner, map[string]any{"kind": "company", "id": d.job.CompanyId}).Status)
	jd := &api.BlindJd{JobTitle: "Hub Manager", AboutClient: aRegionalGroup, AboutRole: "Lead a busy hub."}
	answerAIJob(t, d.testApp, d.conn, claimAIJobWhere(t, d.conn, "rewriteId", id), api.JobKindJdBlinded, rewriteAnswer(id, jd, ""))
	assert.Empty(t, d.live())

	entry := d.binList(d.owner)[0]
	require.Equal(t, http.StatusNoContent, d.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", d.owner, nil).Status)
	run := d.run(ad)
	assert.Equal(t, api.BlindRewriteStatusFailed, run.Status, "not tried again and again while it is there")
	assert.Contains(t, run.Error.MustGet(), "in the Bin")
	assert.Equal(t, api.JobAdStatusDraft, d.read(ad).Status)
	assert.Empty(t, d.live(), "back from the Bin, it is not up by itself")
}

// A client in the Bin takes its ads off the careers page; the others stay on it.
func TestTheCareersPageLeavesOutTheAdsOfAClientInTheBin(t *testing.T) {
	t.Parallel()
	d := newAdDesk(t)
	gone := d.write(nil)
	d.change(gone, map[string]any{"status": "published"})
	other := d.createCompany(d.owner, map[string]any{"name": "Contoh Berhad"})
	job := d.createJob(d.owner, map[string]any{"companyId": other.Id, "title": "Accountant"})
	stays := d.adRequest(http.MethodPost, "/v1/jobs/"+job.Id+"/ads", d.owner, map[string]any{"title": "Accountant", "description": "Join us."}, http.StatusCreated)
	d.adRequest(http.MethodPatch, "/v1/job-ads/"+stays.Id, d.owner, map[string]any{"version": stays.Version, "status": "published"}, http.StatusOK)
	require.Len(t, d.live(), 2)

	require.Equal(t, http.StatusCreated, d.bin(d.owner, map[string]any{"kind": "company", "id": d.job.CompanyId}).Status)
	shown := d.live()
	require.Len(t, shown, 1)
	assert.Equal(t, "Accountant", shown[0].Title)
	assert.Equal(t, http.StatusNotFound, d.request(http.MethodGet, d.page+"/ads/"+gone.Id, "", nil).Status)
}
