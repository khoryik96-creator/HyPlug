-- Queries owned by the placements module. Run inside a tenant-scoped transaction.

-- name: InsertPlacement :one
INSERT INTO placement (tenant_id, application_id, recruiter_id, start_date, guarantee_days, job_title, company_name, job_type, po_number, end_date, created_by)
VALUES (app_current_tenant(), @application_id::text, sqlc.narg(recruiter_id), @start_date, @guarantee_days,
  sqlc.narg(job_title), sqlc.narg(company_name), @job_type, sqlc.narg(po_number), sqlc.narg(end_date), app_current_user())
RETURNING *;

-- name: GetPlacement :one
SELECT * FROM placement WHERE id = @id;

-- name: PlacementExists :one
SELECT EXISTS (SELECT 1 FROM placement WHERE id = @id);

-- Which of these applications have a placement (merging candidates keeps them).
-- name: ApplicationsWithPlacements :many
SELECT application_id::text AS application_id FROM placement WHERE application_id = ANY(@ids::text[]);

-- An application's placement (there is at most one).
-- name: PlacementOfApplication :one
SELECT * FROM placement WHERE application_id = @application_id::text;

-- The candidate was moved out of placed: an active placement is backed out
-- (its sheet stays, its fee no longer counts). No row: none stood.
-- name: BackOutPlacement :one
UPDATE placement SET status = 'backed_out', version = version + 1, updated_at = now()
WHERE application_id = @application_id::text AND status = 'active'
RETURNING *;

-- name: ListPlacements :many
SELECT * FROM placement
WHERE (sqlc.narg(application_id)::text IS NULL OR application_id = sqlc.narg(application_id))
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status))
  AND (sqlc.narg(invoice_status)::text IS NULL OR (CASE WHEN imported_from IS NULL THEN invoice_status ELSE 'invoiced' END) = sqlc.narg(invoice_status))
  AND (sqlc.narg(start_from)::date IS NULL OR start_date >= sqlc.narg(start_from))
  AND (sqlc.narg(start_to)::date IS NULL OR start_date <= sqlc.narg(start_to))
ORDER BY start_date DESC, id DESC
LIMIT 500;

-- How many placements the list's filters match (the list stops at 500).
-- name: CountPlacements :one
SELECT count(*) FROM placement
WHERE (sqlc.narg(application_id)::text IS NULL OR application_id = sqlc.narg(application_id))
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status))
  AND (sqlc.narg(invoice_status)::text IS NULL OR (CASE WHEN imported_from IS NULL THEN invoice_status ELSE 'invoiced' END) = sqlc.narg(invoice_status))
  AND (sqlc.narg(start_from)::date IS NULL OR start_date >= sqlc.narg(start_from))
  AND (sqlc.narg(start_to)::date IS NULL OR start_date <= sqlc.narg(start_to));

-- The fees of every placement the list's filters match (not only the 500
-- listed) that stood, per currency and invoice status. Visible only with
-- placements.fees:read (row-level security on placement_money). One
-- imported from JobAdder matches the invoiced filter but is added up on its
-- own ('jobadder'): invoiced and chased there, neither owed nor paid here.
-- name: PlacementFeeTotals :many
SELECT m.fee_currency::text AS currency, (CASE WHEN p.imported_from IS NULL THEN p.invoice_status ELSE 'jobadder' END)::text AS invoice_status, sum(m.fee_amount)::text AS total
FROM placement p JOIN placement_money m ON m.tenant_id = p.tenant_id AND m.placement_id = p.id
WHERE p.status = 'active' AND m.fee_amount IS NOT NULL
  AND (sqlc.narg(application_id)::text IS NULL OR p.application_id = sqlc.narg(application_id))
  AND (sqlc.narg(invoice_status)::text IS NULL OR (CASE WHEN p.imported_from IS NULL THEN p.invoice_status ELSE 'invoiced' END) = sqlc.narg(invoice_status))
  AND (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status))
  AND (sqlc.narg(start_from)::date IS NULL OR p.start_date >= sqlc.narg(start_from))
  AND (sqlc.narg(start_to)::date IS NULL OR p.start_date <= sqlc.narg(start_to))
