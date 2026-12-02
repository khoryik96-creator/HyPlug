package app

// Adapters giving the placements module what invoicing needs: a client's
// terms of business, the contacts who may receive invoices, and email.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/offers"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// placementTerms gives the placements module a client's terms of business.
type placementTerms struct{ companies *companies.Module }

func (a placementTerms) Terms(ctx context.Context, tx pgx.Tx, companyID string) (placements.ClientTerms, error) {
	t, err := a.companies.Terms(ctx, tx, companyID)
	out := placements.ClientTerms{SalaryCurrency: t.SalaryCurrency, Set: t.Version > 0, Tiers: make([]placements.ClientTier, len(t.Tiers))}
	for i, r := range t.Tiers {
		out.Tiers[i] = placements.ClientTier{
			SalaryFrom: r.SalaryFrom, SalaryBelow: r.SalaryBelow, FeePercent: r.FeePercent,
			PaymentTermsDays: r.PaymentTermsDays, GuaranteeDays: r.GuaranteeDays, Remarks: r.Remarks,
		}
	}
	return out, err
}

// placementContacts gives the placements module the contacts who may receive invoices.
type placementContacts struct{ contacts *contacts.Module }

func (a placementContacts) Contacts(ctx context.Context, tx pgx.Tx, ids []string) (map[string]placements.Contact, error) {
	briefs, err := a.contacts.Briefs(ctx, tx, ids)
	out := make(map[string]placements.Contact, len(briefs))
	for id, b := range briefs {
		out[id] = placements.Contact{Name: b.Name, CompanyID: b.CompanyID, Email: b.Email}
	}
	return out, err
}

// placementMailer emails invoices for the placements module.
type placementMailer struct{ emails *emails.Module }

func (a placementMailer) SendInvoice(ctx context.Context, tx pgx.Tx, tenantID string, m placements.InvoiceMail) (string, error) {
	return a.emails.QueueNotice(ctx, tx, tenantID, emails.Notice{
		To: []string{m.To}, Subject: m.Subject, Body: m.Body, ApplicationID: &m.ApplicationID, SenderName: m.From,
		Files:     []emails.NoticeFile{{Name: m.FileName, ContentType: "application/pdf", Key: m.FileKey, Data: m.PDF}},
		ShowsFees: true,
	})
}

func (a placementMailer) InvoicePDF(ctx context.Context, tx pgx.Tx, emailID string) ([]byte, error) {
	return a.emails.InvoicePDF(ctx, tx, emailID)
}

type invoiceDelivery struct{ m *Modules }

func (a invoiceDelivery) MayDeliver(ctx context.Context, tx pgx.Tx, emailID string) (bool, error) {
	return a.m.Placements.MayDeliverInvoice(ctx, tx, emailID)
}
func (a invoiceDelivery) Delivered(ctx context.Context, tx pgx.Tx, emailID string, failed bool) error {
	return a.m.Placements.InvoiceDelivered(ctx, tx, emailID, failed)
}

func (a placementContacts) LockInvoiceRecipient(ctx context.Context, tx pgx.Tx, id, companyID, address string) (bool, error) {
	return a.contacts.LockInvoiceRecipient(ctx, tx, id, companyID, address)
}

// placementCandidates: a candidate placed is shown as placed, at the salary
// agreed on the placement report, or without one the salary offered.
type placementCandidates struct {
	candidates *candidates.Module
	offers     *offers.Module
}

func (a placementCandidates) Placed(ctx context.Context, tx pgx.Tx, p authz.Principal, applicationID, candidateID string, agreed *placements.Salary) error {
	var salary *candidates.SalaryAmount
	if agreed != nil {
		salary = &candidates.SalaryAmount{Amount: agreed.Amount, Currency: agreed.Currency, Period: agreed.Period}
	} else {
		offered, err := a.offers.OfferedSalary(ctx, tx, applicationID)
		if err != nil {
			return err
		}
		if offered != nil {
			salary = &candidates.SalaryAmount{Amount: offered.Amount, Currency: offered.Currency, Period: offered.Period}
		}
	}
	return a.candidates.Placed(ctx, tx, p, candidateID, salary)
}
