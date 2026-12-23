package leads

// Leads › Clients (1.168.0), as CV Studio's Signed clients: each person
// follows companies (their clients, a company they may see) to pull their
// LinkedIn job ads through the companion, as many as they like (the owner:
// no limit; a pull reads up to 15 at a time), with when its
// ads were last pulled. (LinkedIn's number for a company is kept by the
// companies module since 1.254.9; the one here, from pages before it, is no
// longer used.) Pulling happens in the
// recruiter's browser; only the jobs they pick become leads.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Follows lists the companies the signed-in person follows, the newest first.
func (s *Service) Follows(ctx context.Context, p authz.Principal) ([]store.LeadFollow, error) {
	var out []store.LeadFollow
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = store.New(tx).ListLeadFollows(ctx)
		return err
	})
	return out, err
}

// Follow follows a company the person may see; following it again changes nothing.
func (s *Service) Follow(ctx context.Context, p authz.Principal, companyID string) (store.LeadFollow, error) {
	var out store.LeadFollow
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if ok, err := s.companies.Exists(ctx, tx, companyID); err != nil {
			return err
		} else if !ok {
			return apperr.NotFound("company")
		}
		row, err := store.New(tx).FollowLeadCompany(ctx, companyID)
		if err != nil {
			return err
		}
		out = store.LeadFollow{TenantID: row.TenantID, UserID: row.UserID, CompanyID: row.CompanyID, LinkedinCompanyID: row.LinkedinCompanyID,
			LastPulledAt: row.LastPulledAt, CreatedAt: row.CreatedAt}
		if !row.Created {
			return nil
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_follow.created", EntityType: "company", EntityID: companyID})
	})
	return out, err
}

// Unfollow stops following a company (the leads saved from it stay).
func (s *Service) Unfollow(ctx context.Context, p authz.Principal, companyID string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		n, err := store.New(tx).UnfollowLeadCompany(ctx, companyID)
		if err != nil || n == 0 {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_follow.deleted", EntityType: "company", EntityID: companyID})
	})
}

// Pulled says a followed company's ads were pulled now, with LinkedIn's number for it when read.
func (s *Service) Pulled(ctx context.Context, p authz.Principal, companyID string, linkedinID *string) (store.LeadFollow, error) {
	var out store.LeadFollow
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = store.New(tx).LeadFollowPulled(ctx, store.LeadFollowPulledParams{CompanyID: companyID, LinkedinCompanyID: linkedinID})
		if database.IsNoRows(err) {
			return apperr.NotFound("followed company")
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_follow.pulled", EntityType: "company", EntityID: companyID,
			Changes: map[string]any{"linkedinCompanyId": linkedinID != nil}})
	})
	return out, err
}

func followToAPI(r store.LeadFollow) api.LeadFollow {
	return api.LeadFollow{CompanyId: r.CompanyID, LinkedinCompanyId: c.OrNull(r.LinkedinCompanyID), LastPulledAt: c.OrNull(r.LastPulledAt), CreatedAt: r.CreatedAt}
}

// ListLeadFollows handles GET /v1/lead-follows.
func (h *HTTP) ListLeadFollows(ctx context.Context, _ api.ListLeadFollowsRequestObject) (api.ListLeadFollowsResponseObject, error) {
	rows, err := h.svc.Follows(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	items := make([]api.LeadFollow, len(rows))
	for i, r := range rows {
		items[i] = followToAPI(r)
	}
	return api.ListLeadFollows200JSONResponse{Items: items}, nil
}

// FollowLeadCompany handles PUT /v1/lead-follows/{companyId}.
func (h *HTTP) FollowLeadCompany(ctx context.Context, req api.FollowLeadCompanyRequestObject) (api.FollowLeadCompanyResponseObject, error) {
	row, err := h.svc.Follow(ctx, authz.MustFromContext(ctx), req.CompanyId)
	if err != nil {
		return nil, err
	}
	return api.FollowLeadCompany200JSONResponse(followToAPI(row)), nil
}

// UnfollowLeadCompany handles DELETE /v1/lead-follows/{companyId}.
func (h *HTTP) UnfollowLeadCompany(ctx context.Context, req api.UnfollowLeadCompanyRequestObject) (api.UnfollowLeadCompanyResponseObject, error) {
	if err := h.svc.Unfollow(ctx, authz.MustFromContext(ctx), req.CompanyId); err != nil {
		return nil, err
	}
	return api.UnfollowLeadCompany204Response{}, nil
}

// LeadFollowPulled handles POST /v1/lead-follows/{companyId}/pulled.
func (h *HTTP) LeadFollowPulled(ctx context.Context, req api.LeadFollowPulledRequestObject) (api.LeadFollowPulledResponseObject, error) {
	row, err := h.svc.Pulled(ctx, authz.MustFromContext(ctx), req.CompanyId, req.Body.LinkedinCompanyId)
	if err != nil {
		return nil, err
	}
	return api.LeadFollowPulled200JSONResponse(followToAPI(row)), nil
}