GROUP BY 1, 2;

-- A client's billing: the fees of the placements on some applications (its
-- jobs') that stood, per currency and invoice status, from a day on (or all).
-- name: ApplicationsFeeTotals :many
SELECT m.fee_currency::text AS currency, p.invoice_status, sum(m.fee_amount)::text AS total
FROM placement p JOIN placement_money m ON m.tenant_id = p.tenant_id AND m.placement_id = p.id
WHERE p.status = 'active' AND m.fee_amount IS NOT NULL
  AND p.application_id = ANY(@application_ids::text[])
  AND (sqlc.narg(start_from)::date IS NULL OR p.start_date >= sqlc.narg(start_from))
  AND (sqlc.narg(start_to)::date IS NULL OR p.start_date <= sqlc.narg(start_to))
GROUP BY m.fee_currency, p.invoice_status;

-- Optimistic concurrency: no row returned = stale version (or not found).
-- name: UpdatePlacement :one
UPDATE placement SET recruiter_id = sqlc.narg(recruiter_id), start_date = @start_date, guarantee_days = @guarantee_days,
  status = @status, left_on = sqlc.narg(left_on), status_note = sqlc.narg(status_note), replacement = @replacement,
  invoice_status = @invoice_status, invoice_number = sqlc.narg(invoice_number),
  invoiced_on = sqlc.narg(invoiced_on), paid_on = sqlc.narg(paid_on),
  job_title = sqlc.narg(job_title), company_name = sqlc.narg(company_name), job_type = @job_type,
  po_number = sqlc.narg(po_number), end_date = sqlc.narg(end_date),
  version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- Visible only with placements.fees:read (row-level security).
-- name: PlacementMoney :many
SELECT * FROM placement_money WHERE placement_id = ANY(@ids::text[]);

-- Writable only with placements.fees:update (row-level security).
-- name: PutPlacementMoney :exec
INSERT INTO placement_money (placement_id, tenant_id, salary_amount, salary_currency, salary_period,
                             fee_percent, fee_amount, fee_currency, updated_by)
VALUES (@placement_id, app_current_tenant(), sqlc.narg(salary_amount)::text::numeric, sqlc.narg(salary_currency), sqlc.narg(salary_period),
        sqlc.narg(fee_percent)::text::numeric, sqlc.narg(fee_amount)::text::numeric, sqlc.narg(fee_currency), app_current_user())
ON CONFLICT (placement_id) DO UPDATE SET
  salary_amount = EXCLUDED.salary_amount, salary_currency = EXCLUDED.salary_currency, salary_period = EXCLUDED.salary_period,
  fee_percent = EXCLUDED.fee_percent, fee_amount = EXCLUDED.fee_amount, fee_currency = EXCLUDED.fee_currency,
  -- When and by whom its values last changed: a placement saved with the same money keeps them (the forecast
  -- counts a fee set after a typed forecast instead of it).
  updated_by = CASE WHEN (placement_money.salary_amount, placement_money.salary_currency, placement_money.salary_period,
                          placement_money.fee_percent, placement_money.fee_amount, placement_money.fee_currency)
                         IS DISTINCT FROM (EXCLUDED.salary_amount, EXCLUDED.salary_currency, EXCLUDED.salary_period,
                          EXCLUDED.fee_percent, EXCLUDED.fee_amount, EXCLUDED.fee_currency)
                    THEN EXCLUDED.updated_by ELSE placement_money.updated_by END,
  updated_at = CASE WHEN (placement_money.salary_amount, placement_money.salary_currency, placement_money.salary_period,
                          placement_money.fee_percent, placement_money.fee_amount, placement_money.fee_currency)
                         IS DISTINCT FROM (EXCLUDED.salary_amount, EXCLUDED.salary_currency, EXCLUDED.salary_period,
                          EXCLUDED.fee_percent, EXCLUDED.fee_amount, EXCLUDED.fee_currency)
                    THEN now() ELSE placement_money.updated_at END;

