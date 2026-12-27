package candidates

// Screening calls: what a recruiter asks on the first call updates the
// candidate in one step, and their notes become a screening note. An update
// call is recorded here too (update_call.go).

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/salaryview"
)

// Notes is what screening and update calls need from the notes module.
type Notes interface {
	AddNote(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID, kind, body string, sensitive bool,
		outcome string, reminders []time.Time) (string, error)
	// CallForSummary is a whole call's text for its summary: made before the
	// transaction that keeps both (AddCall), as a long call takes it a moment.
	CallForSummary(transcript string) string
	AddCall(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID, body, forSummary string) (string, error)
	// SavedUnder reports whether the caller has a call kept as a note alone under a save key.
	SavedUnder(ctx context.Context, tx pgx.Tx, saveKey string) (bool, error)
}

// WriteNotesWith sets the notes module (called by internal/app: notes
// depends on this module).
func (m *Module) WriteNotesWith(n Notes) { m.service.notes = n }

// SalaryInput is salary details to save, as PUT .../compensation takes them.
type SalaryInput struct {
	SalaryNotes     Change[*string]
	ExpectedVersion int
	Current         *SalaryAmount
	Expected        *SalaryRange
}

// Screening is what a screening call records. Patch holds only nationality,
// work authorization, notice period and work status (availability: needs
// candidates.status:update); Source is set only when the candidate has none.
// An update call takes of these only the notice period and the salary.
type Screening struct {
	Kind       string // CallScreening ("" too) or CallUpdate
	SaveKey    string // names the call for every try at saving it ("" for none; screening_again.go)
	Version    int
	Notes      string
	Sensitive  bool
	Transcript string      // the whole call as recorded: its own sensitive note
	Outcome    string      // how the call ended, on its note ("" for none; 1.195.0)
	Reminders  []time.Time // days to be reminded of it, on its note (Call back's day, /date)
	Patch      ProfilePatch
	Source     *string
	Salary     *SalaryInput
	CalledOn   *time.Time // nil: today
	CalledBy   *string    // nil: whoever records it
	forSummary string     // the transcript's text for its summary (Notes.CallForSummary)
}

// ScreeningResult is the candidate after the call.
type ScreeningResult struct {
	View             View
	NoteID           *string
	TranscriptNoteID *string
	SourceKept       bool
	SalaryApplied    bool // false when a later call already set the salary
	Call             ScreeningCall
}

// ScreeningCall is one screening or update call kept on a candidate.
type ScreeningCall struct {
	ID, Kind     string
	CalledBy     string
	CalledByName *string
	CalledOn     time.Time
	NoteID       *string
	// TranscriptNoteID is the call's full call (a recorded call's words), when one was kept with it.
	TranscriptNoteID *string
	SalaryRecorded   bool
	SalarySnapshot   *api.ScreeningSalarySnapshot
	CreatedAt        time.Time
}

// SalaryFollows reports whether a call on calledOn sets the salary, given the
// date of the latest call that set it (nil: none): a call on the same day or
// later does, an earlier one keeps the later call's salary.
func SalaryFollows(calledOn time.Time, latest *time.Time) bool {
	return latest == nil || !calledOn.Before(*latest)
}

// UseTimeZone sets the agency's time zone (HP_TIME_ZONE), where "today" is:
// a day is the agency's day, not UTC's, which in Kuala Lumpur is still
// yesterday until 8 in the morning.
func (m *Module) UseTimeZone(loc *time.Location) { m.service.zone = loc }

