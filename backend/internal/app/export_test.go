package app

import "context"

// UpkeepOnce is one round of the worker's hourly upkeep, for tests.
func UpkeepOnce(ctx context.Context, d Deps, m *Modules) { upkeepOnce(ctx, d, m) }

// PastOf puts together what is known of one candidate, for tests.
var PastOf = pastOf