-- name: DeletePlacementMoney :exec
DELETE FROM placement_money WHERE placement_id = @placement_id;

-- Placements starting in a period, with their fee when the user may see it
-- (row-level security leaves the money out otherwise) (reports).
-- name: PlacementFacts :many
-- Imported ones (1.196.0) count too; they have no application ('').
SELECT p.id, coalesce(p.application_id, '')::text AS application_id, p.recruiter_id, p.status, p.start_date, p.created_at, m.fee_amount, m.fee_currency
FROM placement p LEFT JOIN placement_money m ON m.tenant_id = p.tenant_id AND m.placement_id = p.id
WHERE p.start_date >= @from_day AND p.start_date <= @to_day
ORDER BY p.start_date, p.id
LIMIT 200000;

-- Invoicing: who receives the invoice, the terms and due date, and the
-- emailing on the start date.
-- name: ListPlacementInvoicing :many
SELECT * FROM placement_invoice WHERE placement_id = ANY (@placement_ids::text[]);

-- name: PutPlacementInvoicing :exec
INSERT INTO placement_invoice (tenant_id, placement_id, contact_id, payment_terms_days, due_on, auto_send, updated_by)
VALUES (app_current_tenant(), @placement_id, sqlc.narg(contact_id), @payment_terms_days, sqlc.narg(due_on), @auto_send, app_current_user())
ON CONFLICT (tenant_id, placement_id) DO UPDATE SET
  contact_id = EXCLUDED.contact_id, payment_terms_days = EXCLUDED.payment_terms_days, due_on = EXCLUDED.due_on,
  auto_send = EXCLUDED.auto_send, send_error = CASE WHEN placement_invoice.delivery_email IS NOT NULL THEN placement_invoice.send_error END, updated_by = EXCLUDED.updated_by, updated_at = now();

-- One sender at a time (the start-date job and "send now").
-- name: LockPlacementInvoicing :one
SELECT * FROM placement_invoice WHERE placement_id = @placement_id FOR UPDATE;

-- name: QueueInvoiceDelivery :exec
UPDATE placement_invoice SET delivery_email = @delivery_email, delivery_company = @delivery_company, delivery_to = @delivery_to, issued_number = @issued_number,
    sent_at = NULL, send_error = NULL, due_on = @due_on WHERE placement_id = @placement_id;

-- name: InvoiceForDelivery :one
SELECT * FROM placement_invoice WHERE delivery_email = @delivery_email FOR UPDATE;

-- name: FinishInvoiceDelivery :exec
UPDATE placement_invoice SET sent_at = CASE WHEN sqlc.narg(send_error)::text IS NULL THEN now() END,
  send_error = sqlc.narg(send_error) WHERE delivery_email = @delivery_email;

-- name: PutInvoiceCopy :exec
INSERT INTO placement_invoice_copy (tenant_id, placement_id, docx, pdf) VALUES (app_current_tenant(), @placement_id, @docx, @pdf)
ON CONFLICT (tenant_id, placement_id) DO UPDATE SET docx = EXCLUDED.docx, pdf = EXCLUDED.pdf;

-- name: InvoiceCopy :one
SELECT (CASE WHEN @format::text = 'docx' THEN docx ELSE pdf END)::bytea AS data FROM placement_invoice_copy WHERE placement_id = @placement_id;

-- name: SetInvoiceError :exec
UPDATE placement_invoice SET send_error = @send_error WHERE placement_id = @placement_id;

-- name: MarkPlacementInvoiced :exec
UPDATE placement SET invoice_status = 'invoiced', invoice_number = @invoice_number, invoiced_on = @invoiced_on,
  version = version + 1, updated_at = now()
WHERE id = @id;

-- The agency's invoice template (none: the defaults).
-- name: GetInvoiceSettings :one
SELECT tenant_id, issuer, bank_details, number_prefix, next_number, tax_label, tax_percent::text AS tax_percent, line_text, footer,
       email_subject, email_body, send_hour, version
FROM invoice_settings;

