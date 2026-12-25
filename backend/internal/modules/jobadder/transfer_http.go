package jobadder

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"strings"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetJobadderTransfer handles GET /v1/jobadder/transfer.
func (h *HTTP) GetJobadderTransfer(ctx context.Context, _ api.GetJobadderTransferRequestObject) (api.GetJobadderTransferResponseObject, error) {
	t, err := h.svc.Transfer(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.GetJobadderTransfer200JSONResponse{Enabled: t.Enabled, Address: t.Address, Codes: make([]api.JobadderTransferCode, len(t.Codes)),
		Parts: t.Parts, PartsBytes: t.Bytes, Manifests: t.Manifests, NewestExport: orNull(t.Newest), FreeBytes: t.Free,
		Holding: t.Holding, Runs: make([]api.JobadderTransferRun, len(t.Runs))}
	for i, c := range t.Codes {
		name := t.MakerNames[c.CreatedBy]
		out.Codes[i] = codeToAPI(c, &name)
	}
	for i, r := range t.Runs {
		out.Runs[i] = runToAPI(r)
	}
	return out, nil
}

// DeleteJobadderTransferFiles handles DELETE /v1/jobadder/transfer.
func (h *HTTP) DeleteJobadderTransferFiles(ctx context.Context, _ api.DeleteJobadderTransferFilesRequestObject) (api.DeleteJobadderTransferFilesResponseObject, error) {
	if err := h.svc.DeleteTransferFiles(ctx, authz.MustFromContext(ctx)); err != nil {
		return nil, err
	}
	return api.DeleteJobadderTransferFiles204Response{}, nil
}

// CreateJobadderTransferCode handles POST /v1/jobadder/transfer/codes.
func (h *HTTP) CreateJobadderTransferCode(ctx context.Context, _ api.CreateJobadderTransferCodeRequestObject) (api.CreateJobadderTransferCodeResponseObject, error) {
	p := authz.MustFromContext(ctx)
	code, row, err := h.svc.CreateTransferCode(ctx, p)
	if err != nil {
		return nil, err
	}
	return api.CreateJobadderTransferCode201JSONResponse{Code: code, Item: codeToAPI(row, &p.Name)}, nil
}

// RevokeJobadderTransferCode handles DELETE /v1/jobadder/transfer/codes/{codeId}.
func (h *HTTP) RevokeJobadderTransferCode(ctx context.Context, req api.RevokeJobadderTransferCodeRequestObject) (api.RevokeJobadderTransferCodeResponseObject, error) {
	if err := h.svc.RevokeTransferCode(ctx, authz.MustFromContext(ctx), req.CodeId); err != nil {
		return nil, err
	}
	return api.RevokeJobadderTransferCode204Response{}, nil
}

// StartJobadderTransferRun handles POST /v1/jobadder/transfer/runs.
func (h *HTTP) StartJobadderTransferRun(ctx context.Context, req api.StartJobadderTransferRunRequestObject) (api.StartJobadderTransferRunResponseObject, error) {
	in := RunIn{Action: string(req.Body.Action)}
	if req.Body.Buckets != nil {
		if in.Action != "release" {
			var fields apperr.FieldErrors
			fields.Add("buckets", "only a release takes buckets")
			return nil, fields.Err()
		}
		for _, b := range *req.Body.Buckets {
			in.Buckets = append(in.Buckets, string(b))
		}
	}
	if c := req.Body.Chosen; c != nil {
		var fields apperr.FieldErrors
		if in.Action != "release" || len(in.Buckets) > 0 {
			fields.Add("chosen", "only a release takes chosen, and without buckets")
			return nil, fields.Err()
		}
		chosen := chosenFromAPI(api.JobadderWaitingChosen{Entity: c.Entity, Ids: c.Ids, Match: c.Match})
		in.Chosen, in.WithAll = &chosen, c.WithAll != nil && *c.WithAll
	}
	run, err := h.svc.StartRun(ctx, authz.MustFromContext(ctx), in)
	if err != nil {
		return nil, err
	}
	return api.StartJobadderTransferRun202JSONResponse(runToAPI(run)), nil
}

// GetJobadderTransferSession handles GET /v1/jobadder/transfer/session.
func (h *HTTP) GetJobadderTransferSession(ctx context.Context, _ api.GetJobadderTransferSessionRequestObject) (api.GetJobadderTransferSessionResponseObject, error) {
	s, err := h.svc.Session(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.GetJobadderTransferSession200JSONResponse{ChunkBytes: s.ChunkBytes, FreeBytes: s.Free,
		Files: make([]api.JobadderTransferFile, len(s.Files)), Run: nullable.NewNullNullable[api.JobadderTransferRun]()}
	for i, f := range s.Files {
		out.Files[i] = fileToAPI(f)
	}
	if s.Run != nil {
		out.Run = nullable.NewNullableWithValue(runToAPI(*s.Run))
	}
	return out, nil
}

// UploadJobadderTransferPiece handles POST /v1/jobadder/transfer/uploads
// (multipart: kind, digest, size, offset, first, last, files, then chunk).
func (h *HTTP) UploadJobadderTransferPiece(ctx context.Context, req api.UploadJobadderTransferPieceRequestObject) (api.UploadJobadderTransferPieceResponseObject, error) {
	var in PieceIn
	var fields apperr.FieldErrors
	limit := ChunkBytes(h.svc.deps.MaxUploadBytes)
	numbers := map[string]*int64{"size": &in.Size, "offset": &in.Offset, "first": &in.First, "last": &in.Last, "files": &in.Files}
	for {
		part, err := req.Body.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, apperr.New(api.ErrorCodeVALIDATIONFAILED, "The upload could not be read; send the piece again.").WithCause(err)
		}
		name := part.FormName()
		if name == "chunk" {
			if in.Chunk, err = io.ReadAll(io.LimitReader(part, limit+1)); err != nil {
				return nil, apperr.New(api.ErrorCodeVALIDATIONFAILED, "The upload could not be read; send the piece again.").WithCause(err)
			}
			continue
		}
		raw, err := io.ReadAll(io.LimitReader(part, 80))
		if err != nil {
			return nil, apperr.New(api.ErrorCodeVALIDATIONFAILED, "The upload could not be read; send the piece again.").WithCause(err)
		}
		value := strings.TrimSpace(string(raw))
		switch {
		case name == "kind":
			in.Kind = value
		case name == "digest":
			in.Digest = value
		case numbers[name] != nil:
			n, err := strconv.ParseInt(value, 10, 64)
			if err != nil {
				fields.Add(name, "must be a whole number")
			}
			*numbers[name] = n
		default:
			fields.Add(name, "unexpected field; send kind, digest, size, offset, first, last, files and chunk")
		}
	}
	if err := fields.Err(); err != nil {
		return nil, err
	}
	f, err := h.svc.UploadPiece(ctx, authz.MustFromContext(ctx), in)
	if err != nil {
		return nil, err
	}
	return api.UploadJobadderTransferPiece200JSONResponse(fileToAPI(f)), nil
}

// StartJobadderTransferImport handles POST /v1/jobadder/transfer/imports.
func (h *HTTP) StartJobadderTransferImport(ctx context.Context, req api.StartJobadderTransferImportRequestObject) (api.StartJobadderTransferImportResponseObject, error) {
	run, err := h.svc.StartImport(ctx, authz.MustFromContext(ctx), req.Body.Manifest)
	if err != nil {
		return nil, err
	}
	return api.StartJobadderTransferImport202JSONResponse(runToAPI(run)), nil
}

func codeToAPI(c store.JobadderTransferCode, maker *string) api.JobadderTransferCode {
	if maker != nil && *maker == "" {
		maker = nil
	}
	return api.JobadderTransferCode{Id: c.ID, Prefix: c.Prefix, CreatedAt: c.CreatedAt, CreatedByName: orNull(maker),
		ExpiresAt: c.ExpiresAt, LastUsedAt: orNull(c.LastUsedAt)}
}

func fileToAPI(f store.JobadderTransferFile) api.JobadderTransferFile {
	return api.JobadderTransferFile{Kind: api.JobadderTransferFileKind(f.Kind), Digest: f.Digest, Size: f.Size,
		Received: f.Received, Complete: f.CompletedAt != nil}
}

func runToAPI(r store.JobadderTransferRun) api.JobadderTransferRun {
	out := api.JobadderTransferRun{Id: r.ID, Action: api.JobadderTransferAction(r.Action), Status: api.JobadderTransferRunStatus(r.Status),
		Progress: r.Progress, Summary: map[string]any{}, Error: orNull(r.Error), CreatedAt: r.CreatedAt,
		StartedAt: orNull(r.StartedAt), FinishedAt: orNull(r.FinishedAt)}
	out.Chosen = nullable.NewNullNullable[int]()
	if len(r.Summary) > 0 {
		_ = json.Unmarshal(r.Summary, &out.Summary) // written by this module: always an object
	}
	if len(r.Buckets) > 0 {
		buckets := make([]api.JobadderContactBucket, len(r.Buckets))
		for i, b := range r.Buckets {
			buckets[i] = api.JobadderContactBucket(b)
		}
		out.Buckets = &buckets
	}
	if r.Chosen != nil {
		out.Chosen = nullable.NewNullableWithValue(int(*r.Chosen))
	}
	return out
}
