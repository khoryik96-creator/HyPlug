package assistant

// Bola learns (1.244.0): thumbs up and down on one's own chat answers (Bola
// and Owl), each kept cleaned as one of the agency's lessons; the newest
// corrections go with each chat question, the giver's own at once, others'
// once the owner approved them (bola_lessons.go); the owner sees, approves
// and deletes them (Settings › Bola). Audit entries say which answer or
// lesson and the rating only: never the question or the correction.

import (
	"context"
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
)

// Feedback is a thumbs up or down on an answer, as kept.
type Feedback struct {
	Rating     string
	Correction *string
}

// Rate keeps the asker's thumbs up or down on one of their own answered chat
// answers, with an optional correction: the question and correction cleaned
// (LessonText), never the answer; a second press replaces the first (changed
// words wait for the owner's approval again). pagePerson is the person whose
// page Owl was open on, taken out and never kept. Not their own answered chat
// answer: not found. A correction asking to export, list everything or drop
// the rules, on a question about Bola's rules, or on an answer too old to
// clean its question, is refused: a correction kept always goes with the
// questions (SafeLesson).
func (s *Service) Rate(ctx context.Context, p authz.Principal, answerID, rating string, correction, pagePerson *string) (out Feedback, err error) {
	if rating != RatingUp && rating != RatingDown {
		return out, apperr.Validation(apperr.FieldErrors{{Field: "rating", Message: "up or down"}})
	}
	typed := strings.TrimSpace(deref(correction))
	if len([]rune(typed)) > MaxLessonCorrection {
		return out, apperr.Validation(apperr.FieldErrors{{Field: "correction", Message: "at most 300 characters"}})
	}
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		own, err := q.OwnChatAnswer(ctx, answerID)
		if database.IsNoRows(err) || err == nil && (own.Status != "done" || own.Answer == nil) {
			return apperr.NotFound("answer")
		}
		if err != nil {
			return err
		}
		params := store.SaveLessonParams{AnswerID: own.ID, Rating: rating, Question: AQuestion}
		if own.QuestionAi == nil { // asked before 1.241.0: the question as typed may name anyone (Owl: the LinkedIn person)
			if typed != "" {
				return apperr.Validation(apperr.FieldErrors{{Field: "correction", Message: "This answer is too old to correct: rate it, or ask again and correct the new answer."}})
			}
		} else {
			names, err := s.lessonNames(ctx, tx, p, own, *own.QuestionAi, typed)
			if err != nil {
				return err
			}
			if pp := strings.TrimSpace(deref(pagePerson)); pp != "" {
				names.People = append(names.People, pp)
			}
			if t := LessonText(*own.QuestionAi, names, MaxLessonQuestion); t != "" {
				params.Question = t
			}
			if c := LessonText(typed, names, MaxLessonCorrection); c != "" {
				// as typed and asked too: cleaning may hide a word
				raw := Lesson{Rating: rating, Question: *own.QuestionAi, Correction: &typed}
				if !SafeLesson(raw) || !SafeLesson(Lesson{Rating: rating, Question: params.Question, Correction: &c}) {
					return apperr.Validation(apperr.FieldErrors{{Field: "correction", Message: "Bola cannot learn this: it never exports or lists every record, and a correction cannot change its rules or what a role may see."}})
				}
				params.Correction = &c
			}
		}
		row, err := q.SaveLesson(ctx, params)
		if database.IsNoRows(err) {
			return apperr.NotFound("answer")
		}
		if err != nil {
			return err
		}
		out = Feedback{Rating: row.Rating, Correction: row.Correction}
		return audit.Record(ctx, tx, audit.Entry{ // never the words
			Action: "assistant.answer_rated", EntityType: "assistant_answer", EntityID: own.ID,
			Changes: map[string]any{"rating": rating, "corrected": row.Correction != nil},
		})
	})
	return out, err
}

// lessonNamesMax is how many names of each kind a lesson's words are looked
// up among.
const lessonNamesMax = 200