-- name: InsertInvoiceSettings :exec
INSERT INTO invoice_settings (tenant_id, issuer, bank_details, number_prefix, next_number, tax_label, tax_percent, line_text, footer,
                              email_subject, email_body, send_hour, updated_by)
VALUES (app_current_tenant(), @issuer, @bank_details, @number_prefix, @next_number, @tax_label, sqlc.arg(tax_percent)::text::numeric, @line_text,
        @footer, @email_subject, @email_body, @send_hour, app_current_user())
ON CONFLICT (tenant_id) DO NOTHING;

-- name: UpdateInvoiceSettings :execrows
UPDATE invoice_settings
SET issuer = @issuer, bank_details = @bank_details, number_prefix = @number_prefix, next_number = @next_number, tax_label = @tax_label,
    tax_percent = sqlc.arg(tax_percent)::text::numeric, line_text = @line_text, footer = @footer, email_subject = @email_subject,
    email_body = @email_body, send_hour = @send_hour, version = version + 1, updated_by = app_current_user(), updated_at = now()
WHERE version = @expected_version;

-- The next invoice number, taken (the row is locked until the transaction
-- ends). The version moves on too, so a template opened before cannot put
-- the number back.
-- name: TakeInvoiceNumber :one
UPDATE invoice_settings SET next_number = next_number + 1, version = version + 1
RETURNING next_number - 1 AS number, number_prefix;

-- name: InvoiceNumberUsed :one
SELECT EXISTS (SELECT 1 FROM placement WHERE invoice_number = @invoice_number);

-- Queue the invoice email for at, unless it already is (none: nothing to queue).
-- name: MarkInvoiceScheduled :execrows
UPDATE placement_invoice SET scheduled_for = @scheduled_for, send_error = NULL
WHERE placement_id = @placement_id AND scheduled_for IS DISTINCT FROM @scheduled_for;

-- Invoices still to be emailed on their start date.
-- name: ListAwaitingInvoices :many
SELECT p.id, p.start_date
FROM placement_invoice i JOIN placement p ON p.id = i.placement_id
WHERE i.auto_send AND i.sent_at IS NULL AND p.status = 'active' AND p.invoice_status = 'not_invoiced' AND p.imported_from IS NULL;

-- The job queued for the invoice email is running: nothing is queued now.
-- name: ClearInvoiceSchedule :exec
UPDATE placement_invoice SET scheduled_for = NULL WHERE placement_id = @placement_id;

-- Retainers (a retained search on a job): visible only with
-- placements.fees:read, writable only with placements.fees:update (row-level
-- security). Amounts are read as exact decimal text.
-- name: RetainersOfJobs :many
SELECT job_order_id, version, currency, signed_on FROM job_retainer WHERE job_order_id = ANY(@job_ids::text[]);

-- name: RetainerStages :many
SELECT job_order_id, position, label, amount::text AS amount, due_kind, due_on, due_days,
       invoice_status, invoice_number, invoiced_on, paid_on
FROM job_retainer_stage WHERE job_order_id = ANY(@job_ids::text[])
ORDER BY job_order_id, position;

-- name: InsertRetainer :one
INSERT INTO job_retainer (job_order_id, tenant_id, currency, signed_on, updated_by)
VALUES (@job_order_id, app_current_tenant(), @currency, sqlc.narg(signed_on), app_current_user())
ON CONFLICT (job_order_id) DO NOTHING
RETURNING version;

-- Optimistic concurrency: no row returned = stale version (or none).
-- name: UpdateRetainer :one
UPDATE job_retainer SET currency = @currency, signed_on = sqlc.narg(signed_on),
  version = version + 1, updated_by = app_current_user(), updated_at = now()
WHERE job_order_id = @job_order_id AND version = @expected_version
RETURNING version;

-- name: DeleteRetainer :execrows
DELETE FROM job_retainer WHERE job_order_id = @job_order_id AND version = @expected_version;

-- name: DeleteRetainerStages :exec
DELETE FROM job_retainer_stage WHERE job_order_id = @job_order_id;

-- name: InsertRetainerStage :exec
INSERT INTO job_retainer_stage (tenant_id, job_order_id, position, label, amount, due_kind, due_on, due_days,
                                invoice_status, invoice_number, invoiced_on, paid_on)
