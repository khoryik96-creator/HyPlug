package assistant

// Bola remembers who the chat is about (1.241.0): with each chat answer, the
// records its question was about, as ids only (never names or values), so a
// later "her", "them" or "the one I dropped" means them. Pure functions: how
// it is read back and how it moves from one question to the next. Every id is
// read again, at each question, as the asker may see it then.

import (
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
)

// FocusRecord is one record remembered: its kind (candidate, document, job,
// company or contact), its id and, for a CV, whose it is.
type FocusRecord struct {
	Kind string `json:"k"`
	ID   string `json:"id"`
	Of   string `json:"of,omitempty"`
}

// Focus is what a chat is about after one of its questions.
type Focus struct {
	Candidates []string     `json:"c,omitempty"`  // the last ones read, newest first (at most focusPeople)
	By         string       `json:"by,omitempty"` // "drop": Candidates[0] was dropped, and nothing asked since; "rec": Dropped (a contact) was, or "her" since meant it
	Page       string       `json:"p,omitempty"`  // the candidate page open when Candidates[0] was set
	Document   string       `json:"d,omitempty"`  // a CV dropped, read for DocumentOf in place of their newest
	DocumentOf string       `json:"do,omitempty"` // whose CV Document is (kept only while they are in Candidates)
	Screen     *FocusRecord `json:"s,omitempty"`  // the job, company or contact read last
	Open       *FocusRecord `json:"o,omitempty"`  // the page open when Screen was named instead ("Northwind's rate?" on another client's page)
	Dropped    *FocusRecord `json:"x,omitempty"`  // the last record dropped on Bola (kept up to ChatKeptFor after the drop)
	// DroppedAt is when Dropped was dropped (Unix seconds); 0 on the answer
	// that dropped it, whose own time it is then (LastFocus).
	DroppedAt int64 `json:"xt,omitempty"`
}

// Limits on what is remembered.
const (
	focusMax    = 1024           // bytes of a focus as saved (the column's limit)
	focusFresh  = 24 * time.Hour // a bare "her" means the chat's candidate only this long after
	focusPeople = 3              // candidates remembered
	focusDrop   = "drop"
	focusRecord = "rec"
)

var idRe = regexp.MustCompile(`^(cand|doc|jo|comp|cont)_[0-9a-z]{1,36}$`)

// idKind is the kind of record an id is ("": none of Bola's kinds).
func idKind(id string) string {
	m := idRe.FindStringSubmatch(id)
	if m == nil {
		return ""
	}
	return map[string]string{"cand": "candidate", "doc": "document", "jo": ScreenJob, "comp": ScreenCompany, "cont": ScreenContact}[m[1]]
}

// isKind reports an id of that kind.
func isKind(id, kind string) bool { return id != "" && idKind(id) == kind }

// empty reports a focus that remembers nothing.
func (f Focus) empty() bool {
	return len(f.Candidates) == 0 && f.Document == "" && f.Screen == nil && f.Dropped == nil && f.By == "" && f.Page == ""
}

// valid is the focus with every id of the wrong kind left out.
func (f Focus) valid() Focus {
	f.Candidates = slices.DeleteFunc(slices.Clone(f.Candidates), func(id string) bool { return !isKind(id, "candidate") })
	f.Candidates = f.Candidates[:min(len(f.Candidates), focusPeople)]
	if f.By != focusDrop && f.By != focusRecord {
		f.By = ""
	}
	if !isKind(f.Page, "candidate") {
		f.Page = ""
	}
	if !isKind(f.Document, "document") || !isKind(f.DocumentOf, "candidate") {
		f.Document, f.DocumentOf = "", ""
	}
	f.Screen, f.Open = f.Screen.page(), f.Open.page()
	if x := f.Dropped; x != nil {
		switch {
		case !isKind(x.ID, x.Kind):
			f.Dropped = nil
		case x.Kind == "document" && !isKind(x.Of, "candidate"):
			f.Dropped = nil
		case x.Kind != "document":
			f.Dropped = &FocusRecord{Kind: x.Kind, ID: x.ID}
		}
	}
	if f.Dropped == nil || f.DroppedAt < 0 {
		f.DroppedAt = 0
	}
	if f.By == focusRecord && (f.Dropped == nil || f.Dropped.Kind != ScreenContact) {
		f.By = ""
	}
	return f
}

// page is a job, company or contact, as its page is remembered; nil for any
// other record.
func (r *FocusRecord) page() *FocusRecord {
	if r == nil || r.Kind != ScreenJob && r.Kind != ScreenCompany && r.Kind != ScreenContact || !isKind(r.ID, r.Kind) {
		return nil
	}
	return &FocusRecord{Kind: r.Kind, ID: r.ID}
}

// screenRecord is the page open in HyPlug, as it is remembered (nil: none).
func screenRecord(s *Screen) *FocusRecord {
	if s == nil {
		return nil
	}
	return (&FocusRecord{Kind: s.Type, ID: s.ID}).page()
}