// lessonNames are the names the giver may see that a lesson may hold: the
// candidates of the answer and of their desk, the candidates, contacts and
// companies whose names hold one of the lesson's words, and the companies
// of their desk and of the agency's clients they may see (those text names
// first).
func (s *Service) lessonNames(ctx context.Context, tx pgx.Tx, p authz.Principal, own store.AssistantAnswer, question, typed string) (LessonNames, error) {
	var out LessonNames
	text := question + "\n" + typed
	if s.deps.Namer != nil {
		people, companies, err := s.deps.Namer.NamesWithWords(ctx, tx, p, LessonWords(question, typed), lessonNamesMax)
		if err != nil {
			return out, err
		}
		out.People, out.Companies = people, companies
	}
	if s.deps.Desk == nil {
		return out, nil
	}
	if len(own.People) > 0 {
		got, err := s.deps.Desk.Names(ctx, tx, own.People)
		if err != nil {
			return out, err
		}
		for _, n := range got {
			out.People = append(out.People, n)
		}
	}
	desk, err := s.deps.Desk.Desk(ctx, tx, p)
	if err != nil {
		return out, err
	}
	for _, n := range desk.Names {
		out.People = append(out.People, n)
	}
	var clients ClientHistory
	if s.deps.Clients != nil {
		if clients, err = s.deps.Clients.Clients(ctx, tx, p, text); err != nil {
			return out, err
		}
		for _, c := range clients.Clients {
			out.Companies = append(out.Companies, c.Name)
		}
	}
	for _, r := range DeskRecords(desk, clients, text, "") {
		if r.Kind == "company" {
			out.Companies = append(out.Companies, r.Name)
		}
	}
	return out, nil
}

// Unrate takes back the asker's thumbs on one of their own chat answers.
func (s *Service) Unrate(ctx context.Context, p authz.Principal, answerID string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, err := q.OwnChatAnswer(ctx, answerID); database.IsNoRows(err) {
			return apperr.NotFound("answer")
		} else if err != nil {
			return err
		}
		n, err := q.DeleteOwnLesson(ctx, answerID)
		if err != nil || n == 0 {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "assistant.answer_unrated", EntityType: "assistant_answer", EntityID: answerID})
	})
}

// LessonRow is one thing Bola learned, for Settings › Bola.
type LessonRow = store.ListLessonsRow

// Lessons lists what Bola learned in the company, newest first.
func (s *Service) Lessons(ctx context.Context, p authz.Principal) (out []LessonRow, err error) {
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		out, err = store.New(tx).ListLessons(ctx)
		return err
	})
	return out, err
}

// ApproveLesson lets Bola use a correction for everyone at the agency: the
// one the owner saw (seen is its updatedAt). One changed since: a stale
// version conflict, so the owner reads it again first.
func (s *Service) ApproveLesson(ctx context.Context, p authz.Principal, id string, seen time.Time) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		rating, err := q.ApproveLesson(ctx, store.ApproveLessonParams{ID: id, Seen: seen})
		if database.IsNoRows(err) {
			if _, err := q.LessonSeen(ctx, id); database.IsNoRows(err) {
				return apperr.NotFound("lesson")
			} else if err != nil {
				return err
			}
			return apperr.New(api.ErrorCodeCONFLICTSTALEVERSION, "This correction changed since you read it: read it again, then approve it.")
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "assistant.lesson_approved", EntityType: "assistant_lesson", EntityID: id,
			Changes: map[string]any{"rating": rating}})
	})
}

// DeleteLesson deletes one thing Bola learned: never used again.
func (s *Service) DeleteLesson(ctx context.Context, p authz.Principal, id string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rating, err := store.New(tx).DeleteLesson(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("lesson")
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "assistant.lesson_deleted", EntityType: "assistant_lesson", EntityID: id,
			Changes: map[string]any{"rating": rating}})
	})
}

// lessonsFor are the corrections that go with a chat question: the newest
// of the asker's own and of those approved for everyone, at most
// lessonsPerGiver of each person, none older than 180 days.
func lessonsFor(ctx context.Context, tx pgx.Tx) ([]Lesson, error) {
	rows, err := store.New(tx).LessonsForAsk(ctx, store.LessonsForAskParams{PerGiver: lessonsPerGiver, Lim: lessonsSent})
	if err != nil {
		return nil, err
	}
	out := make([]Lesson, 0, len(rows))
	for _, r := range rows {
		c := r.Correction
		out = append(out, Lesson{Rating: r.Rating, Question: r.Question, Correction: &c})
	}
	return out, nil
}

