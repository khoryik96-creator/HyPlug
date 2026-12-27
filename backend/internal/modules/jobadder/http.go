package jobadder

import (
	"context"
	"mime"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the jobadder operations of the contract.
type HTTP struct{ svc *Service }

// SearchJobadderPeople handles GET /v1/jobadder/people.
func (h *HTTP) SearchJobadderPeople(ctx context.Context, req api.SearchJobadderPeopleRequestObject) (api.SearchJobadderPeopleResponseObject, error) {
	limit, after, q, show := 20, 0, "", ShowAll
	if req.Params.Limit != nil {
		limit = *req.Params.Limit
	}
	if req.Params.After != nil {
		after = *req.Params.After
	}
	if req.Params.Q != nil {
		q = *req.Params.Q
	}
	if req.Params.Show != nil {
		show = string(*req.Params.Show)
	}
	p := authz.MustFromContext(ctx)
	var found []Shown
	var next *int
	var err error
	if req.Params.CandidateId != nil {
		found, err = h.svc.RecordsOf(ctx, p, *req.Params.CandidateId)
	} else {
		found, next, err = h.svc.List(ctx, p, q, show, after, limit)
	}
	if err != nil {
		return nil, err
	}
	out := api.SearchJobadderPeople200JSONResponse{Items: make([]api.JobadderPersonFound, len(found)), More: next != nil, Next: orNull(next)}
	for i, f := range found {
		out.Items[i] = api.JobadderPersonFound{Id: f.ID, JobadderId: f.JobadderID, FullName: f.FullName, Email: orNull(f.Email),
			Phone: orNull(f.Phone), CurrentTitle: orNull(f.Title), CurrentEmployer: orNull(f.Employer), LastActiveAt: orNull(f.LastActive),
			InHyplug: matchToAPI(f.InHyPlug), AlsoInJobadder: f.Alike, JobadderName: f.JobAdderName, CandidateId: f.CandidateID}
	}
	return out, nil
}

func matchToAPI(m *Match) nullable.Nullable[api.JobadderMatch] {
	if m == nil {
		return nullable.NewNullNullable[api.JobadderMatch]()
	}
	return nullable.NewNullableWithValue(api.JobadderMatch{CandidateId: m.CandidateID, CandidateName: m.CandidateName,
		By: api.JobadderMatchBy(m.By), Possible: m.Possible})
}

// GetJobadderPerson handles GET /v1/jobadder/people/{personId}.
func (h *HTTP) GetJobadderPerson(ctx context.Context, req api.GetJobadderPersonRequestObject) (api.GetJobadderPersonResponseObject, error) {
	d, err := h.svc.Get(ctx, authz.MustFromContext(ctx), req.PersonId)
	if err != nil {
		return nil, err
	}
	r := d.Row
	person := Person{FirstName: r.FirstName, LastName: r.LastName}
	phone := r.Mobile
	if phone == nil {
		phone = r.Phone
	}
	out := api.JobadderPerson{Id: r.ID, JobadderId: r.JobadderID, FullName: person.FullName(r.JobadderID), Email: orNull(r.Email),
		Phone: orNull(phone), CurrentTitle: orNull(r.CurrentTitle), CurrentEmployer: orNull(r.CurrentEmployer),
		LastActiveAt: orNull(r.LastActiveAt), Fields: fieldsToAPI(d.Fields), Record: r.Record,
		CompensationRestricted: d.CompensationRestricted, NotesRestricted: d.NotesRestricted, FilesRestricted: d.FilesRestricted,
		Notes: make([]api.JobadderNote, len(d.Notes)), Files: make([]api.JobadderFile, len(d.Files)),
		CandidateId: orNull(r.CandidateID), BroughtAt: orNull(r.BroughtAt), ImportedAt: r.ImportedAt,
		Applications: make([]api.JobadderApplication, len(d.Applications)), ApplicationsRestricted: d.ApplicationsRestricted,
		InHyplug: matchToAPI(d.InHyPlug), AlsoInJobadder: make([]api.JobadderAlike, len(d.Alike))}
	for i, a := range d.Alike {
		out.AlsoInJobadder[i] = api.JobadderAlike{Id: a.ID, JobadderId: a.JobadderID, FullName: a.FullName, By: api.JobadderAlikeBy(a.By),
			CandidateId: orNull(a.CandidateID)}
	}
	if d.Compensation != nil {
		out.Compensation = nullable.NewNullableWithValue(fieldsToAPI(d.Compensation))
	} else {
		out.Compensation = nullable.NewNullNullable[[]api.JobadderField]()
	}
	for i, n := range d.Notes {
		out.Notes[i] = api.JobadderNote{Id: n.ID, JobadderId: n.JobadderID, Kind: orNull(n.Kind), Subject: orNull(n.Subject),
			Body: orNull(n.Body), Author: orNull(n.Author), NotedAt: orNull(n.NotedAt)}
	}
	for i, f := range d.Files {
		var meta []byte
		if f.Meta != nil {
			meta = []byte(*f.Meta)
		}
		out.Files[i] = api.JobadderFile{Id: f.ID, FileName: f.FileName, ContentType: f.ContentType, SizeBytes: f.SizeBytes,
			Kind: orNull(FileKind(meta)), NoteId: orNull(f.NoteID), ImportedAt: f.ImportedAt}
	}
	for i, r := range d.Applications {
		a := ReadApplication([]byte(r.Record))
		job := r.JobID
		if job != nil && !d.LiveJobs[*job] {
			job = nil
		}
		out.Applications[i] = api.JobadderApplication{Id: r.ID, JobadderId: r.JobadderID, JobTitle: orNull(a.JobTitle), Company: orNull(a.Company),
			JobReference: orNull(a.JobReference), Status: orNull(a.Status), Source: orNull(a.Source), AddedAt: orNull(a.AddedAt),
			UpdatedAt: orNull(a.UpdatedAt), JobId: orNull(job), OnJob: job != nil && d.OnJobs[*job]}
	}
	return api.GetJobadderPerson200JSONResponse(out), nil
}

// GetJobadderFile handles GET /v1/jobadder/people/{personId}/files/{fileId}.
func (h *HTTP) GetJobadderFile(ctx context.Context, req api.GetJobadderFileRequestObject) (api.GetJobadderFileResponseObject, error) {
	name, f, size, err := h.svc.File(ctx, authz.MustFromContext(ctx), req.PersonId, req.FileId)
	if err != nil {
		return nil, err
	}
	// mime encodes non-ASCII names (filename*=utf-8''...), and quotes the rest.
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": name})
	return api.GetJobadderFile200ApplicationoctetStreamResponse{
		Body: f, ContentLength: size, Headers: api.GetJobadderFile200ResponseHeaders{ContentDisposition: &disposition},
	}, nil
}

// BringJobadderPerson handles POST /v1/jobadder/people/{personId}/bring.
func (h *HTTP) BringJobadderPerson(ctx context.Context, req api.BringJobadderPersonRequestObject) (api.BringJobadderPersonResponseObject, error) {
	out, err := h.svc.Bring(ctx, authz.MustFromContext(ctx), req.PersonId)
	if err != nil {
		return nil, err
	}
	by := nullable.NewNullNullable[string]()
	if out.By != "" {
		by = nullable.NewNullableWithValue(out.By)
	}
	filled := out.Filled
	if filled == nil {
		filled = []string{}
	}
	return api.BringJobadderPerson200JSONResponse{CandidateId: out.CandidateID, Joined: out.Joined, By: by, Filled: filled,
		NotesAdded: out.NotesAdded, FilesAdded: out.FilesAdded, FilesLeft: out.FilesLeft, AlsoBrought: out.AlsoBrought,
		Applications: out.Applications}, nil
}

// StartJobadderBringBatch handles POST /v1/jobadder/bring-batches.
func (h *HTTP) StartJobadderBringBatch(ctx context.Context, req api.StartJobadderBringBatchRequestObject) (api.StartJobadderBringBatchResponseObject, error) {
	var ids []string
	if req.Body.PersonIds != nil {
		ids = *req.Body.PersonIds
	}
	var matching *Matching
	if m := req.Body.Matching; m != nil {
		matching = &Matching{Show: string(m.Show)}
		if m.Q != nil {
			matching.Q = *m.Q
		}
	}
	b, err := h.svc.StartBatch(ctx, authz.MustFromContext(ctx), ids, matching)
	if err != nil {
		return nil, err
	}
	return api.StartJobadderBringBatch202JSONResponse(batchToAPI(b)), nil
}

// GetJobadderBringBatch handles GET /v1/jobadder/bring-batches/{batchId}.
func (h *HTTP) GetJobadderBringBatch(ctx context.Context, req api.GetJobadderBringBatchRequestObject) (api.GetJobadderBringBatchResponseObject, error) {
	b, err := h.svc.GetBatch(ctx, authz.MustFromContext(ctx), req.BatchId)
	if err != nil {
		return nil, err
	}
	return api.GetJobadderBringBatch200JSONResponse(batchToAPI(b)), nil
}

func batchToAPI(b Batch) api.JobadderBringBatch {
	out := api.JobadderBringBatch{Id: b.ID, Status: api.JobadderBringBatchStatus(b.Status), Total: b.Total, Error: orNull(b.Error),
		Results: make([]api.JobadderBringResult, len(b.Results))}
	for i, r := range b.Results {
		out.Results[i] = api.JobadderBringResult{PersonId: r.PersonID, FullName: r.FullName, Outcome: api.JobadderBringResultOutcome(r.Outcome),
			CandidateId: orNull(r.CandidateID), Message: orNull(opt(r.Message))}
		switch r.Outcome {
		case "made":
			out.Made++
		case "joined":
			out.Joined++
		default:
			out.Refused++
		}
	}
	return out
}

func fieldsToAPI(fields []Field) []api.JobadderField {
	out := make([]api.JobadderField, len(fields))
	for i, f := range fields {
		path := f.Path
		if path == nil {
			path = []string{}
		}
		out[i] = api.JobadderField{Path: path, Value: f.Value}
	}
	return out
}

// orNull is a pointer as a nullable value.
func orNull[T any](v *T) nullable.Nullable[T] {
	if v == nil {
		return nullable.NewNullNullable[T]()
	}
	return nullable.NewNullableWithValue(*v)
}
