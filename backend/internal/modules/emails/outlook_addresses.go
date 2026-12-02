package emails

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// suggestOutlookAddresses lists the addresses the person has written to or
// heard from, most used first, as Outlook suggests them in To and Cc: from
// their own Outlook mail when it is connected and the emails they sent from
// HyPlug (never anyone else's), leaving out their own and any that bounced.
func (s *Service) suggestOutlookAddresses(ctx context.Context, p authz.Principal, typed string) (api.OutlookAddressList, error) {
	out := api.OutlookAddressList{Items: []api.OutlookAddress{}}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		var mailbox *string
		own := ""
		box, err := q.MailboxForDelivery(ctx, p.UserID)
		switch {
		case err == nil:
			own = box.Address
			if box.Provider == ProviderMicrosoft {
				mailbox = &box.ID
			}
		case !database.IsNoRows(err):
			return err
		}
		rows, err := q.AddressSuggestions(ctx, store.AddressSuggestionsParams{MailboxID: mailbox, Own: own, Typed: strings.TrimSpace(typed)})
		if err != nil {
			return err
		}
		for _, row := range rows {
			out.Items = append(out.Items, api.OutlookAddress{Address: row.Address, Name: apiconv.OrNull(orNil(row.Name))})
		}
		return nil
	})
	return out, err
}

func (h *HTTP) SuggestOutlookAddresses(ctx context.Context, r api.SuggestOutlookAddressesRequestObject) (api.SuggestOutlookAddressesResponseObject, error) {
	p, err := mailboxUser(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.suggestOutlookAddresses(ctx, p, deref(r.Params.Q))
	return api.SuggestOutlookAddresses200JSONResponse(out), err
}
