package companion

// A failed page's private sample (1.207.0): checked (CheckSample), kept as
// the newest per read and companion version for 30 days, never logged, and
// audited with its counts only. Owners and admins copy it for a developer
// (GET /v1/companion/samples/{read}) and have the AI suggest a fix from it.

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// KeptSample is a page sample as kept.
type KeptSample struct {
	Sample
	CompanionVersion string
	KeptAt           time.Time
}

// checkedSample is a sample a companion sent when it holds only what a
// sample keeps, with only the places the server's file knows; nil otherwise
// (said in the log by why, never what it held).
func (s *Service) checkedSample(ctx context.Context, in *Sample) *Sample {
	if in == nil {
		return nil
	}
	DropCodedIDs(in.Nodes) // an older companion's (before 1.23.3): kept without them
	if err := CheckSample(in.Nodes); err != nil {
		logx.From(ctx).Warn("companion page sample refused", "read", in.Read, "why", err.Error())
		return nil
	}
	out := Sample{Read: in.Read, Nodes: in.Nodes, Cut: in.Cut}
	for _, k := range in.Keys {
		if _, ok := s.file.Find[k]; ok && !slices.Contains(out.Keys, k) && len(out.Keys) < maxSampleKeys {
			out.Keys = append(out.Keys, k)
		}
	}
	return &out
}

// keepSample keeps a checked sample as the newest of its read and version.
func keepSample(ctx context.Context, tx pgx.Tx, version string, sample Sample) error {
	nodes, err := json.Marshal(sample.Nodes)
	if err != nil {
		return err
	}
	keys := sample.Keys
	if keys == nil {
		keys = []string{}
	}
	if err := store.New(tx).KeepSample(ctx, store.KeepSampleParams{Read: sample.Read, CompanionVersion: version,
		Nodes: nodes, Keys: keys, Cut: sample.Cut}); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "companion_sample.kept", EntityType: "companion_read",
		EntityID: sample.Read + " " + version, Changes: map[string]any{"elements": len(sample.Nodes), "places": len(keys), "cut": sample.Cut}})
}

// GetSample reads the newest page sample of a read and companion version.
func (s *Service) GetSample(ctx context.Context, p authz.Principal, read, version string) (KeptSample, error) {
	var out KeptSample
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = sampleIn(ctx, tx, read, version)
		return err
	})
	return out, err
}

func sampleIn(ctx context.Context, tx pgx.Tx, read, version string) (KeptSample, error) {
	row, err := store.New(tx).GetSample(ctx, store.GetSampleParams{Read: read, CompanionVersion: version})
	if database.IsNoRows(err) {
		return KeptSample{}, apperr.New(api.ErrorCodeCOMPANIONNOSAMPLE, "No page sample is kept for this read and companion version.")
	}
	if err != nil {
		return KeptSample{}, err
	}
	out := KeptSample{Sample: Sample{Read: row.Read, Keys: row.Keys, Cut: row.Cut}, CompanionVersion: row.CompanionVersion, KeptAt: row.KeptAt}
	return out, json.Unmarshal(row.Nodes, &out.Nodes)
}