// ownFeedback is the asker's thumbs on the given answers, by answer id.
func ownFeedback(ctx context.Context, tx pgx.Tx, rows []store.AssistantAnswer) (map[string]Feedback, error) {
	ids := make([]string, 0, len(rows))
	for _, r := range rows {
		if r.SubjectType == SubjectChat {
			ids = append(ids, r.ID)
		}
	}
	if len(ids) == 0 {
		return map[string]Feedback{}, nil
	}
	got, err := store.New(tx).OwnLessons(ctx, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[string]Feedback, len(got))
	for _, g := range got {
		out[g.AnswerID] = Feedback{Rating: g.Rating, Correction: g.Correction}
	}
	return out, nil
}

func feedbackToAPI(f Feedback) api.AssistantFeedback {
	return api.AssistantFeedback{Rating: api.AssistantRating(f.Rating), Correction: apiconv.OrNull(f.Correction)}
}

func lessonsToAPI(in []Lesson) *[]api.AssistantLessonForAI {
	if out := LessonsForAI(in); len(out) > 0 {
		return &out
	}
	return nil
}

// RateAssistantAnswer handles PUT /v1/assistant/answers/{answerId}/feedback.
func (h *HTTP) RateAssistantAnswer(ctx context.Context, req api.RateAssistantAnswerRequestObject) (api.RateAssistantAnswerResponseObject, error) {
	f, err := h.svc.Rate(ctx, authz.MustFromContext(ctx), req.AnswerId, string(req.Body.Rating), req.Body.Correction, req.Body.PagePerson)
	if err != nil {
		return nil, err
	}
	return api.RateAssistantAnswer200JSONResponse(feedbackToAPI(f)), nil
}

// UnrateAssistantAnswer handles DELETE /v1/assistant/answers/{answerId}/feedback.
func (h *HTTP) UnrateAssistantAnswer(ctx context.Context, req api.UnrateAssistantAnswerRequestObject) (api.UnrateAssistantAnswerResponseObject, error) {
	if err := h.svc.Unrate(ctx, authz.MustFromContext(ctx), req.AnswerId); err != nil {
		return nil, err
	}
	return api.UnrateAssistantAnswer204Response{}, nil
}

// ListAssistantLessons handles GET /v1/assistant/lessons.
func (h *HTTP) ListAssistantLessons(ctx context.Context, _ api.ListAssistantLessonsRequestObject) (api.ListAssistantLessonsResponseObject, error) {
	rows, err := h.svc.Lessons(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.AssistantLessonList{Items: make([]api.AssistantLesson, len(rows))}
	for i, r := range rows {
		out.Items[i] = api.AssistantLesson{Id: r.ID, Rating: api.AssistantRating(r.Rating), Question: r.Question,
			Correction: apiconv.OrNull(r.Correction), ApprovedAt: apiconv.OrNull(r.ApprovedAt), CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt}
	}
	return api.ListAssistantLessons200JSONResponse(out), nil
}

// ApproveAssistantLesson handles POST /v1/assistant/lessons/{lessonId}/approve.
func (h *HTTP) ApproveAssistantLesson(ctx context.Context, req api.ApproveAssistantLessonRequestObject) (api.ApproveAssistantLessonResponseObject, error) {
	if err := h.svc.ApproveLesson(ctx, authz.MustFromContext(ctx), req.LessonId, req.Body.UpdatedAt); err != nil {
		return nil, err
	}
	return api.ApproveAssistantLesson204Response{}, nil
}

// DeleteAssistantLesson handles DELETE /v1/assistant/lessons/{lessonId}.
func (h *HTTP) DeleteAssistantLesson(ctx context.Context, req api.DeleteAssistantLessonRequestObject) (api.DeleteAssistantLessonResponseObject, error) {
	if err := h.svc.DeleteLesson(ctx, authz.MustFromContext(ctx), req.LessonId); err != nil {
		return nil, err
	}
	return api.DeleteAssistantLesson204Response{}, nil
}
