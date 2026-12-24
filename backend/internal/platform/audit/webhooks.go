package audit

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// NoWebhooks sends the company's webhooks nothing for what the rest of tx
// records (webhook_fan_out leaves its entries alone): for a run that changes
// tens of thousands of records nobody asked for one by one. The entries are
// written all the same.
func NoWebhooks(ctx context.Context, tx pgx.Tx) error {
	if _, err := tx.Exec(ctx, `SELECT set_config('app.no_webhooks', 'on', true)`); err != nil {
		return fmt.Errorf("audit: no webhooks: %w", err)
	}
	return nil
}
