package cvformats

// Telling the Word-like editor (ONLYOFFICE Docs) what changed in HyPlug while
// a CV is open in it, through its command service.

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// officeCommandPath is the editor's command service (inside the server's
// network; the site does not pass it on: deploy/Caddyfile).
const officeCommandPath = "/coauthoring/CommandService.ashx"

// retitle tells the editor a CV's new name while it is open in it (the
// "meta" command), so the editor's own title says it too. The rename is
// saved already: a call that fails is logged, not an error.
func (s *Service) retitle(ctx context.Context, documentID, docKey, title string) {
	command := map[string]any{"c": "meta", "key": docKey, "meta": map[string]any{"title": title}}
	token, err := signConfig(s.office.cfg.JWTSecret, command, s.office.now())
	if err != nil {
		logx.From(ctx).Warn("the editor was not told the CV's new name", "document_id", documentID, "error", err)
		return
	}
	body, err := json.Marshal(map[string]any{"c": "meta", "key": docKey, "meta": command["meta"], "token": token})
	if err != nil {
		return
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.office.cfg.URL+officeCommandPath, bytes.NewReader(body))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := s.office.client.Do(req)
	if err != nil {
		logx.From(ctx).Warn("the editor was not told the CV's new name", "document_id", documentID, "error", "the editor could not be reached")
		return
	}
	defer func() { _ = res.Body.Close() }()
	var answer struct {
		Error int `json:"error"` // 0 done; 1 the editor has it open no more
	}
	data, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	if res.StatusCode != http.StatusOK || json.Unmarshal(data, &answer) != nil || (answer.Error != 0 && answer.Error != 1) {
		logx.From(ctx).Warn("the editor was not told the CV's new name", "document_id", documentID, "status", res.StatusCode, "editor_error", answer.Error)
	}
}
