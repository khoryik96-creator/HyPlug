package assistant

// Bola looks things up in HyPlug (1.301.0). What comes with every question
// (bola_desk.go and its like) is the recruiter's own work; for anything else
// the AI writes what it needs ("contacts | company: Northwind Trading") in
// place of an answer. HyPlug reads it through its own API as the person who
// asks (Door), so nobody sees more through Bola than on the screen, and the
// question goes back to the AI with what was found. A question that plainly
// asks for something of a client is looked up before the AI is asked at all
// (bola_look_first.go), so it waits for one answer only.
//
// Salary, fees and other amounts are among it, for someone whose role shows
// them (the owner's decision, 1.301.0). Candidates and contacts stay labels,
// and phones, emails and links are never sent. The audit log keeps which
// kinds were looked up, never what was found.

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// Door reads HyPlug through its own API as p, with no transaction open: a
// GET of path with query into into, a list searched by more filters than an
// address holds, or how many of a list each of filters finds. An answer other
// than OK is an *apperr.Error with the API's code.
type Door interface {
	Get(ctx context.Context, p authz.Principal, path string, query url.Values, into any) error
	Search(ctx context.Context, p authz.Principal, path string, filters, into any) error
	Counts(ctx context.Context, p authz.Principal, path string, filters any) ([]int, error)
}

// Limits on looking things up for one question.
const (
	lookUpsForAI   = 2     // how often the AI may have things looked up before it answers
	lookUpsAtOnce  = 6     // look-ups each time (the contract's)
	lookUpChars    = 7000  // characters one gives
	lookUpsChars   = 18000 // and all of one time
	lookUpLine     = 300   // characters of one look-up as written (the contract's)
	lookedUpTitle  = "Looked up: "
	lookUpFailed   = "HyPlug could not look this up. Ask again in a moment."
	lookUpNoRights = "The recruiter's role in HyPlug does not show this: say so, and that whoever manages roles in Settings can change it."
)

// lookUp handles assistant.look_up, with no transaction open while it reads.
// Run twice, it does nothing the second time (LookedUp).
func (s *Service) lookUp(ctx context.Context, job jobqueue.Job) error {
	var in api.AssistantLookUpJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	left := 1
	if in.Ask.LookUps != nil {
		left = min(max(*in.Ask.LookUps, 1), lookUpsForAI+1)
	}
	round := lookUpsForAI + 2 - left // 1 is HyPlug's own, before the AI is asked
	l, err := s.looker(ctx, job.TenantID, in.Ask, round)
	if err != nil {
		return err
	}
	var sections []Section
	if l != nil && l.p.Role != "" { // nobody's rights read nothing
		sections = l.readAll(ctx, in.Lines)
	}
	return database.InTx(ctx, s.pool, authz.System(job.TenantID), func(tx pgx.Tx) error {
		if in.InputTokens+in.OutputTokens > 0 { // what the AI took to ask for this; once, whatever becomes of the question
			var asker *string
			if l != nil {
				asker = &l.p.UserID
			}
			if err := s.deps.Usage.RecordAI(ctx, tx, job.TenantID, "assistant", in.Ask.AnswerId, fmt.Sprintf("look-up-%d", round), asker,
				int64(tokens(in.InputTokens)), int64(tokens(in.OutputTokens))); err != nil {
				return err
			}
		}
		if l == nil {
			return nil // answered, forgotten or looked up meanwhile
		}
		return s.askAgain(ctx, tx, job.TenantID, in.Ask, l, sections, round, left-1)
	})
}

// looker is who asked the question, ready to read for it; nil when there is
// nothing to look up for: it was answered, removed, or looked up already.
func (s *Service) looker(ctx context.Context, tenantID string, ask api.AssistantAskJob, round int) (*looker, error) {
	var l *looker
	err := database.InTx(ctx, s.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		row, err := store.New(tx).AskedToLookUp(ctx, ask.AnswerId)
		if database.IsNoRows(err) || err == nil && int(row.Looked) >= round {
			return nil
		}
		if err != nil {
			return err
		}
		p, ok, err := s.deps.Askers.PrincipalFor(ctx, tx, row.UserID)
		if err != nil {
			return err
		}
		if !ok { // someone who may no longer sign in: answered from what it has
			p = authz.Principal{TenantID: tenantID, UserID: row.UserID}
		}
		l = &looker{door: s.deps.Door, p: p, now: time.Now(), zone: zoneOr(s.deps.Zone), labels: row.People, names: map[string]string{}, called: map[string]string{}, needs: map[api.Permission]bool{}}
		if !ok || s.deps.Desk == nil {
			return nil
		}
		return database.AsPrincipal(ctx, tx, p, func() error {
			names, err := s.deps.Desk.Names(ctx, tx, row.People)
			if err != nil {
				return err
			}
			maps.Copy(l.names, names)
			l.find = s.finderFor(p)
			l.clients, err = s.clientsIn(ctx, tx, p, deref(apiconv.ValueOrNil(ask.Question)))
			return err
		})
	})
	return l, err
}

