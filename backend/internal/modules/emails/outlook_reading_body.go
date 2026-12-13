package emails

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

const outlookReadingFields = "?$select=body,from,sender,toRecipients,ccRecipients,sentDateTime,importance,internetMessageId"

// outlookBody is a message as the reading pane shows it: who it is from and
// to, its formatting made safe, and its plain text. Outlook is read after
// the transaction that checks who may read it ends.
func (s *Service) outlookBody(ctx context.Context, p authz.Principal, id string) (api.OutlookMessageBody, error) {
	out := api.OutlookMessageBody{To: []api.OutlookPerson{}, Cc: []api.OutlookPerson{}, Importance: api.OutlookMessageBodyImportanceNormal,
		Html: apiconv.OrNull[string](nil), From: apiconv.OrNull[api.OutlookPerson](nil), SentAt: apiconv.OrNull[time.Time](nil),
		MessageKey: apiconv.OrNull[string](nil)}
	var path, token, rowID string
	// Reading only: never the mailbox's lock, which a sync holds while it
	// fetches from Microsoft (up to 45 s); the message opens at once instead.
	// A token refreshed meanwhile is saved on its own (mailboxAccess).
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		box, row, err := loadOutlookMessage(ctx, store.New(tx), p.UserID, id)
		if err != nil {
			return err
		}
		if token, err = s.mailboxAccess(ctx, box); err != nil {
			return outlookFailure(err, false)
		}
		path = s.outlookMessagePath(row)
		rowID = row.ID
		return nil
	})
	if err != nil {
		return out, err
	}
	var remote outlookRemoteMessage
	if err := s.outlookRequest(ctx, token, http.MethodGet, path+outlookReadingFields, nil, &remote); err != nil {
		return out, outlookFailure(err, false)
	}
	from := remote.From
	if from.EmailAddress.Address == "" {
		from = remote.Sender
	}
	if from.EmailAddress.Address != "" {
		sender := person(from)
		out.From = apiconv.OrNull(&sender)
	}
	for _, r := range remote.ToRecipients {
		out.To = append(out.To, person(r))
	}
	for _, r := range remote.CcRecipients {
		out.Cc = append(out.Cc, person(r))
	}
	if !remote.SentDateTime.IsZero() {
		out.SentAt = apiconv.OrNull(&remote.SentDateTime)
	}
	// The same in every copy of the email: its reactions are found by it (1.182.0).
	if key := ReactionKey(remote.InternetMessageID); key != "" {
		// Kept on this mailbox's copy: the reactions to it are this person's to see and make (1.182.1).
		// Never stops the email opening, nor waits on a sync holding its row (1.182.2): a key not
		// kept is left out, so no reactions show this time.
		if err := s.keepMessageKey(ctx, p, rowID, key); err != nil {
			logx.From(ctx).Warn("outlook mail: message key not kept", "error", err)
		} else {
			out.MessageKey = apiconv.OrNull(&key)
		}
	}
	switch strings.ToLower(remote.Importance) {
	case "high":
		out.Importance = api.OutlookMessageBodyImportanceHigh
	case "low":
		out.Importance = api.OutlookMessageBodyImportanceLow
	}
	body := remote.Body.Content
	if strings.EqualFold(remote.Body.ContentType, "html") {
		if len(body) <= readingHTMLLimit {
			pictures, missing := s.inlineImages(ctx, token, path, contentIDs(body))
			out.MissingPictures = missing
			shown, blocked := readableHTML(body, pictures)
			if shown != "" {
				out.Html = apiconv.OrNull(&shown)
				out.BlockedImages = blocked
			}
		}
		body = TextFromHTML(SanitizeHTML(body))
	}
	out.Text = truncate(body, 40000)
	out.Truncated = out.Text != body && out.Html.IsNull()
	return out, nil
}

// messageKeyWait is how long reading an email waits for its row: a sync
// saving it holds it until the sync ends (up to 45 s), as reading never waits
// for the mailbox's lock (1.182.2).
const messageKeyWait = "2s"

// keepMessageKey keeps an email's Message-ID on the copy in this mailbox.
func (s *Service) keepMessageKey(ctx context.Context, p authz.Principal, rowID, key string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT set_config('lock_timeout', $1, true)", messageKeyWait); err != nil {
			return err
		}
		return store.New(tx).SetOutlookMessageKey(ctx, store.SetOutlookMessageKeyParams{ID: rowID, MessageKey: &key})
	})
}

// pictureLike: a file that may be a picture, by its type or its name.
func pictureLike(contentType, name string) bool {
	if strings.HasPrefix(strings.ToLower(contentType), "image/") {
		return true
	}
	switch strings.ToLower(path.Ext(name)) {
	case ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp":
		return true
	}
	return false
}

