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
	limit := 20
	if req.Params.Limit != nil {
		limit = *req.Params.Limit
	}
	found, more, err := h.svc.Search(ctx, authz.MustFromContext(ctx), req.Params.Q, limit)
	if err != nil {
		return nil, err
	}
	out := api.SearchJobadderPeople200JSONResponse{Items: make([]api.JobadderPersonFound, len(found)), More: more}
	for i, f := range found {
		out.Items[i] = api.JobadderPersonFound{Id: f.ID, JobadderId: f.JobadderID, FullName: f.FullName, Email: orNull(f.Email),
			Phone: orNull(f.Phone), CurrentTitle: orNull(f.Title), CurrentEmployer: orNull(f.Employer), LastActiveAt: orNull(f.LastActive),
			JobadderName: f.JobAdderName, CandidateId: f.CandidateID}
	}
	return out, nil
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
		CandidateId: orNull(r.CandidateID), BroughtAt: orNull(r.BroughtAt), ImportedAt: r.ImportedAt}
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
		NotesAdded: out.NotesAdded, FilesAdded: out.FilesAdded, FilesLeft: out.FilesLeft}, nil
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