// askAgain has the question asked of the AI with what was found, once.
func (s *Service) askAgain(ctx context.Context, tx pgx.Tx, tenantID string, ask api.AssistantAskJob, l *looker, found []Section, round, left int) error {
	question := apiconv.ValueOrNil(ask.Question)
	if question != nil { // someone it names who is known now is meant by their label
		named := l.text().names(*question)
		question = &named
	}
	var kept *string
	if question != nil {
		kept = clipPtr(*question, 1200) // as chatSections keeps it
	}
	n, err := store.New(tx).LookedUp(ctx, store.LookedUpParams{
		ID: ask.AnswerId, Round: int16(round), People: orEmpty(l.labels), Needs: l.needed(), QuestionAi: kept, //nolint:gosec // 1 to 3
	})
	if err != nil || n == 0 { // looked up meanwhile, by the same job run twice
		return err
	}
	ai, on, err := s.deps.AI.Access(ctx, tx)
	if err != nil {
		return err
	}
	if !on {
		return s.giveUp(ctx, tx, ask.AnswerId, "The AI assistant was switched off.")
	}
	ask.Ai, ask.Question, ask.LookUps = ai, apiconv.OrNull(question), &left
	ask.Sections = append(ask.Sections, toAPISections(found)...)
	ask.Records = recordsToAPI(withRecords(recordsFromAPI(ask.Records), l.records))
	if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindAssistantAsk, ask); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{
		Action: "assistant.looked_up", EntityType: "assistant_answer", EntityID: ask.AnswerId,
		Changes: map[string]any{"kinds": l.kinds},
	})
}

// lookUpDead marks the answer failed when its look-up was given up.
func (s *Service) lookUpDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.AssistantLookUpJob
	if err := job.Decode(&in); err != nil {
		return nil //nolint:nilerr // nothing to say whose question it was
	}
	return s.giveUp(ctx, tx, in.Ask.AnswerId, lookUpFailed)
}

func (s *Service) giveUp(ctx context.Context, tx pgx.Tx, answerID, why string) error {
	_, err := store.New(tx).SaveAnswer(ctx, store.SaveAnswerParams{ID: answerID, Status: "failed", Error: &why, Actions: []byte("[]")})
	if database.IsNoRows(err) {
		return nil
	}
	return err
}

// withRecords adds the records found to those the question came with, each
// once, at most maxRecords.
func withRecords(known, found []RecordName) []RecordName {
	for _, r := range found {
		if r.Name != "" && len(known) < maxRecords && !slices.Contains(known, r) {
			known = append(known, r)
		}
	}
	return known
}

// readAll reads each look-up in turn, all of them within lookUpsChars.
func (l *looker) readAll(ctx context.Context, lines []string) []Section {
	out := make([]Section, 0, len(lines))
	room := lookUpsChars
	seen := map[string]bool{}
	for _, line := range lines[:min(len(lines), lookUpsAtOnce)] {
		line = clip(strings.Join(strings.Fields(line), " "), lookUpLine)
		if seen[strings.ToLower(line)] {
			continue
		}
		seen[strings.ToLower(line)] = true
		text := clipLines(strings.TrimSpace(l.read(ctx, line)), min(lookUpChars, max(room, 500)))
		room -= len([]rune(text))
		out = append(out, Section{Title: lookedUpTitle + l.asked(line), Text: text})
	}
	return out
}

// asked is a look-up as written, with who and which company it means in
// place of the ids HyPlug itself writes.
func (l *looker) asked(line string) string {
	for id, name := range l.called {
		line = strings.ReplaceAll(line, id, name)
	}
	for _, id := range l.labels {
		line = strings.ReplaceAll(line, id, l.labels.of(id))
	}
	return l.text().names(line)
}

// read is what one look-up gives, in words, also when it gives nothing.
func (l *looker) read(ctx context.Context, line string) string {
	ask, ok := readLookUp(line)
	if !ok {
		return "There is no such look-up. Those there are stand under \"" + LookUpTitle + "\"."
	}
	l.kinds = append(l.kinds, ask.of.name)
	if !ask.of.allowed(l.p) {
		return lookUpNoRights
	}
	if id, ok := l.labelled(ask.args["search"]); ok && l.names[id] != "" { // "search: Candidate 3" in the notes: by their name
		ask.args["search"] = l.names[id]
	}
	text, err := ask.of.read(ctx, l, ask)
	var instead inWords
	refused, isRefused := apperr.As(err)
	switch {
	case err == nil:
		return ask.unused() + text
	case errors.As(err, &instead):
		return ask.unused() + string(instead)
	case isRefused && refused.Code == api.ErrorCodeFORBIDDEN:
		return lookUpNoRights
	case isRefused && refused.Code == api.ErrorCodeNOTFOUND:
		return "Not in HyPlug, or not the recruiter's to see."
	case isRefused && refused.Code == api.ErrorCodeVALIDATIONFAILED:
		return "HyPlug did not understand this look-up (" + clip(refusedWords(refused), 300) + ")."
	}
	logx.From(ctx).Error("assistant: a look-up failed", "look_up", ask.of.name, "error", err) // its kind only, never what was asked
	return "This could not be read just now: say so, and that asking again may help."
}

// refusedWords are what was wrong with each part of a request: "from: a range
// covers at most a year".
func refusedWords(e *apperr.Error) string {
	fields, _ := e.Details["fields"].([]any)
	says := make([]string, 0, len(fields))
	for _, f := range fields {
		if m, ok := f.(map[string]any); ok {
			says = append(says, fmt.Sprintf("%v: %v", m["field"], m["message"]))
		}
	}
	return orWords(strings.Join(says, "; "), e.Message)
}

// inWords is an error that is what the AI is told in place of what it asked
// for: "Two clients are called so: …".
type inWords string

func (w inWords) Error() string { return string(w) }

// clipLines cuts text to n characters at the end of a line, saying so.
func clipLines(text string, n int) string {
	if len([]rune(text)) <= n {
		return text
	}
	cut := string([]rune(text)[:n])
	if at := strings.LastIndex(cut, "\n"); at > n/2 {
		cut = cut[:at]
	}
	return cut + "\n(cut here: there is more in HyPlug)"
}