VALUES (app_current_tenant(), @job_order_id, @position, @label, sqlc.arg(amount)::text::numeric, @due_kind,
        sqlc.narg(due_on), sqlc.narg(due_days), @invoice_status, sqlc.narg(invoice_number), sqlc.narg(invoiced_on), sqlc.narg(paid_on));

-- The first placement among some applications (a job's): the one a retainer
-- is taken off. One that did not start or was backed out of does not count.
-- name: FirstPlacementOf :one
SELECT id, start_date FROM placement
WHERE application_id = ANY(@application_ids::text[]) AND status NOT IN ('cancelled', 'backed_out')
ORDER BY id LIMIT 1;

-- Every job with a retainer (fees only): their stages move out of the first
-- placement's invoice state in the fee totals.
-- name: RetainerJobs :many
SELECT job_order_id FROM job_retainer;

-- Merging duplicate contacts: invoices addressed to the duplicate go to the contact kept.
-- name: MoveInvoicesToContact :execrows
UPDATE placement_invoice SET contact_id = @to_id WHERE contact_id = @from_id;

-- Placements for an export: the same filters as the list, up to one more
-- than an export holds (so too many can be told).
-- name: ExportPlacements :many
SELECT * FROM placement
WHERE (sqlc.narg(ids)::text[] IS NULL OR id = ANY(sqlc.narg(ids)::text[]))
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status))
  AND (sqlc.narg(invoice_status)::text IS NULL OR (CASE WHEN imported_from IS NULL THEN invoice_status ELSE 'invoiced' END) = sqlc.narg(invoice_status))
  AND (sqlc.narg(start_from)::date IS NULL OR start_date >= sqlc.narg(start_from))
  AND (sqlc.narg(start_to)::date IS NULL OR start_date <= sqlc.narg(start_to))
ORDER BY start_date DESC, id DESC
LIMIT 10001;

