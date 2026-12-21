package app

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/settings"
)

// benefitsTemplate: the agency's benefits template is two Settings lists
// (company_benefits and pre_offer_process), which Bola reads benefits into.
type benefitsTemplate struct{ settings *settings.Module }

func (b benefitsTemplate) TemplateItems(ctx context.Context, tx pgx.Tx, list string) ([]companies.TemplateItem, error) {
	opts, err := b.settings.Choices(ctx, tx, list)
	out := make([]companies.TemplateItem, 0, len(opts))
	for _, o := range opts {
		out = append(out, companies.TemplateItem{Key: o.Key, Label: o.Label, Hint: o.Hint})
	}
	return out, err
}
