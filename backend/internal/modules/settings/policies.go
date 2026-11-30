package settings

// Policies: the company's choices on how the app treats sensitive
// information (who sees emails that show salary), and the work status new
// candidates start with.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/settings/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

const (
	emailSalaryKey  = "email_salary_visibility"
	newCandidateKey = "new_candidate_availability"
)

// availabilities are the work statuses a new candidate may start with.
var availabilities = []string{"looking", "passive", "not_looking", "placed"}

// Who sees a sent email that shows salary.
const (
	SalaryRoles = "salary_roles" // only roles that may see salaries (the default)
	Everyone    = "everyone"     // everyone who may read emails
)

// EmailSalaryVisibility is the company's choice, SalaryRoles until it makes one.
func (m *Module) EmailSalaryVisibility(ctx context.Context, tx pgx.Tx) (string, error) {
	return emailSalaryVisibility(ctx, tx)
}

func emailSalaryVisibility(ctx context.Context, tx pgx.Tx) (string, error) {
	v, err := store.New(tx).GetPolicy(ctx, emailSalaryKey)
	switch {
	case database.IsNoRows(err):
		return SalaryRoles, nil
	case err != nil:
		return "", err
	case v == Everyone:
		return Everyone, nil
	default:
		return SalaryRoles, nil
	}
}

// NewCandidateAvailability is the work status a new candidate starts with
// when nothing gives one: the company's choice, none ("") until it makes one.
func (m *Module) NewCandidateAvailability(ctx context.Context, tx pgx.Tx) (string, error) {
	return newCandidateAvailability(ctx, tx)
}

func newCandidateAvailability(ctx context.Context, tx pgx.Tx) (string, error) {
	v, err := store.New(tx).GetPolicy(ctx, newCandidateKey)
	switch {
	case database.IsNoRows(err):
		return "", nil
	case err != nil:
		return "", err
	case slices.Contains(availabilities, v):
		return v, nil
	default:
		return "", nil // not a status (any more): none
	}
}

// PolicyChoices are the company's choices.
type PolicyChoices struct {
	EmailSalary  string
	NewCandidate string // "": none (Unknown)
}

// Policies returns the company's choices.
func (s *Service) Policies(ctx context.Context, p authz.Principal) (PolicyChoices, error) {
	var out PolicyChoices
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		if out.EmailSalary, err = emailSalaryVisibility(ctx, tx); err != nil {
			return err
		}
		out.NewCandidate, err = newCandidateAvailability(ctx, tx)
		return err
	})
	return out, err
}

// SetPolicies changes them; setNew false leaves new candidates' status as it is (newCandidate nil: none).
func (s *Service) SetPolicies(ctx context.Context, p authz.Principal, emailSalary string, setNew bool, newCandidate *string) error {
	if setNew && newCandidate != nil && !slices.Contains(availabilities, *newCandidate) {
		var errs apperr.FieldErrors
		errs.Add("newCandidateAvailability", "is not a work status")
		return errs.Err()
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.SetPolicy(ctx, store.SetPolicyParams{Key: emailSalaryKey, Value: emailSalary}); err != nil {
			return err
		}
		changes := map[string]any{"emailSalaryVisibility": emailSalary}
		if setNew {
			var err error
			if newCandidate == nil {
				err = q.DeletePolicy(ctx, newCandidateKey)
			} else {
				err = q.SetPolicy(ctx, store.SetPolicyParams{Key: newCandidateKey, Value: *newCandidate})
			}
			if err != nil {
				return err
			}
			changes["newCandidateAvailability"] = newCandidate
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "settings.policies_changed", EntityType: "settings", EntityID: p.TenantID,
			Changes: changes})
	})
}

func policiesToAPI(c PolicyChoices) api.Policies {
	out := api.Policies{EmailSalaryVisibility: api.EmailSalaryVisibility(c.EmailSalary), NewCandidateAvailability: nullable.NewNullNullable[api.CandidateAvailability]()}
	if c.NewCandidate != "" {
		out.NewCandidateAvailability = nullable.NewNullableWithValue(api.CandidateAvailability(c.NewCandidate))
	}
	return out
}

// GetPolicies handles GET /v1/settings/policies.
func (h *HTTP) GetPolicies(ctx context.Context, _ api.GetPoliciesRequestObject) (api.GetPoliciesResponseObject, error) {
	v, err := h.svc.Policies(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetPolicies200JSONResponse(policiesToAPI(v)), nil
}

// PutPolicies handles PUT /v1/settings/policies.
func (h *HTTP) PutPolicies(ctx context.Context, req api.PutPoliciesRequestObject) (api.PutPoliciesResponseObject, error) {
	p := authz.MustFromContext(ctx)
	b := req.Body
	var newCandidate *string
	if b.NewCandidateAvailability.IsSpecified() && !b.NewCandidateAvailability.IsNull() {
		v := string(b.NewCandidateAvailability.MustGet())
		newCandidate = &v
	}
	if err := h.svc.SetPolicies(ctx, p, string(b.EmailSalaryVisibility), b.NewCandidateAvailability.IsSpecified(), newCandidate); err != nil {
		return nil, err
	}
	v, err := h.svc.Policies(ctx, p)
	if err != nil {
		return nil, err
	}
	return api.PutPolicies200JSONResponse(policiesToAPI(v)), nil
}
