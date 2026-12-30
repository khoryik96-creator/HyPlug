package app

import (
	"context"
	"net/http"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
)

// UpkeepOnce is one round of the worker's hourly upkeep, for tests.
func UpkeepOnce(ctx context.Context, d Deps, m *Modules) { upkeepOnce(ctx, d, m) }

// PastOf puts together what is known of one candidate, for tests.
var PastOf = pastOf

// AssistantDoorOn is how Bola reads HyPlug, on an API of the test's own.
func AssistantDoorOn(h http.Handler) assistant.Door {
	return assistantDoor{api: func() (http.Handler, error) { return h, nil }}
}
