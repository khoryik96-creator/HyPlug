package companion

// Fixes, find recipes and page samples between the contract's types and the
// module's: a recipe is JSON on both sides (checked by CheckRecipe).

import (
	"encoding/json"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func orZero[T any](v *T) T {
	if v == nil {
		var none T
		return none
	}
	return *v
}

// same gives a value the contract's type (or the module's) of the same JSON.
func same[To any](from any) (To, error) {
	var out To
	data, err := json.Marshal(from)
	if err != nil {
		return out, err
	}
	return out, json.Unmarshal(data, &out)
}

func toAPIRecipes(in []Recipe) ([]api.CompanionFindRecipe, error) {
	return same[[]api.CompanionFindRecipe](in)
}

func fromAPIRecipes(in []api.CompanionFindRecipe) ([]Recipe, error) {
	return same[[]Recipe](in)
}

func toServedFixes(in []ServedFix) ([]api.CompanionServedFix, error) {
	return same[[]api.CompanionServedFix](in)
}

// toHeal is what a companion from 1.26.0 heals with (always there: it tells
// the companion this HyPlug takes its newer report).
func toHeal(h Heal) (*api.CompanionHeal, error) {
	fixed, err := toServedFixes(h.Fixed)
	if err != nil {
		return nil, err
	}
	out := &api.CompanionHeal{V: 1, FileVersion: h.FileVersion, Fixed: fixed, Baseline: h.Baseline}
	if h.Find != nil {
		out.Find = &h.Find
	}
	if h.TrialID == "" {
		return out, nil
	}
	tried, err := toServedFixes(h.Trial)
	if err != nil {
		return nil, err
	}
	out.Trial = &api.CompanionServedTrial{Id: h.TrialID, Until: h.TrialUntil, Fixed: tried}
	return out, nil
}

func fromAPIFixReports(in []api.CompanionFixReport) []FixReport {
	out := make([]FixReport, len(in))
	for i, f := range in {
		out[i] = FixReport{Fix: f.Fix, Dropped: orZero(f.Dropped), Reads: map[string]ReadOutcome{}}
		for _, r := range f.Reads {
			had := out[i].Reads[r.Read]
			out[i].Reads[r.Read] = ReadOutcome{Worked: min(had.Worked+r.Worked, maxOutcome), Failed: min(had.Failed+r.Failed, maxOutcome),
				FellBack: min(had.FellBack+r.FellBack, maxOutcome)}
		}
	}
	return out
}

func toFix(f Fix) (api.CompanionFix, error) {
	out := api.CompanionFix{Id: f.ID, Read: f.Read, CompanionVersion: f.CompanionVersion, Status: api.CompanionFixStatus(f.Status),
		Origin: api.CompanionFixOrigin(f.Origin), AskedAt: f.AskedAt, Changes: make([]api.CompanionFixChange, len(f.Changes)),
		Evidence: api.CompanionFixEvidence{FailingPages: f.Evidence.FailingPages, RescuedPages: f.Evidence.RescuedPages,
			WorkingPages: f.Evidence.WorkingPages, Reporters: f.Evidence.Reporters}}
	if f.Reason != nil {
		out.Reason = nullable.NewNullableWithValue(*f.Reason)
	}
	if f.Note != nil {
		out.Note = nullable.NewNullableWithValue(*f.Note)
	}
	if f.Confidence != nil {
		out.Confidence = nullable.NewNullableWithValue(api.CompanionFixConfidence(*f.Confidence))
	}
	if f.DecidedAt != nil {
		out.DecidedAt = nullable.NewNullableWithValue(*f.DecidedAt)
	}
	if f.TrialStartedAt != nil && f.TrialEndsAt != nil {
		trial := api.CompanionFixTrial{StartedAt: *f.TrialStartedAt, EndsAt: *f.TrialEndsAt, Dropped: f.Outcome.Dropped, Reads: []api.CompanionFixReadCount{}}
		for _, read := range sortedReads(f.Outcome.Reads) {
			r := f.Outcome.Reads[read]
			trial.Reads = append(trial.Reads, api.CompanionFixReadCount{Read: read, Worked: r.Worked, Failed: r.Failed, FellBack: r.FellBack})
		}
		out.Trial = nullable.NewNullableWithValue(trial)
	}
	for i, c := range f.Changes {
		change, err := toChange(c)
		if err != nil {
			return out, err
		}
		out.Changes[i] = change
	}
	return out, nil
}

func toChange(c FixChange) (api.CompanionFixChange, error) {
	out := api.CompanionFixChange{Key: c.Key, Before: append([]string{}, c.Before...), After: append([]string{}, c.After...),
		FoundBefore: c.FoundBefore, FoundAfter: c.FoundAfter}
	for _, r := range []struct {
		in  []Recipe
		out **[]api.CompanionFindRecipe
	}{{c.RecipesBefore, &out.RecipesBefore}, {c.RecipesAfter, &out.RecipesAfter}} {
		if len(r.in) == 0 {
			continue
		}
		list, err := toAPIRecipes(r.in)
		if err != nil {
			return out, err
		}
		*r.out = &list
	}
	if c.Confidence != "" {
		sure := api.CompanionFixConfidence(c.Confidence)
		out.Confidence = &sure
	}
	if len(c.Results) > 0 {
		results := make([]api.CompanionFixResult, len(c.Results))
		for i, r := range c.Results {
			results[i] = api.CompanionFixResult{Sample: r.Sample, Kind: api.CompanionSampleKind(r.Kind), Passed: r.Passed, Found: r.Found}
			if r.Check != "" {
				check := r.Check
				results[i].Check = &check
			}
		}
		out.Results = &results
	}
	return out, nil
}

func fromAPINodes(in []api.CompanionSampleNode) []SampleNode {
	out := make([]SampleNode, len(in))
	for i, n := range in {
		out[i] = SampleNode{Tag: n.Tag, Depth: n.Depth, Attrs: orZero(n.Attrs), Text: orZero(n.Text)}
	}
	return out
}

func toAPINodes(in []SampleNode) []api.CompanionSampleNode {
	out := make([]api.CompanionSampleNode, len(in))
	for i, n := range in {
		out[i] = api.CompanionSampleNode{Tag: n.Tag, Depth: n.Depth}
		if len(n.Attrs) > 0 {
			attrs := n.Attrs
			out[i].Attrs = &attrs
		}
		if n.Text != "" {
			text := n.Text
			out[i].Text = &text
		}
	}
	return out
}