// LastFocus is the chat's focus after its newest answer that has one (rows
// newest first, as ChatFocus lists them; queued and failed ones too), and
// whether it is fresh enough for a bare "her" to mean its candidate. A drop
// is forgotten ChatKeptFor after it was dropped, however often it was
// carried since.
func LastFocus(rows []store.ChatFocusRow, now time.Time) (Focus, bool) {
	for _, r := range rows {
		var f Focus
		if len(r.Focus) == 0 || json.Unmarshal(r.Focus, &f) != nil {
			continue
		}
		f = f.valid()
		if f.Dropped != nil && f.DroppedAt == 0 { // dropped with this answer
			f.DroppedAt = r.CreatedAt.Unix()
		}
		if f.Dropped != nil && now.Sub(time.Unix(f.DroppedAt, 0)) >= ChatKeptFor {
			f.Dropped, f.DroppedAt = nil, 0
		}
		if !f.empty() {
			return f, now.Sub(r.CreatedAt) < focusFresh
		}
	}
	return Focus{}, false
}

// NextFocus is the chat's focus after this question: who was read (the one
// meant first), then who it was about before, at most focusPeople; the CV,
// the screen record and the last drop carried. A stale focus carries only
// its drop, so carrying never refreshes a stale "her".
func NextFocus(prev Focus, fresh bool, q Question, read *Read, asked *Screen, onScreen *OnScreen, ref Refer, page bool) Focus {
	if !fresh {
		prev = Focus{Dropped: prev.Dropped, DroppedAt: prev.DroppedAt}
	}
	next := prev
	ids := readIDs(read)
	first := ref.Primary
	if first == "" {
		first = ref.Dropped // "is the one I dropped a fit?": the one dropped
	}
	if slices.Contains(ids, first) && (!ref.Weak || read == nil || !read.Named) { // someone named stays first
		ids = append([]string{first}, slices.DeleteFunc(ids, func(id string) bool { return id == first })...)
	}
	next.Candidates = nil
	for _, id := range slices.Concat(ids, prev.Candidates) {
		if len(next.Candidates) < focusPeople && !slices.Contains(next.Candidates, id) {
			next.Candidates = append(next.Candidates, id)
		}
	}
	top := func(f Focus) string {
		if len(f.Candidates) == 0 {
			return ""
		}
		return f.Candidates[0]
	}
	switch {
	case q.Dropped && q.OnPage == "" && q.Screen != nil && q.Screen.Type == ScreenContact: // a contact dropped: "her" next is that contact
		next.By = focusRecord
	case ref.record: // "her" meant the record dropped: so may the next "her"
		next.By = focusRecord
	case q.Dropped && top(next) == q.OnPage: // dropped again while already the chat's: still a drop
		next.By, next.Page = focusDrop, ""
	case top(next) != top(prev):
		next.By, next.Page = "", ""
		if !page {
			next.Page = q.OnPage
		}
	case prev.By == focusDrop && !page: // the first follow-up after a drop learns the page open
		next.By, next.Page = "", q.OnPage
	case prev.By == focusRecord:
		next.By = ""
	}
	switch doc, of := usedDocument(q, ref); {
	case doc != "" && slices.Contains(ids, of):
		next.Document, next.DocumentOf = doc, of
	case !slices.Contains(next.Candidates, prev.DocumentOf):
		next.Document, next.DocumentOf = "", ""
	}
	next.Open = nil
	if asked != nil && onScreen != nil && !onScreen.NotRead {
		next.Screen = &FocusRecord{Kind: asked.Type, ID: asked.ID}
	}
	if q.Dropped {
		next.DroppedAt = 0 // dropped with this answer: dated by it (LastFocus)
		switch {
		case q.Document != "":
			next.Dropped = &FocusRecord{Kind: "document", ID: q.Document, Of: q.OnPage}
		case q.OnPage != "":
			next.Dropped = &FocusRecord{Kind: "candidate", ID: q.OnPage}
		case q.Screen != nil:
			next.Dropped = &FocusRecord{Kind: q.Screen.Type, ID: q.Screen.ID}
		}
	}
	next = next.valid()
	for len(marshalFocus(next)) > focusMax && len(next.Candidates) > 1 {
		next.Candidates = next.Candidates[:len(next.Candidates)-1]
	}
	if len(marshalFocus(next)) > focusMax {
		next.Document, next.DocumentOf = "", ""
	}
	return next
}

// usedDocument is the CV read in place of its candidate's newest for this
// question: the one remembered or dropped, else the request's own.
func usedDocument(q Question, ref Refer) (doc, of string) {
	switch {
	case ref.Document != "":
		return ref.Document, ref.DocumentOf
	case ref.OnPage && q.Document != "":
		return q.Document, q.OnPage
	}
	return "", ""
}

// marshalFocus is the focus as saved: {} for none.
func marshalFocus(f Focus) []byte {
	if f.empty() {
		return []byte("{}")
	}
	b, err := json.Marshal(f)
	if err != nil {
		return []byte("{}")
	}
	return b
}

// droppedID is the record dropped on Bola for this question (its "Dropped:"
// chip), nil when nothing was.
func droppedID(q Question) *string {
	if !q.Dropped {
		return nil
	}
	for _, id := range []string{q.Document, q.OnPage} {
		if id != "" {
			return &id
		}
	}
	if q.Screen != nil && strings.TrimSpace(q.Screen.ID) != "" && idKind(q.Screen.ID) != "" {
		return &q.Screen.ID
	}
	return nil
}