// DayIn is the calendar day of now in loc, at midnight UTC (how days are kept).
func DayIn(now time.Time, loc *time.Location) time.Time {
	if loc == nil {
		loc = time.UTC
	}
	y, m, d := now.In(loc).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// today is the agency's date now.
func (s *Service) today() time.Time { return DayIn(time.Now(), s.zone) }

// mayRecord checks what is asked of a call before it is saved: the caller's
// role, the salary, and what only a note can keep.
func (in Screening) mayRecord(p authz.Principal) error {
	noted, transcript := in.Notes != "" || in.Kind == CallUpdate, in.Transcript != "" // an update call always leaves its note
	switch {
	case in.Salary != nil && !p.Can(api.PermissionCandidatesCompensationUpdate):
		return apperr.New(api.ErrorCodeFORBIDDEN, "Your role may not change salary details.")
	case in.Salary != nil && in.Kind == CallUpdate && !canSeeSalary(p): // what is given goes over what the profile has
		return apperr.New(api.ErrorCodeFORBIDDEN, "Your role may not see salary details, so it may not change them on an update call.")
	case (noted || transcript) && !p.Can(api.PermissionNotesCreate):
		return apperr.New(api.ErrorCodeFORBIDDEN, "Your role may not write notes.")
	case transcript && (!p.Can(api.PermissionNotesSensitiveRead) || !p.Can(api.PermissionCandidatesCompensationRead)):
		return apperr.New(api.ErrorCodeFORBIDDEN,
			"Your role may not keep the whole call: it is a sensitive note with the salary talk in it (it needs notes.sensitive:read and candidates.compensation:read).")
	}
	if in.Salary != nil {
		if err := ValidateCompensation(in.Salary.Current, in.Salary.Expected).Err(); err != nil {
			return err
		}
	}
	var errs apperr.FieldErrors
	if !noted && in.Outcome != "" { // kept on the call's note
		errs.Add("outcome", "is kept on the call's note: write the notes too")
	}
	if !noted && len(in.Reminders) > 0 {
		errs.Add("reminders", "remind you of the call's note: write the notes too")
	}
	return errs.Err()
}

// RecordScreening saves a screening or update call in one transaction: the
// profile fields asked, the salary, and the notes; once under its save key,
// however often it is sent.
func (s *Service) RecordScreening(ctx context.Context, p authz.Principal, id string, in Screening) (ScreeningResult, error) {
	sent := screeningPrint(id, in)
	in.Notes, in.Transcript = strings.TrimSpace(in.Notes), strings.TrimSpace(in.Transcript)
	if in.Kind == CallUpdate {
		if err := notOnAnUpdateCall(in).Err(); err != nil {
			return ScreeningResult{}, err
		}
		in = in.saidOnly()
	} else {
		in.Kind = CallScreening
	}
	if err := in.mayRecord(p); err != nil {
		return ScreeningResult{}, err
	}
	calledOn, calledBy := s.today(), p.UserID
	if in.CalledOn != nil {
		calledOn = *in.CalledOn
	}
	if in.CalledBy != nil {
		calledBy = *in.CalledBy
	}
	if calledOn.After(s.today().AddDate(0, 0, 1)) { // a day's grace for someone ahead of the agency's time zone
		var errs apperr.FieldErrors
		errs.Add("calledOn", "cannot be in the future")
		return ScreeningResult{}, errs.Err()
	}
	if in.Transcript != "" && s.notes != nil {
		in.forSummary = s.notes.CallForSummary(in.Transcript)
	}
	var out ScreeningResult
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if saved, err := s.screenedAlready(ctx, tx, p, in, sent); err != nil {
			return err
		} else if saved != nil { // sent again: the call kept the first time
			out = *saved
			return nil
		}
		q := store.New(tx)
		names, err := s.users.UserNames(ctx, tx, []string{calledBy})
		if err != nil {
			return err
		}
		byName, known := names[calledBy]
		if !known {
			var errs apperr.FieldErrors
			errs.Add("calledBy", "is not one of your users")
			return errs.Err()
		}
		notice := notSaid
		change := func(before Profile) Profile {
			after := in.Patch.Apply(before)
			out.SourceKept = in.Source != nil && before.Source != nil
			if in.Source != nil && before.Source == nil {
				after.Source = in.Source
			}
			if in.Patch.NoticePeriod.Set {
				notice = saidNew
				if b, a := before.NoticePeriod, after.NoticePeriod; b != nil && a != nil && *b == *a {
					notice = saidAsIs
				}
			}
			return after
		}
		// A call that changes nothing in the profile (only notes or salary)
		// leaves it alone, even if someone else changed it meanwhile.
		view, err := s.updateIn(ctx, tx, p, id, in.Version, change, true)
		if err != nil {
			return err
		}
		given := in.Salary // what is written; an update call's, over what the profile has
		if in.Kind == CallUpdate {
			given = given.over(view.Compensation)
		}
		latest, err := q.LatestSalaryCall(ctx, id)
		if err != nil {
			return err
		}
		var latestOn *time.Time
		if latest.Valid {
			latestOn = &latest.Time
		}
		recorded, salary := given != nil && SalaryFollows(calledOn, latestOn), notSaid
		switch {
		case in.Salary == nil:
		case given == nil:
			salary = saidAsIs
		case recorded:
			salary = saidNew
		default:
			salary = saidBefore
		}
		out.SalaryApplied = salary == saidNew || salary == saidAsIs
		if recorded {
			comp, err := setCompensationIn(ctx, tx, id, given.ExpectedVersion, given.Current, given.Expected, given.SalaryNotes)
			if err != nil {
				return err
			}
			if !view.CompensationRestricted {
				view.Compensation = &comp
			}
		}
		if in.Kind == CallUpdate && in.Notes == "" {
			if in.Notes = updateCallNote(notice, salary, in.Transcript != ""); in.Notes == "" {
				var errs apperr.FieldErrors
				errs.Add("notes", "write what was said on the call, or change the notice period or the salary")
				return errs.Err()
			}
		}
		header := ""
		if calledBy != p.UserID || !calledOn.Equal(s.today()) {
			// Who made the call and when, when that is not the note's own author and day.
			header = "Call on " + calledOn.Format("2 Jan 2006") + " by " + byName + "\n\n"
		}
		if err := s.noteCall(ctx, tx, p, id, header, in, &out); err != nil {
			return err
		}
		out.View = view
		if !recorded || in.Kind == CallUpdate { // the salary it sends back is not (all) what they just typed in
			if err := s.pageShown(ctx, tx, view); err != nil {
				return err
			}
		}
		row, err := q.InsertScreeningCall(ctx, store.InsertScreeningCallParams{
			CandidateID: id, Kind: in.Kind, CalledOn: pgtype.Date{Time: calledOn, Valid: true}, CalledBy: calledBy, NoteID: out.NoteID, TranscriptNoteID: out.TranscriptNoteID, SalaryRecorded: recorded,
			SaveKey: nonEmpty(in.SaveKey), SavePrint: nonEmpty(sent),
		})
		if err != nil {
			return err
		}
		out.Call = callFromRow(row, &byName)
		if given != nil { // an update call that changed no salary has none of its own
			if err := saveCallSalary(ctx, tx, p, &out.Call, view.Compensation, in.Salary); err != nil {
				return err
			}
		}
		// What was recorded, never the values (salary stays out of the log).
		changes := map[string]any{"salary": recorded, "salarySentButOlder": salary == saidBefore,
			"note": out.NoteID != nil, "transcript": out.TranscriptNoteID != nil, "calledOn": calledOn.Format(time.DateOnly), "calledBy": calledBy,
			"outcome": in.Outcome != ""}
		action := "candidate.screened"
		if in.Kind == CallUpdate {
			action, changes["noticePeriod"] = "candidate.update_call_recorded", notice == saidNew
		}
		return audit.Record(ctx, tx, audit.Entry{Action: action, EntityType: "candidate", EntityID: id, Changes: changes})
	})
	return out, err
}

