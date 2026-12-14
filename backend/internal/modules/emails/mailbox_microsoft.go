package emails

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/mail"
)

// graphMessage is msg as a Graph message (no attachments).
func graphMessage(msg mail.Message) map[string]any {
	recipients := func(addresses []string) []map[string]any {
		rows := make([]map[string]any, len(addresses))
		for i, address := range addresses {
			rows[i] = map[string]any{"emailAddress": map[string]string{"address": address}}
		}
		return rows
	}
	content, kind := msg.HTML, "HTML"
	if content == "" {
		content, kind = msg.Body, "Text"
	}
	out := map[string]any{"subject": msg.Subject, "body": map[string]string{"contentType": kind, "content": content}, "toRecipients": recipients(msg.To), "ccRecipients": recipients(msg.Cc), "bccRecipients": recipients(msg.Bcc)}
	if msg.ReplyTo != "" {
		out["replyTo"] = recipients([]string{msg.ReplyTo})
	}
	return out
}

// graphSendLimit is the most a JSON sendMail request carries (Graph's 4 MB).
const graphSendLimit = 4 << 20

// sendMicrosoftWithoutCopy sends msg with Graph's JSON sendMail and
// saveToSentItems false: no copy stays in the mailbox's Sent Items, where
// delegates, shared-mailbox members and mail apps could read it (an account
// notice: its link hands over an account). Its files go as attachments of
// the one request (a MIME sendMail, or a draft sent, always keeps a copy).
func (s *Service) sendMicrosoftWithoutCopy(ctx context.Context, endpoint OAuthProvider, token string, msg mail.Message) error {
	message := graphMessage(msg)
	parts := append(append([]mail.Part{}, msg.Attach...), msg.Inline...)
	if msg.Calendar != "" {
		parts = append(parts, mail.Part{Name: "invite.ics", ContentType: "text/calendar", Data: []byte(msg.Calendar)})
	}
	if len(parts) > 0 {
		attachments := make([]map[string]any, len(parts))
		for i, part := range parts {
			attachments[i] = map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "name": part.Name, "contentType": part.ContentType,
				"contentBytes": base64.StdEncoding.EncodeToString(part.Data)}
			if part.ContentID != "" {
				attachments[i]["isInline"], attachments[i]["contentId"] = true, part.ContentID
			}
		}
		message["attachments"] = attachments
	}
	body, _ := json.Marshal(map[string]any{"message": message, "saveToSentItems": false})
	if len(body) > graphSendLimit {
		return fmt.Errorf("%w: too large to send from Outlook without a copy in Sent Items", mail.ErrPermanent)
	}
	return s.providerSend(ctx, endpoint.SendURL, "application/json", token, body)
}

