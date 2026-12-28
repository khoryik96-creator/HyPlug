package dictations

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the dictations operations of the contract.
type HTTP struct{ svc *Service }

// CreateDictation handles POST /v1/dictations.
func (h *HTTP) CreateDictation(ctx context.Context, r api.CreateDictationRequestObject) (api.CreateDictationResponseObject, error) {
	sent := Recording{Wait: DefaultWait}
	var bad apperr.FieldErrors
	for {
		part, err := r.Body.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, readError(err)
		}
		switch part.FormName() {
		case "file":
			sent.Data, err = io.ReadAll(io.LimitReader(part, MaxBytes+1))
			if err != nil {
				return nil, readError(err)
			}
			if len(sent.Data) > MaxBytes {
				return nil, apperr.New(api.ErrorCodePAYLOADTOOLARGE, fmt.Sprintf("A recording can be at most %d MB: stop and start again for the next part.", MaxBytes>>20))
			}
		case "language":
			b, err := io.ReadAll(io.LimitReader(part, 16))
			if err != nil {
				return nil, readError(err)
			}
			sent.Language = string(b)
		case "waitSeconds":
			b, err := io.ReadAll(io.LimitReader(part, 16))
			if err != nil {
				return nil, readError(err)
			}
			n, err := strconv.Atoi(strings.TrimSpace(string(b)))
			if err != nil || n < MinWaitSeconds || n > MaxWaitSeconds {
				bad.Add("waitSeconds", fmt.Sprintf("must be a whole number of seconds from %d to %d", MinWaitSeconds, MaxWaitSeconds))
				continue
			}
			sent.Wait = time.Duration(n) * time.Second
		case "names":
			b, err := io.ReadAll(io.LimitReader(part, MaxNameLetters*utf8.UTFMax+1))
			if err != nil {
				return nil, readError(err)
			}
			sent.Names = append(sent.Names, string(b))
		case "keep":
			b, err := io.ReadAll(io.LimitReader(part, 8))
			if err != nil {
				return nil, readError(err)
			}
			v, err := strconv.ParseBool(strings.TrimSpace(string(b)))
			if err != nil {
				bad.Add("keep", "must be true or false")
				continue
			}
			sent.Keep = v
		default:
			bad.Add(part.FormName(), "unexpected field; send the file and, if not English, the language (and waitSeconds, how long you wait for the words; keep, for a part of a recorded call; names that may be said in it)")
		}
	}
	if len(sent.Data) == 0 {
		bad.Add("file", "is required and must not be empty")
	}
	if err := bad.Err(); err != nil {
		return nil, err
	}
	d, err := h.svc.Create(ctx, authz.MustFromContext(ctx), sent)
	if err != nil {
		return nil, err
	}
	return api.CreateDictation202JSONResponse(d), nil
}

// GetDictation handles GET /v1/dictations/{dictationId}.
func (h *HTTP) GetDictation(ctx context.Context, r api.GetDictationRequestObject) (api.GetDictationResponseObject, error) {
	d, err := h.svc.Get(ctx, authz.MustFromContext(ctx), r.DictationId)
	if err != nil {
		return nil, err
	}
	return api.GetDictation200JSONResponse(d), nil
}

// RetryDictation handles POST /v1/dictations/{dictationId}/retry.
func (h *HTTP) RetryDictation(ctx context.Context, r api.RetryDictationRequestObject) (api.RetryDictationResponseObject, error) {
	wait := DefaultWait
	var names []string
	if r.Body != nil && r.Body.Names != nil {
		names = *r.Body.Names
	}
	if r.Body != nil && r.Body.WaitSeconds != nil {
		n := *r.Body.WaitSeconds
		if n < MinWaitSeconds || n > MaxWaitSeconds {
			return nil, apperr.Validation(apperr.FieldErrors{{Field: "waitSeconds",
				Message: fmt.Sprintf("must be a whole number of seconds from %d to %d", MinWaitSeconds, MaxWaitSeconds)}})
		}
		wait = time.Duration(n) * time.Second
	}
	d, err := h.svc.Retry(ctx, authz.MustFromContext(ctx), r.DictationId, wait, names)
	if err != nil {
		return nil, err
	}
	return api.RetryDictation202JSONResponse(d), nil
}

func readError(err error) error {
	if _, ok := apperr.As(err); ok {
		return err
	}
	// Too-large bodies surface as *http.MaxBytesError, which WriteError maps
	// to 413; anything else is a malformed multipart body.
	if strings.Contains(err.Error(), "request body too large") {
		return err
	}
	return apperr.Validation(apperr.FieldErrors{{Field: "body", Message: "is not a valid multipart/form-data upload"}})
}

// SortDictatedNotes handles POST /v1/dictations/sorts.
func (h *HTTP) SortDictatedNotes(ctx context.Context, r api.SortDictatedNotesRequestObject) (api.SortDictatedNotesResponseObject, error) {
	sections := make([]Section, len(r.Body.Sections))
	for i, s := range r.Body.Sections {
		sections[i] = Section{Key: s.Key, Label: strings.TrimSpace(s.Label)}
		if s.Description != nil {
			sections[i].Description = strings.Join(strings.Fields(*s.Description), " ")
		}
	}
	kind := ""
	if r.Body.Kind != nil {
		kind = string(*r.Body.Kind)
	}
	out, err := h.svc.Sort(ctx, authz.MustFromContext(ctx), r.Body.Text, sections, kind)
	if err != nil {
		return nil, err
	}
	return api.SortDictatedNotes202JSONResponse(out), nil
}

// GetDictatedNotesSort handles GET /v1/dictations/sorts/{sortId}.
func (h *HTTP) GetDictatedNotesSort(ctx context.Context, r api.GetDictatedNotesSortRequestObject) (api.GetDictatedNotesSortResponseObject, error) {
	out, err := h.svc.GetSort(ctx, authz.MustFromContext(ctx), r.SortId)
	if err != nil {
		return nil, err
	}
	return api.GetDictatedNotesSort200JSONResponse(out), nil
}
