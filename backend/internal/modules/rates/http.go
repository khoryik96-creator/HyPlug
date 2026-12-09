package rates

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the rates operations of the contract.
type HTTP struct{ svc *Service }

// ListExchangeRates handles GET /v1/exchange-rates.
func (h *HTTP) ListExchangeRates(ctx context.Context, _ api.ListExchangeRatesRequestObject) (api.ListExchangeRatesResponseObject, error) {
	items, err := h.svc.List(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.ListExchangeRates200JSONResponse{Source: Source, Items: make([]api.ExchangeRate, len(items))}
	for i, r := range items {
		out.Items[i] = api.ExchangeRate{Currency: r.Currency, Unit: r.Unit, Rate: r.Ringgit, Date: openapi_types.Date{Time: r.Date}, FetchedAt: r.FetchedAt}
	}
	return out, nil
}
