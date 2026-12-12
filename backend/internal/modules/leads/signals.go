package leads

// Job leads' signals (1.170.0), the owner's "hot signals beyond the ad": how
// long an ad has been open, a job posted again after its earlier ad closed
// (hard to fill), a company hiring several roles, and a company the agency
// counts as a client. And one lead per job however many sites post it: the
// others are its copies ("Also on JobStreet"), listed with it.

import (
	"context"
	"encoding/json"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
)

// Signals says why a lead is worth a call now.
type Signals struct {
	OpenDays *int // nil once closed
	Reposted bool
	Roles    int
	Client   bool
}

// Copy is the same job's open ad on another site.
type Copy struct {
	LeadID string `json:"leadId"`
	URL    string `json:"url"`
}

// clientCategory: a company category that counts as a client (Signed client, VIP client), never a prospect.
var (
	clientCategory   = regexp.MustCompile(`(?i)client`)
	prospectCategory = regexp.MustCompile(`(?i)prospect`)
)

// IsClientCategory says whether a company category's key counts as a client.
func IsClientCategory(key string) bool {
	return clientCategory.MatchString(key) && !prospectCategory.MatchString(key)
}

// withSignals fills in each lead's signals and copies, in the list's transaction.
func (s *Service) withSignals(ctx context.Context, tx pgx.Tx, views []*LeadView) error {
	if len(views) == 0 {
		return nil
	}
	ids := make([]string, len(views))
	var companies []string
	for i, v := range views {
		ids[i] = v.Lead.ID
		if v.Lead.CompanyID != nil {
			companies = append(companies, *v.Lead.CompanyID)
		}
	}
	today := s.today(time.Now())
	rows, err := store.New(tx).LeadSignals(ctx, store.LeadSignalsParams{Ids: ids, Today: today, Zone: s.zoneName()})
	if err != nil {
		return err
	}
	categories := map[string]string{}
	if len(companies) > 0 {
		if categories, err = s.companies.Categories(ctx, tx, companies); err != nil {
			return err
		}
	}
	byID := make(map[string]store.LeadSignalsRow, len(rows))
	for _, r := range rows {
		byID[r.ID] = r
	}
	for _, v := range views {
		r, ok := byID[v.Lead.ID]
		if !ok {
			continue
		}
		sig := Signals{Reposted: r.Reposted, Roles: max(1, int(r.Roles))}
		if r.OpenDays >= 0 {
			days := max(0, int(r.OpenDays))
			sig.OpenDays = &days
		}
		if v.Lead.CompanyID != nil {
			sig.Client = IsClientCategory(categories[*v.Lead.CompanyID])
		}
		v.Signals = &sig
		var copies []Copy
		if err := json.Unmarshal(r.Copies, &copies); err != nil {
			return err
		}
		v.Copies = copies
	}
	return nil
}

func signalsToAPI(v LeadView) (*api.LeadSignals, *[]api.LeadCopy) {
	if v.Signals == nil {
		return nil, nil
	}
	sig := &api.LeadSignals{Reposted: v.Signals.Reposted, Roles: v.Signals.Roles, Client: v.Signals.Client, OpenDays: c.OrNull(v.Signals.OpenDays)}
	copies := make([]api.LeadCopy, len(v.Copies))
	for i, cp := range v.Copies {
		copies[i] = api.LeadCopy{LeadId: cp.LeadID, Url: cp.URL}
	}
	return sig, &copies
}