// noteCall writes a call's notes: what was said, and the whole call as
// recorded beside it; header starts both.
func (s *Service) noteCall(ctx context.Context, tx pgx.Tx, p authz.Principal, id, header string, in Screening, out *ScreeningResult) error {
	if in.Notes == "" && in.Transcript == "" {
		return nil
	}
	if s.notes == nil {
		return apperr.New(api.ErrorCodeINTERNAL, "notes are not available")
	}
	if in.Notes != "" {
		noteID, err := s.notes.AddNote(ctx, tx, p, "candidate", id, in.Kind, header+in.Notes, in.Sensitive, in.Outcome, in.Reminders)
		if err != nil {
			return err
		}
		out.NoteID = &noteID
	}
	if in.Transcript != "" { // the whole call, beside its notes (sensitive: salary talk is in it)
		noteID, err := s.notes.AddCall(ctx, tx, p, "candidate", id, header+in.Transcript, in.forSummary)
		if err != nil {
			return err
		}
		out.TranscriptNoteID = &noteID
	}
	return nil
}

// ScreeningCalls lists a candidate's screening calls, and their update calls
// too when asked for, latest first.
func (s *Service) ScreeningCalls(ctx context.Context, p authz.Principal, id string, updateCalls bool) ([]ScreeningCall, error) {
	var out []ScreeningCall
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, err := q.GetCandidate(ctx, id); database.IsNoRows(err) { // as their role may see candidates
			return apperr.NotFound("candidate")
		} else if err != nil {
			return err
		}
		rows, err := q.ListScreeningCalls(ctx, store.ListScreeningCallsParams{CandidateID: id, UpdateCalls: updateCalls})
		if err != nil {
			return err
		}
		ids := make([]string, len(rows))
		for i, r := range rows {
			ids[i] = r.CalledBy
		}
		names, err := s.users.UserNames(ctx, tx, ids)
		if err != nil {
			return err
		}
		out = make([]ScreeningCall, len(rows))
		for i, r := range rows {
			var name *string
			if n, ok := names[r.CalledBy]; ok {
				name = &n
			}
			out[i] = callFromRow(r, name)
		}
		if err := loadCallSalaries(ctx, tx, out); err != nil {
			return err
		}
		for _, c := range out {
			if c.SalarySnapshot != nil { // a salary is shown: counted once for the list
				return salaryview.In(ctx, tx, s.salaryViews, salaryview.Screening, id)
			}
		}
		return nil
	})
	return out, err
}