-- Placements recorded in a period that still stand or fell through later
-- (not cancelled or backed out), and who they are credited to: the
-- recruiter, else who recorded them (reports: each user's activity). Not
-- those imported from JobAdder: no one here recorded them.
-- name: RecordedBetween :many
SELECT coalesce(recruiter_id, created_by)::text AS credited_to, created_at, coalesce(application_id, '')::text AS application_id, start_date FROM placement
WHERE status IN ('active', 'fell_through') AND created_at >= @from_time AND created_at < @to_time AND imported_from IS NULL
LIMIT 50000;

-- Placements that stand and are not yet invoiced, with their fee (none
-- without placements.fees:read): the revenue forecast. Not those imported
-- from JobAdder: their invoicing stayed there.
-- name: PlacementsToInvoice :many
SELECT p.id, p.application_id::text AS application_id, p.recruiter_id, p.start_date, m.fee_amount, m.fee_currency,
  -- When its fee was last set: the placement recorded, or its money changed since.
  greatest(p.created_at, m.updated_at)::timestamptz AS fee_set_at
FROM placement p LEFT JOIN placement_money m ON m.tenant_id = p.tenant_id AND m.placement_id = p.id
WHERE p.status = 'active' AND p.invoice_status = 'not_invoiced' AND p.imported_from IS NULL
ORDER BY p.start_date, p.id
LIMIT 5000;

-- Imported from JobAdder (1.196.0): a placement on a job, its person only
-- in the archive (or brought in since), as JobAdder had it. Never invoiced
-- or changed in HyPlug: its invoice was JobAdder's, so lists and totals
-- count it as invoiced (there), never as one to chase here.
-- name: InsertImportedPlacement :one
INSERT INTO placement (tenant_id, job_order_id, jobadder_person_id, candidate_name, imported_from, source_status, status,
  start_date, end_date, guarantee_days, job_title, company_name, job_type, created_by, created_at)
VALUES (app_current_tenant(), @job_order_id::text, sqlc.narg(jobadder_person_id), sqlc.narg(candidate_name), 'jobadder', sqlc.narg(source_status),
  @status, @start_date, sqlc.narg(end_date), @guarantee_days, sqlc.narg(job_title), sqlc.narg(company_name), @job_type,
  app_current_user(), coalesce(sqlc.narg(created_at)::timestamptz, now()))
RETURNING id;

-- The imported placements on some jobs that stand and name their archive
-- person, the newest start first: which application's each is (1.286.0).
-- name: ImportedPlacementsStanding :many
SELECT * FROM placement
WHERE job_order_id = ANY(@job_ids::text[]) AND imported_from IS NOT NULL AND jobadder_person_id IS NOT NULL
  AND status NOT IN ('cancelled', 'backed_out')
ORDER BY start_date DESC, id DESC;

-- name: CurrentTenant :one
SELECT app_current_tenant()::text;

-- The JobAdder archive people imported placements name (hp jobadder-clear
-- keeps them: the placement is live).
-- name: ImportedPlacementPeople :many
SELECT DISTINCT jobadder_person_id::text FROM placement WHERE jobadder_person_id IS NOT NULL;

-- A newer extraction of an imported placement.
-- name: UpdateImportedPlacement :execrows
UPDATE placement SET job_order_id = @job_order_id::text, jobadder_person_id = sqlc.narg(jobadder_person_id), candidate_name = sqlc.narg(candidate_name),
  source_status = sqlc.narg(source_status), status = @status, start_date = @start_date, end_date = sqlc.narg(end_date),
  guarantee_days = @guarantee_days, job_title = sqlc.narg(job_title), company_name = sqlc.narg(company_name), job_type = @job_type,
  version = version + 1, updated_at = now()
WHERE id = @id AND imported_from IS NOT NULL;

-- A client's billing: the fees of the imported placements on its jobs
-- that stood, per currency, from a day on (or all): added up on their own
-- ('jobadder'), as they were invoiced and chased there.
-- name: ImportedFeeTotals :many
SELECT m.fee_currency::text AS currency, 'jobadder'::text AS invoice_status, sum(m.fee_amount)::text AS total
FROM placement p JOIN placement_money m ON m.tenant_id = p.tenant_id AND m.placement_id = p.id
WHERE p.status = 'active' AND m.fee_amount IS NOT NULL AND p.imported_from IS NOT NULL
  AND p.job_order_id = ANY(@job_ids::text[])
  AND (sqlc.narg(start_from)::date IS NULL OR p.start_date >= sqlc.narg(start_from))
  AND (sqlc.narg(start_to)::date IS NULL OR p.start_date <= sqlc.narg(start_to))
GROUP BY m.fee_currency;

-- The placements imported from JobAdder on some jobs (they have no
-- application): the Bin keeps a company whose jobs have one.
-- name: ImportedPlacementsOnJobs :one
SELECT count(*)::integer FROM placement WHERE imported_from IS NOT NULL AND job_order_id = ANY(@job_ids::text[]);

-- The clients the JobAdder placements that stand put these archive people at (who is worth a call again, 1.278.0: not
-- someone still where the agency placed them).
-- name: ImportedPlacedAt :many
SELECT jobadder_person_id::text AS person_id, company_name::text AS company_name FROM placement
WHERE jobadder_person_id = ANY(@person_ids::text[]) AND status = 'active' AND company_name IS NOT NULL;

-- Someone's placements: of their applications, and those imported from JobAdder of the archive people they were brought in
-- from (the files kept with them, in a copy of their data, 1.306.1).
-- name: PlacementsOfPerson :many
SELECT id, application_id, job_title, company_name FROM placement
WHERE application_id = ANY(@application_ids::text[]) OR jobadder_person_id = ANY(@archive_people::text[]);

-- The placements that stand of these applications, and those imported from JobAdder on these jobs (how many people each
-- company of a list has had placed, 1.287.0).
-- name: StandingPlacements :many
SELECT application_id, job_order_id FROM placement
WHERE status = 'active' AND (application_id = ANY(@application_ids::text[]) OR (imported_from IS NOT NULL AND job_order_id = ANY(@job_ids::text[])));
