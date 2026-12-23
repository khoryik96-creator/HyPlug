package candidates

// A screening call saved once, however often it is sent (1.253.18): its form
// names the call (Screening.SaveKey), so a save sent again because its answer
// never came, or the page was reloaded meanwhile, is answered with the call
// kept the first time. One sent again with something changed since is
// refused (CALL_SAVED_ALREADY): no second call, and no change dropped unseen.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/saveonce"
)

// screeningPrint says what was said on the call, to tell a change since (""
// for one with no save key). The profile and the salary are compared with
// what they are now instead: a form brought back after a reload no longer
// sends what the first try already changed. A screening call's says no kind,
// as before there were others: one saved then is known when sent again.
func screeningPrint(id string, in Screening) string {
	if in.SaveKey == "" {
		return ""
	}
	said := []any{id, in.Notes, in.Sensitive, in.Transcript, in.Outcome, in.Reminders, in.CalledOn, in.CalledBy}
	if in.Kind == CallUpdate {
		said = append(said, in.Kind)
	}
	return saveonce.Print(said...)
}

// screenedAlready is the call this person kept under the save key, with the
// candidate as they are now; nil when there is none yet. Another try at the
// same moment waits for this one.
func (s *Service) screenedAlready(ctx context.Context, tx pgx.Tx, p authz.Principal, in Screening, print string) (*ScreeningResult, error) {
	if in.SaveKey == "" {
		return nil, nil //nolint:nilnil // not named: saved as it always was
	}
	q := store.New(tx)
	if err := q.TakeScreeningSaveKey(ctx, in.SaveKey); err != nil {
		return nil, err
	}
	call, err := q.ScreeningCallSavedUnder(ctx, in.SaveKey)
	if database.IsNoRows(err) {
		if in.Kind == CallUpdate && s.notes != nil { // kept as a note alone, by a page from before 1.257.0
			if noted, err := s.notes.SavedUnder(ctx, tx, in.SaveKey); err != nil {
				return nil, err
			} else if noted {
				return nil, saveonce.Changed()
			}
		}
		return nil, nil //nolint:nilnil // the first try
	}
	if err != nil {
		return nil, err
	}
	row, err := q.GetCandidate(ctx, call.CandidateID)
	if database.IsNoRows(err) {
		return nil, apperr.NotFound("candidate")
	}
	if err != nil {
		return nil, err
	}
	names, err := s.users.UserNames(ctx, tx, []string{call.CalledBy})
	if err != nil {
		return nil, err
	}
	calls := []ScreeningCall{callFromRow(call, nil)}
	if name, ok := names[call.CalledBy]; ok {
		calls[0].CalledByName = &name
	}
	if err := loadCallSalaries(ctx, tx, calls); err != nil {
		return nil, err
	}
	view, err := s.loadView(ctx, tx, s.users, p, fromRow(row))
	if err != nil {
		return nil, err
	}
	kept, salaryApplied := calls[0].SalarySnapshot, call.SalaryRecorded
	salaryAsKept := in.Salary == nil || !p.Can(api.PermissionCandidatesCompensationRead)
	switch {
	case salaryAsKept:
	case in.Kind == CallUpdate:
		salaryAsKept = saidAgain(kept, view.Compensation, *in.Salary)
		salaryApplied = salaryApplied || kept == nil // it was the profile's already
	default:
		salaryAsKept = sameSalary(kept, *in.Salary)
	}
	before := fromRow(row).Profile
	changed := in.Patch.Apply(before)
	after, errs := NormalizeProfile(changed, s.phoneRegion)
	profileAsNow := altersNothing(before, changed) || len(errs) == 0 && len(audit.Diff(profileFields(before), profileFields(after))) == 0
	if deref(call.SavePrint) != print || !profileAsNow || !salaryAsKept {
		return nil, saveonce.Changed()
	}
	out := ScreeningResult{View: view, NoteID: call.NoteID, TranscriptNoteID: call.TranscriptNoteID, SalaryApplied: salaryApplied, Call: calls[0],
		SourceKept: in.Source != nil && deref(before.Source) != *in.Source}
	return &out, s.pageShown(ctx, tx, view)
}

// sameSalary reports whether a salary sent again is the one kept with the
// call (amounts as numbers: "9000" is kept as "9000.00").
func sameSalary(kept *api.ScreeningSalarySnapshot, sent SalaryInput) bool {
	if kept == nil {
		return false
	}
	k := fromSnapshot(*kept)
	return sameAmount(k.Current, sent.Current) && sameRange(k.Expected, sent.Expected) &&
		(!sent.SalaryNotes.Set || deref(k.SalaryNotes) == deref(sent.SalaryNotes.Value))
}

func fromSnapshot(s api.ScreeningSalarySnapshot) Compensation {
	current, expected := salaryFromAPI(api.CompensationUpdate{CurrentSalary: s.CurrentSalary, ExpectedSalary: s.ExpectedSalary})
	return Compensation{Current: current, Expected: expected, SalaryNotes: valueOrNil(s.SalaryNotes)}
}

func sameAmount(a, b *SalaryAmount) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return sameCents(a.Amount, b.Amount) && a.Currency == b.Currency && a.Period == b.Period && deref(a.Description) == deref(b.Description)
}

func sameRange(a, b *SalaryRange) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return sameCents(a.Min, b.Min) && sameCents(deref(a.Max), deref(b.Max)) && a.Currency == b.Currency && a.Period == b.Period &&
		deref(a.Description) == deref(b.Description)
}

func sameCents(a, b string) bool {
	x, okA := Cents(a)
	y, okB := Cents(b)
	return okA == okB && x == y
}
