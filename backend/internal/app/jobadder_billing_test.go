package app_test

// What JobAdder's placements change in HyPlug once imported (1.196.0):
// nothing fires for them, a dry run gives the totals per year to set beside
// JobAdder's reports and writes nothing, and the reports and a client's
// all-time billing count them.

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestJobAdderImportFiresNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	res := a.request(http.MethodPost, "/v1/webhooks", owner, map[string]any{"url": "https://hooks.example.test/hyplug",
		"events": []string{"placement.recorded", "placement.updated", "job.created", "job.updated", "company.created", "contact.created"}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	list := a.automations(owner)
	a.switchOn(owner, preset(t, list, "guarantee_ending"), api.AutomationSendModeSend)
	ctx := context.Background()
	var since time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT now()`).Scan(&since))
	count := func(query string) int {
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, query, tenant.ID).Scan(&n))
		return n
	}
	jobsBefore := count(`SELECT count(*) FROM job WHERE tenant_id = $1`)

	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)

	// No webhook, automation, email, invoice or job of any kind.
	assert.Equal(t, jobsBefore, count(`SELECT count(*) FROM job WHERE tenant_id = $1`), "nothing queued")
	for _, query := range []string{
		`SELECT count(*) FROM webhook_delivery WHERE tenant_id = $1`,
		`SELECT count(*) FROM automation_run WHERE tenant_id = $1`,
		`SELECT count(*) FROM email WHERE tenant_id = $1`,
		`SELECT count(*) FROM placement_invoice WHERE tenant_id = $1`,
	} {
		assert.Zero(t, count(query), query)
	}
	var actions []string
	rows, err := testutil.Current.Admin.Query(ctx, `SELECT DISTINCT action FROM audit_log WHERE tenant_id = $1 AND created_at >= $2 ORDER BY 1`, tenant.ID, since)
	require.NoError(t, err)
	for rows.Next() {
		var action string
		require.NoError(t, rows.Scan(&action))
		actions = append(actions, action)
	}
	require.NoError(t, rows.Err())
	assert.Equal(t, []string{"jobadder.companies_imported", "jobadder.company_detailed", "jobadder.contacts_imported", "jobadder.files_imported", "jobadder.import_finished",
		"jobadder.invoices_imported", "jobadder.jobs_imported", "jobadder.notes_imported", "jobadder.people_imported", "jobadder.placements_imported"},
		actions, "only the import's own actions, which nothing listens for")
	audit := adminText(t, `SELECT string_agg(changes::text, ' ') FROM audit_log WHERE tenant_id = $1 AND action LIKE 'jobadder.%'`, tenant.ID)
	assertNoAmount(t, audit, "18765", "ids and counts only: no fee")
	assertNoAmount(t, audit, "120000", "nor a salary")

	// An imported placement stays as it was there: no change, no invoice,
	// no follow-up here.
	recruiter := tenant.Users[api.RoleRecruiter].Token
	placed := a.placementsOf(recruiter)[recordTarget(t, tenant.ID, "placements", "801")]
	res = a.request(http.MethodPatch, "/v1/placements/"+placed.Id, recruiter, map[string]any{"version": placed.Version, "guaranteeDays": 30})
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Contains(t, res.Error().Error.Message, "JobAdder")
	res = a.request(http.MethodPut, "/v1/placements/"+placed.Id+"/invoicing", recruiter, map[string]any{"contactId": nil, "paymentTermsDays": 30,
		"dueOn": nil, "autoSend": true})
	assert.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.InvoiceStatus("invoiced"), placed.InvoiceStatus, "its invoice was JobAdder's: not one to chase here")
}

func TestJobAdderDryRunGivesTheTotalsPerYearAndWritesNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	a.clientsHere(tenant.Users[api.RoleRecruiter].Token)
	before := tables(t, tenant.ID)

	dry, err := a.importJobAdder(tenant.ID, jobAdderAccount(), true)
	require.NoError(t, err)
	assert.Equal(t, before, tables(t, tenant.ID), "nothing written")
	assert.Equal(t, map[int]string{
		0:    "jobs 0, placements 1, invoices 0, fees , invoiced ",
		2021: "jobs 1, placements 0, invoices 0, fees , invoiced ",
		2022: "jobs 1, placements 1, invoices 1, fees MYR 18765.43, invoiced MYR 18765.43",
		2023: "jobs 2, placements 3, invoices 2, fees MYR 5000.00, invoiced MYR 1934.50",
	}, years(dry), "a cancelled placement's fee is not counted")
	assert.Equal(t, 2, dry.Companies.Matched, "matched as the run would")
	assert.Equal(t, 3, dry.Placements.Added, "placements on the jobs the run would make")

	real, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	assert.Equal(t, years(real), years(dry))
	real.Years, dry.Years = nil, nil
	assert.Equal(t, real, dry, "a dry run counts what the run does")
}

func TestJobAdderPlacementsCountInReportsAndAClientsBilling(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	here := a.clientsHere(recruiter)
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)

	var billing api.CompanyBilling
	res := a.request(http.MethodGet, "/v1/companies/"+here.contoh+"/billing", recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&billing)
	require.Len(t, billing.AllTime, 1)
	inJobAdder := "18765.43"
	assert.Equal(t, api.FeeTotal{Currency: "MYR", Total: "18765.43", Invoiced: "0.00", NotInvoiced: "0.00", Paid: "0.00", InJobAdder: &inJobAdder}, billing.AllTime[0],
		"all time: the fee placed in JobAdder, invoiced there (neither owed nor paid here)")
	assert.Empty(t, billing.ThisYear, "it started in 2022")

	var list api.PlacementList
	res = a.request(http.MethodGet, "/v1/placements?invoiceStatus=invoiced", owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&list)
	require.Len(t, list.Items, 3, "they match the invoiced filter (the cancelled one too)")
	for _, p := range list.Items {
		if p.CandidateName == "Rizal Hamid" {
			assert.Equal(t, "Warehouse Supervisor", p.JobTitle, "JobAdder gave only the job's id: its title from the job")
			assert.Equal(t, "Tiga Bintang Trading", p.CompanyName, "and the company's name")
		}
	}
	require.NotNil(t, list.FeeTotals)
	both := "23765.43"
	assert.Equal(t, []api.FeeTotal{{Currency: "MYR", Total: "23765.43", Invoiced: "0.00", NotInvoiced: "0.00", Paid: "0.00", InJobAdder: &both}}, *list.FeeTotals,
		"the dashboard's fees: billed, but not owed (invoiced and chased in JobAdder)")

	r := a.report(owner, "?from=2022-01-01&to=2023-12-31")
	var nobody *api.RecruiterRow
	for i := range r.Recruiters {
		if r.Recruiters[i].RecruiterId.IsNull() {
			nobody = &r.Recruiters[i]
		}
	}
	require.NotNil(t, nobody, "imported placements, credited to no one here: %+v", r.Recruiters)
	assert.Equal(t, 2, nobody.Placements, "those that stand (the cancelled one not)")
	assert.Equal(t, []api.MoneyTotal{{Currency: "MYR", Amount: "23765.43"}}, nobody.Fees)
}