// Large CVs use Graph's draft/upload-session flow. Direct sendMail requests
// cannot carry the ATS's full 20 MB attachment allowance.
func (s *Service) sendLargeMicrosoftMail(ctx context.Context, endpoint OAuthProvider, token string, msg mail.Message) error {
	root := strings.TrimSuffix(endpoint.SendURL, "/sendMail") + "/messages"
	body, _ := json.Marshal(graphMessage(msg))
	raw, err := s.providerRequest(ctx, "POST", root, "application/json", token, body)
	if err != nil {
		return err
	}
	var created struct {
		ID string `json:"id"`
	}
	if json.Unmarshal(raw, &created) != nil || created.ID == "" {
		return errors.New("mail provider did not create a draft")
	}
	target := root + "/" + url.PathEscape(created.ID)
	sent := false
	defer func() {
		if !sent && !errors.Is(err, mail.ErrUncertain) {
			_, _ = s.providerRequest(ctx, "DELETE", target, "application/json", token, nil)
		}
	}()
	parts := append(append([]mail.Part{}, msg.Attach...), msg.Inline...)
	if msg.Calendar != "" {
		parts = append(parts, mail.Part{Name: "invite.ics", ContentType: "text/calendar", Data: []byte(msg.Calendar)})
	}
	for _, part := range parts {
		if err = s.putMicrosoftAttachment(ctx, endpoint, token, target, part, false); err != nil {
			return err
		}
	}
	if err = s.providerSend(ctx, target+"/send", "application/json", token, nil); err != nil {
		return err
	}
	sent = true
	return nil
}
func (s *Service) putMicrosoftAttachment(ctx context.Context, endpoint OAuthProvider, token, target string, part mail.Part, immutableID bool) error {
	post := func(route string, body any, out any) error {
		if immutableID {
			return s.outlookRequest(ctx, token, http.MethodPost, target+route, body, out)
		}
		data, _ := json.Marshal(body)
		raw, err := s.providerRequest(ctx, http.MethodPost, target+route, "application/json", token, data)
		if err != nil || out == nil {
			return err
		}
		if json.Unmarshal(raw, out) != nil {
			return errors.New("mail provider returned an invalid attachment upload session")
		}
		return nil
	}
	if len(part.Data) < 3<<20 {
		attachment := map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "name": part.Name, "contentType": part.ContentType, "contentBytes": base64.StdEncoding.EncodeToString(part.Data)}
		if part.ContentID != "" {
			attachment["isInline"] = true
			attachment["contentId"] = part.ContentID
		}
		return post("/attachments", attachment, nil)
	}
	item := map[string]any{"attachmentType": "file", "name": part.Name, "size": len(part.Data), "contentType": part.ContentType}
	if part.ContentID != "" {
		item["isInline"] = true
		item["contentId"] = part.ContentID
	}
	var session struct {
		UploadURL string `json:"uploadUrl"`
	}
	if err := post("/attachments/createUploadSession", map[string]any{"AttachmentItem": item}, &session); err != nil {
		return err
	}
	if !s.trustedUploadURL(session.UploadURL, endpoint.SendURL) {
		return errors.New("mail provider returned an invalid attachment upload address")
	}
	return s.uploadMicrosoftPart(ctx, token, session.UploadURL, part.Data)
}
func (s *Service) trustedUploadURL(address, sendURL string) bool {
	parsed, err := url.Parse(address)
	if err != nil || parsed.User != nil {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	if parsed.Scheme == "https" && (host == "outlook.office.com" || host == "outlook.office365.com" || strings.HasSuffix(host, ".outlook.office365.com")) {
		return true
	}
	// The only exception is an in-process provider stand-in, never browser input.
	origin, err := url.Parse(sendURL)
	return s.connections.AllowPrivate && err == nil && origin.Host == parsed.Host && origin.Scheme == parsed.Scheme
}

// uploadMicrosoftPart sends a large file in pieces to its upload session,
// each in the mailbox's turn (token names the mailbox; it is never sent).
func (s *Service) uploadMicrosoftPart(ctx context.Context, token, address string, data []byte) error {
	const chunk = 10 * 320 * 1024
	for start := 0; start < len(data); start += chunk {
		end := min(start+chunk, len(data))
		if err := s.uploadMicrosoftPiece(ctx, token, address, data, start, end); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) uploadMicrosoftPiece(ctx context.Context, token, address string, data []byte, start, end int) error {
	req, err := http.NewRequestWithContext(ctx, "PUT", address, strings.NewReader(string(data[start:end])))
	if err != nil {
		return errors.New("attachment upload could not be created")
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end-1, len(data)))
	release, err := s.graph.Take(ctx, token)
	if err != nil {
		return errors.New("mail provider is temporarily unavailable (HTTP 429)")
	}
	defer release()
	// uploadUrl is already authorized; a bearer token must never be sent there.
	response, err := s.connections.HTTPClient.Do(req)
	if err != nil {
		return errors.New("attachment upload could not reach the mail provider")
	}
	_ = response.Body.Close()
	if response.StatusCode/100 != 2 {
		s.graph.Heed(token, response.StatusCode, response.Header)
		return fmt.Errorf("attachment upload was refused (HTTP %d)", response.StatusCode)
	}
	return nil
}
