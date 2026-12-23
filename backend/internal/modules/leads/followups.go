package leads

// Follow-ups that run themselves (1.180.0): the follow-ups due today, each
// with a drafted note (followups_rules.go), and a follow-up sent setting the
// next. Marking a lead contacted sets its first follow-up (UpdateLead).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// followUpsShown is the most follow-ups listed at once.
const followUpsShown = 100

// FollowUp is a follow-up due, with its drafted note.
type FollowUp struct {
	View   LeadView
	Since  *time.Time // the last follow-up sent, else when it was marked contacted
	Nudges int
	People int
	Draft  Draft
}

// FollowUps returns the follow-ups due today, the oldest first.
func (s *Service) FollowUps(ctx context.Context, p authz.Principal) (time.Time, []FollowUp, error) {
	day := s.today(time.Now())
	var out []FollowUp
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		if out, err = s.followUpsIn(ctx, tx, p, day, nil); err != nil {
			return err
		}
		views := make([]*LeadView, len(out))
		for i := range out {
			views[i] = &out[i].View
		}
		return s.withPages(ctx, tx, views)
	})
	return day, out, err
}

// followUpsIn is the follow-ups due on day: everyone's, or with followedBy
// only those of the leads that person follows up.
func (s *Service) followUpsIn(ctx context.Context, tx pgx.Tx, p authz.Principal, day time.Time, followedBy *string) ([]FollowUp, error) {
	rows, err := store.New(tx).DueFollowUps(ctx, store.DueFollowUpsParams{Day: &day, RowLimit: followUpsShown, FollowedBy: followedBy})
	if err != nil {
		return nil, err
	}
	out := make([]FollowUp, len(rows))
	seesPeople := p.Can(api.PermissionCandidatesRead) // without it, no candidates are named or counted
	for i, r := range rows {
		l := r.JobLead
		since := l.NudgedAt
		if since == nil {
			since = l.ContactedAt
		}
		location := ""
		if l.Location != nil {
			location = *l.Location
		}
		people := 0
		if seesPeople {
			people = int(r.People)
		}
		out[i] = FollowUp{View: LeadView{Lead: l, Favorite: r.Favorite}, Since: since, Nudges: int(l.Nudges), People: people,
			Draft: FollowUpDraft(l.Title, l.CompanyName, location, int(l.Nudges), people)}
	}
	return out, nil
}

// DueFollowUp is a lead's follow-up due today, with its drafted note.
type DueFollowUp struct {
	LeadID, Title, CompanyName string
	CompanyID                  *string
	Version, Nudges            int
	Due                        time.Time  // the follow-up day (midnight UTC)
	Since                      *time.Time // the last follow-up sent, else when it was marked contacted
	Draft                      Draft
}

// DueFollowUps returns the follow-ups due today of the leads p follows up
// (who marked them contacted or following up, or sent their last follow-up;
// Leads › Today's lists everyone's), the oldest first, in the caller's
// transaction (the dashboard's Today list).
func (m *Module) DueFollowUps(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]DueFollowUp, error) {
	rows, err := m.service.followUpsIn(ctx, tx, p, m.service.today(time.Now()), &p.UserID)
	if err != nil {
		return nil, err
	}
	out := make([]DueFollowUp, len(rows))
	for i, f := range rows {
		l := f.View.Lead
		out[i] = DueFollowUp{LeadID: l.ID, Title: l.Title, CompanyName: l.CompanyName, CompanyID: l.CompanyID, Version: int(l.Version),
			Nudges: f.Nudges, Since: f.Since, Draft: f.Draft}
		if l.FollowUpOn != nil {
			out[i].Due = *l.FollowUpOn
		}
	}
	return out, nil
}

// Nudge records a follow-up sent: the lead is being followed up, and the
// next is set four days on (none after the third).
func (s *Service) Nudge(ctx context.Context, p authz.Principal, id string, version int) (LeadView, error) {
	var out LeadView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = s.nudgeIn(ctx, tx, p, id, version)
		return err
	})
	return out, err
}

// FollowedUp is told, in the same transaction, that p sent a lead's follow-up.
type FollowedUp func(ctx context.Context, tx pgx.Tx, p authz.Principal, leadID string) error

// WhenFollowedUp registers who is told of each follow-up sent: the Today
// list's Archive, wherever Sent was pressed.
func (m *Module) WhenFollowedUp(f FollowedUp) { m.service.followedUp = f }

// SentIn records a lead's follow-up as sent, as Nudge does, in the caller's
// transaction (Done on the Today list, 1.259.0), for who may manage leads.
func (m *Module) SentIn(ctx context.Context, tx pgx.Tx, p authz.Principal, id string, version int) error {
	if !p.Can(api.PermissionLeadsManage) {
		return apperr.New(api.ErrorCodeFORBIDDEN, "You cannot follow up leads.")
	}
	_, err := m.service.nudgeIn(ctx, tx, p, id, version)
	return err
}

func (s *Service) nudgeIn(ctx context.Context, tx pgx.Tx, p authz.Principal, id string, version int) (LeadView, error) {
	q := store.New(tx)
	before, err := view(ctx, q, id)
	if err != nil {
		return LeadView{}, err
	}
	if int(before.Lead.Version) != version {
		return LeadView{}, apperr.StaleVersion("lead")
	}
	if st := before.Lead.Status; st != statusContacted && st != statusFollowUp {
		var errs apperr.FieldErrors
		errs.Add("status", "the lead is not being followed up: mark it contacted first")
		return LeadView{}, errs.Err()
	}
	next := NextFollowUp(int(before.Lead.Nudges)+1, s.today(time.Now()))
	saved, err := q.NudgeLead(ctx, store.NudgeLeadParams{ID: id, ExpectedVersion: int32(version), NextOn: next}) //nolint:gosec // versions are small
	if database.IsNoRows(err) {
		return LeadView{}, apperr.StaleVersion("lead")
	}
	if err != nil {
		return LeadView{}, err
	}
	if s.followedUp != nil {
		if err := s.followedUp(ctx, tx, p, id); err != nil {
			return LeadView{}, err
		}
	}
	out := LeadView{Lead: saved, Favorite: before.Favorite}
	if err := s.withPages(ctx, tx, []*LeadView{&out}); err != nil {
		return LeadView{}, err
	}
	return out, audit.Record(ctx, tx, audit.Entry{Action: "job_lead.followed_up", EntityType: "job_lead", EntityID: id,
		Changes: map[string]any{"status": saved.Status, "nudges": saved.Nudges, "followUpOn": day(next)}})
}
