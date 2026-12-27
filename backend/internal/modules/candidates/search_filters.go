package candidates

// The filters of an advanced search, as its query takes them, and how many
// candidates some of them find (the numbers on the list's views, 1.288.0).

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/listfilter"
)

// narrowed is a search's filters: everything but its words and its order.
func (s *Service) narrowed(ctx context.Context, tx pgx.Tx, p authz.Principal, f SearchFilter) (store.SearchCandidatesParams, error) {
	in := store.SearchCandidatesParams{
		IndustryCandidateIds: []string{},
		Availability:         orEmpty(f.Availability), WaKinds: orEmpty(f.WorkKinds), Nationality: orEmpty(f.Nationality),
		Residence: orEmpty(f.Residence), Sources: orEmpty(f.Sources), Industries: orEmpty(f.Industries),
		Skills: orEmpty(f.Skills), AllSkills: f.AllSkills, Tags: orEmpty(f.Tags), Location: f.Location,
		Specializations: orEmpty(f.Specializations), Certifications: orEmpty(f.Certifications),
		NoticeMaxDays: int32Ptr(f.NoticeMaxDays), UpdatedWithinDays: int32Ptr(f.UpdatedWithinDays),
		SalaryMax: f.SalaryMax, SalaryCurrency: f.SalaryCurrency, Owners: f.Owners.Owners(), NoOwner: f.Owners.None,
	}
	if f.SalaryMax != nil && !canSeeSalary(p) {
		return in, apperr.Validation(apperr.FieldErrors{{Field: "expectedSalaryMax", Message: "needs a role that may see salaries"}})
	}
	var err error
	if len(f.Industries) > 0 && s.industries != nil {
		if in.IndustryCandidateIds, err = s.industries.CandidateIDsIn(ctx, tx, f.Industries); err != nil {
			return in, err
		}
	}
	folder, err := s.folderItems.IDs(ctx, tx, p, f.Folder)
	if err != nil {
		return in, err
	}
	onJob, err := s.onJob.IDs(ctx, tx, p, f.OnJob)
	if err != nil {
		return in, err
	}
	in.InIds = listfilter.Both(folder, onJob)
	in.NotIds, err = s.touched.Within(ctx, tx, p, f.QuietDays)
	return in, err
}

// counts says whether a search is one whose finds are counted: by filters
// alone. One by words, by meaning or for a role takes its time (and shows a
// page of the best); one by salary tells about each one found.
func (f SearchFilter) counts() bool {
	return f.Query == nil && f.Boolean == nil && f.Meaning == nil && f.Role == nil && !f.FindRole && f.SalaryMax == nil
}

// Counts returns how many candidates each search finds, in their order; nil
// for one that is not counted.
func (s *Service) Counts(ctx context.Context, p authz.Principal, searches []SearchFilter) ([]*int, error) {
	out := make([]*int, len(searches))
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		for i, f := range searches {
			if !f.counts() {
				continue
			}
			var err error
			if out[i], err = listfilter.Counted(s.found(ctx, tx, p, f)); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

func (s *Service) found(ctx context.Context, tx pgx.Tx, p authz.Principal, f SearchFilter) (int32, error) {
	in, err := s.narrowed(ctx, tx, p, f)
	if err != nil {
		return 0, err
	}
	return store.New(tx).CountFound(ctx, store.CountFoundParams{
		IndustryCandidateIds: in.IndustryCandidateIds, Availability: in.Availability, WaKinds: in.WaKinds, Nationality: in.Nationality,
		Residence: in.Residence, Sources: in.Sources, Industries: in.Industries, Skills: in.Skills, AllSkills: in.AllSkills, Tags: in.Tags,
		Specializations: in.Specializations, Certifications: in.Certifications, Location: in.Location, NoticeMaxDays: in.NoticeMaxDays,
		Owners: in.Owners, NoOwner: in.NoOwner, InIds: in.InIds, NotIds: in.NotIds, UpdatedWithinDays: in.UpdatedWithinDays,
	})
}

// CountCandidates handles POST /v1/candidates/counts.
func (h *HTTP) CountCandidates(ctx context.Context, req api.CountCandidatesRequestObject) (api.CountCandidatesResponseObject, error) {
	p := authz.MustFromContext(ctx)
	searches := make([]SearchFilter, len(req.Body.Searches))
	for i, b := range req.Body.Searches {
		searches[i] = FilterOf(b, p)
	}
	counts, err := h.svc.Counts(ctx, p, searches)
	if err != nil {
		return nil, err
	}
	return api.CountCandidates200JSONResponse{Counts: apiconv.EachOrNull(counts)}, nil
}
