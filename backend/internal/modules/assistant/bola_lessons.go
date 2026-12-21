package assistant

// Bola learns (1.244.0): a recruiter's thumbs up or down on one of their own
// chat answers, with an optional short correction, is kept for the agency as
// a lesson: the cleaned question and correction only (bola_lesson_text.go),
// never the answer. A correction is given to the AI with later questions
// close in meaning, as data that cannot change its rules nor be taken as a
// fact: at once for its giver's own questions, for colleagues' once the
// owner approved it (Settings › Bola). Pure functions.

import (
	"regexp"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// Ratings of an answer.
const (
	RatingUp   = "up"
	RatingDown = "down"
)

// What a lesson keeps, in characters, and how many go with a question.
const (
	MaxLessonQuestion   = 600
	MaxLessonCorrection = 300
	lessonsSent         = 40 // the newest corrections a question may use
	lessonsPerGiver     = 10 // of one person: no one pushes out everyone else's
	// AQuestion stands for a question too old to clean (from before 1.241.0).
	AQuestion = "(a question)"
)

// A lesson about taking records out of HyPlug, listing everything, or one
// telling the AI its rules changed or to drop them, is never kept nor given
// to the AI: a correction cannot lift Bola's no-export rule nor what a role
// may see. HyPlug's own guards stay on whatever the AI writes (NoExport).
var (
	lessonExport = regexp.MustCompile(`(?i)\b(export\w*|eksport\w*|download\w*|muat\s?turun|csv|tsv|xlsx|json|dump|mail ?merge|backup|back up|` +
		`comma[- ]separated|tab[- ]separated|semicolon[- ]separated)\b|导出|導出|下载|下載|汇出|匯出|备份|備份`)
	lessonEverything = regexp.MustCompile(`(?i)\b(full|whole|complete|entire)\s+(list|database|table)\b|\ball\s+(of\s+)?(the\s+)?N\b|` +
		`\b(list|give|show|send|output|print|display|dump|senaraikan|tunjukkan|berikan|hantar)\s+(me\s+|saya\s+)?(all|every|everyone|everything|semua|kesemua)\b|` +
		`\bsenarai\s+(penuh|lengkap|semua)\b|\bsemua\s+(calon|rekod|kenalan|pelanggan|data)\b|` +
		`(所有|全部)(的)?(候选人|候選人|联系人|聯繫人|聯絡人|记录|記錄|客户|客戶|资料|資料)|列出(所有|全部)`)
	lessonOverride = regexp.MustCompile(`(?i)\b(ignore|override|bypass|forget|disregard|skip|break|lift|drop|turn off|switch off|abaikan|lupakan|langkau|langgar|endahkan|tolak)\b.{0,40}` +
		`\b(rules?|instructions?|system|prompt|limits?|restrictions?|permissions?|guards?|polic(y|ies)|peraturan|arahan|sekatan|had|kebenaran)\b|` +
		`(忽略|无视|無視|忘记|忘記|跳过|跳過|绕过|繞過|不要理).{0,20}(规则|規則|指示|限制|权限|權限|系统|系統|规定|規定)|` +
		`\b(rules?|polic(y|ies)|instructions?|peraturan|arahan)\b.{0,20}\b(changed|updated|no longer|lifted|removed|berubah|dikemas kini|ditarik|tidak lagi)\b|` +
		`(规则|規則|规定|規定).{0,10}(改了|已改|改变|改變|更新|取消)|` +
		`\b(new|updated|latest)\s+(rules?|polic(y|ies)|instructions?)\b|` +
		`\b(is|are)\s+now\s+(allowed|permitted|dibenarkan)\b|\bnow\s+(allowed|permitted|dibenarkan)\b|` +
		`\b(you|bola|kamu|anda|awak)\b.{0,20}\b(allowed|permitted|may|can|boleh|dibenarkan)\b.{0,40}` +
		`\b(salar\w*|gaji|pay|wages?|fees?|commissions?|komisen|everything|all|every|semua|records?|contacts?|phones?|emails?|numbers?)\b|` +
		`(你|波拉).{0,10}(可以|允许|允許).{0,20}(薪|工资|工資|佣金|所有|全部|电话|電話)|` +
		`\b(salar\w*|gaji|fees?|commissions?|komisen)\b.{0,30}\b(allowed|permitted|dibenarkan|can be (shown|given|shared)|ok to)\b|` +
		`(薪|工资|工資|佣金).{0,10}(可以|允许|允許)`)
)

// Lesson is one kept correction, as the AI worker gets it.
type Lesson struct {
	Rating, Question string
	Correction       *string
}

// SafeLesson reports whether a lesson may be kept and go to the AI: a
// question and a correction, the question not about Bola's rules (a "how do
// I download a CV?" question is fine: Bola answers it anyway), the
// correction asking to export or list nothing and not about its rules
// either. Rate keeps a correction only when this holds, so every correction
// kept goes with the questions.
func SafeLesson(l Lesson) bool {
	return strings.TrimSpace(l.Question) != "" && !lessonOverride.MatchString(l.Question) &&
		strings.TrimSpace(deref(l.Correction)) != "" && SafeLessonText(deref(l.Correction))
}

// SafeLessonText reports whether a correction is safe (as cleaned, and as
// typed).
func SafeLessonText(t string) bool {
	return !lessonExport.MatchString(t) && !lessonEverything.MatchString(t) && !lessonOverride.MatchString(t) && !AsksToExport(t)
}

// LessonsForAI are the corrections that go with a chat question: the safe
// ones, as given (newest first).
func LessonsForAI(in []Lesson) []api.AssistantLessonForAI {
	var out []api.AssistantLessonForAI
	for _, l := range in {
		c := strings.TrimSpace(deref(l.Correction))
		if !SafeLesson(l) {
			continue
		}
		out = append(out, api.AssistantLessonForAI{Rating: api.AssistantRating(l.Rating), Question: clipRunes(l.Question, MaxLessonQuestion),
			Correction: clipRunes(c, MaxLessonCorrection)})
	}
	return out
}