func person(r outlookRecipient) api.OutlookPerson {
	return api.OutlookPerson{Name: truncate(strings.TrimSpace(r.EmailAddress.Name), 300), Address: truncate(strings.TrimSpace(r.EmailAddress.Address), 320)}
}

// inlineImagesAtOnce is how many pictures sent with a message are fetched
// from Outlook at the same time: two, as Microsoft lets a mailbox answer only
// four requests at once and the sync and the page's loading ahead use it too.
const inlineImagesAtOnce = 2

// inlineImages are the pictures sent with a message that its HTML shows
// (content id -> data: URI), within limits, and how many Outlook did not give
// this time (busy, a timeout). One that cannot be had is left out (the message
// shows its alt text). Those marked inline are fetched two at a time until all
// are found; then, for any still missing, pictures some mail apps send
// unmarked (or as a plain file type), one by one.
func (s *Service) inlineImages(ctx context.Context, token, path string, wanted map[string]bool) (map[string]string, int) {
	out := map[string]string{}
	if len(wanted) == 0 {
		return out, 0
	}
	var page outlookPage[outlookAttachment]
	if s.outlookRequest(ctx, token, http.MethodGet, path+"/attachments?$select=id,name,size,isInline,contentType&$top=50", nil, &page) != nil || page.Value == nil {
		return out, len(wanted)
	}
	var marked, unmarked []outlookAttachment
	for _, a := range *page.Value {
		if !a.file() || a.Size <= 0 || a.Size > inlineImageLimit || !outlookGraphID.MatchString(a.ID) {
			continue
		}
		if a.IsInline {
			marked = append(marked, a)
		} else if pictureLike(a.ContentType, a.Name) {
			unmarked = append(unmarked, a)
		}
	}
	var mu sync.Mutex
	total, failed := 0, 0
	keep := func(p inlinePicture) {
		mu.Lock()
		defer mu.Unlock()
		switch {
		case p.failed:
			failed++
		case p.uri != "" && out[p.id] == "" && total+p.size <= inlineImagesLimit:
			total += p.size
			out[p.id] = p.uri
		}
	}
	found := func() bool { mu.Lock(); defer mu.Unlock(); return len(out) >= len(wanted) }
	tried := 0
	for start := 0; start < len(marked) && tried < inlineImagesAtMost && !found(); start += inlineImagesAtOnce {
		batch := marked[start:min(start+inlineImagesAtOnce, len(marked))]
		var wg sync.WaitGroup
		for _, a := range batch {
			tried++
			wg.Add(1)
			go func() { defer wg.Done(); keep(s.inlineImage(ctx, token, path, a.ID, wanted)) }()
		}
		wg.Wait()
	}
	for _, a := range unmarked {
		if found() || tried >= inlineImagesAtMost {
			break
		}
		tried++
		keep(s.inlineImage(ctx, token, path, a.ID, wanted))
	}
	return out, failed
}

// inlinePicture is one picture fetched for a message: its content id and data:
// URI when its HTML shows it, or that Outlook did not give it.
type inlinePicture struct {
	id, uri string
	size    int
	failed  bool
}

// inlineImage is one picture sent with a message, if its HTML shows it. A
// "too busy" answer is tried once more after the wait Outlook asks (at most 2 s).
func (s *Service) inlineImage(ctx context.Context, token, path, attachmentID string, wanted map[string]bool) inlinePicture {
	var file struct {
		ContentID, ContentType, ContentBytes string
	}
	err := s.outlookRequest(ctx, token, http.MethodGet, path+"/attachments/"+url.PathEscape(attachmentID), nil, &file)
	var graph *outlookGraphError
	if errors.As(err, &graph) && graph.status == http.StatusTooManyRequests {
		wait := min(max(time.Until(graph.retry), 200*time.Millisecond), 2*time.Second)
		select {
		case <-ctx.Done():
			return inlinePicture{failed: true}
		case <-time.After(wait):
		}
		err = s.outlookRequest(ctx, token, http.MethodGet, path+"/attachments/"+url.PathEscape(attachmentID), nil, &file)
	}
	if err != nil {
		return inlinePicture{failed: true}
	}
	id := contentID(file.ContentID)
	if !wanted[id] {
		return inlinePicture{}
	}
	data, err := base64.StdEncoding.DecodeString(file.ContentBytes)
	if err != nil || len(data) > inlineImageLimit {
		return inlinePicture{}
	}
	// The type the bytes are, whatever the file says it is.
	kind := strings.SplitN(http.DetectContentType(data), ";", 2)[0]
	if !imageTypes[kind] {
		return inlinePicture{}
	}
	return inlinePicture{id: id, uri: "data:" + kind + ";base64," + base64.StdEncoding.EncodeToString(data), size: len(data)}
}
