package cvformats

// Telling the Word-like editor (ONLYOFFICE Docs) what changed in HyPlug while
// a CV is open in it, through its command service.

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// officeCommandPath is the editor's command service (inside the server's
// network; the site does not pass it on: deploy/Caddyfile).
const officeCommandPath = "/coauthoring/CommandService.ashx"

// retitleTimeout bounds the call: the rename is saved already, and the
// person waits for it.
const retitleTimeout = 5 * time.Second

// retitle tells the editor a CV's new name while it is open in it (the
// "meta" command), so the editor's own title says it too. The rename is
// saved already: a call that fails is logged, not an error.
func (s *Service) retitle(ctx context.Context, documentID, docKey, title string) {
	failed := func(why string, args ...any) {
		logx.From(ctx).Warn("the editor was not told the CV's new name", append([]any{"document_id", documentID, "why", why}, args...)...)
	}
	meta := map[string]any{"title": title}
	token, err := signConfig(s.office.cfg.JWTSecret, map[string]any{"c": "meta", "key": docKey, "meta": meta}, s.office.now())
	if err != nil {
		failed("signing", "error", err)
		return
	}
	body, err := json.Marshal(map[string]any{"c": "meta", "key": docKey, "meta": meta, "token": token})
	if err != nil {
		failed("encoding", "error", err)
		return
	}
	ctx, cancel := context.WithTimeout(ctx, retitleTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.office.cfg.URL+officeCommandPath, bytes.NewReader(body))
	if err != nil {
		failed("the editor's address", "error", err)
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := s.office.client.Do(req)
	if err != nil {
		failed("the editor could not be reached")
		return
	}
	defer func() { _ = res.Body.Close() }()
	var answer struct {
		Error *int `json:"error"` // 0 done; 1 the editor has it open no more
	}
	data, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	switch {
	case res.StatusCode != http.StatusOK:
		failed("the editor's answer", "status", res.StatusCode)
	case json.Unmarshal(data, &answer) != nil || answer.Error == nil:
		failed("an answer that is not the editor's", "status", res.StatusCode)
	case *answer.Error != 0 && *answer.Error != 1:
		failed("the editor refused it", "editor_error", *answer.Error)
	}
}