func callFromRow(r store.ScreeningCall, name *string) ScreeningCall {
	return ScreeningCall{ID: r.ID, Kind: r.Kind, CalledBy: r.CalledBy, CalledByName: name, CalledOn: r.CalledOn.Time, NoteID: r.NoteID,
		TranscriptNoteID: r.TranscriptNoteID, SalaryRecorded: r.SalaryRecorded, CreatedAt: r.CreatedAt}
}

// ListScreeningCalls handles GET /v1/candidates/{candidateId}/screening-calls.
func (h *HTTP) ListScreeningCalls(ctx context.Context, req api.ListScreeningCallsRequestObject) (api.ListScreeningCallsResponseObject, error) {
	calls, err := h.svc.ScreeningCalls(ctx, authz.MustFromContext(ctx), req.CandidateId, deref(req.Params.IncludeUpdateCalls))
	if err != nil {
		return nil, err
	}
	out := api.ListScreeningCalls200JSONResponse{Items: make([]api.ScreeningCallSummary, len(calls))}
	for i, c := range calls {
		out.Items[i] = callToAPI(c)
	}
	return out, nil
}

func callToAPI(c ScreeningCall) api.ScreeningCallSummary {
	return api.ScreeningCallSummary{Id: c.ID, Kind: api.CandidateCallKind(c.Kind), CalledOn: openapi_types.Date{Time: c.CalledOn}, CalledBy: c.CalledBy, CalledByName: orNull(c.CalledByName),
		NoteId: orNull(c.NoteID), TranscriptNoteId: orNull(c.TranscriptNoteID), SalaryRecorded: c.SalaryRecorded, CreatedAt: c.CreatedAt,
		SalarySnapshot: c.SalarySnapshot}
}

// RecordScreeningCall handles POST /v1/candidates/{candidateId}/screening-calls.
func (h *HTTP) RecordScreeningCall(ctx context.Context, req api.RecordScreeningCallRequestObject) (api.RecordScreeningCallResponseObject, error) {
	b := req.Body
	in := Screening{
		SaveKey: deref(b.SaveKey), Version: b.Version, Notes: deref(b.Notes), Sensitive: deref(b.Sensitive), Transcript: deref(b.Transcript), Source: b.Source, CalledBy: b.CalledBy,
		Patch: ProfilePatch{
			IndustrySelections: choicesFromAPI(b.IndustrySelections),
			Nationality:        change(b.Nationality, identity[string]),
			WorkAuthorization:  Change[*WorkAuthorization]{Set: b.WorkAuthorization.IsSpecified(), Value: workAuthorizationFromAPI(b.WorkAuthorization)},
			NoticePeriod:       Change[*NoticePeriod]{Set: b.NoticePeriod.IsSpecified(), Value: noticePeriodFromAPI(b.NoticePeriod)},
			Availability:       change(b.Availability, func(a api.CandidateAvailability) string { return string(a) }),
		},
	}
	if c := b.Compensation; c != nil {
		in.Salary = &SalaryInput{ExpectedVersion: c.ExpectedVersion, SalaryNotes: change(c.SalaryNotes, identity[string])}
		in.Salary.Current, in.Salary.Expected = salaryFromAPI(*c)
	}
	if b.Kind != nil {
		in.Kind = string(*b.Kind)
	}
	if b.CalledOn != nil {
		d := b.CalledOn.Time
		in.CalledOn = &d
	}
	if b.Outcome != nil {
		in.Outcome = string(*b.Outcome)
	}
	if b.Reminders != nil {
		for _, day := range *b.Reminders {
			in.Reminders = append(in.Reminders, day.Time)
		}
	}
	res, err := h.svc.RecordScreening(ctx, authz.MustFromContext(ctx), req.CandidateId, in)
	if err != nil {
		return nil, err
	}
	out := api.RecordScreeningCall200JSONResponse{Candidate: candidateToAPI(res.View), SourceKept: res.SourceKept, NoteId: orNull(res.NoteID),
		TranscriptNoteId: orNull(res.TranscriptNoteID),
		SalaryApplied:    res.SalaryApplied, Call: callToAPI(res.Call)}
	return out, nil
}
