package aiproviders

// The rules, as plain functions on plain values: no database, no HTTP.

import (
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/sealbox"
)

// Providers are the providers a company can enter a key for, in the order
// they are shown.
var Providers = []string{"deepseek", "claude", "openai", "qwen"}

// Choices are what a company can switch to: a provider, the server's own
// provider ("server") or none ("off").
var Choices = append([]string{"server", "off"}, Providers...)

// DefaultModels is the model each provider starts with (CV Studio's choices,
// the newest at the time of writing).
var DefaultModels = map[string]string{"deepseek": "deepseek-v4-flash", "claude": "claude-opus-5-5", "openai": "gpt-5.5", "qwen": "qwen-plus"}

var modelName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$`)

// keyInModel reports whether a model name is an API key, or has one pasted
// behind it: sk-, then a long unbroken run of letters and digits, which no
// model's name has. A model is shown and audited, so a key is never saved
// as one.
func keyInModel(model string) bool {
	_, after, found := strings.Cut(strings.ToLower(model), "sk-")
	if !found {
		return false
	}
	return strings.HasPrefix(strings.ToLower(model), "sk-") || slices.ContainsFunc(
		strings.FieldsFunc(after, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }),
		func(run string) bool { return len(run) >= 16 && strings.ContainsAny(run, "0123456789") })
}

// CheckInput checks a provider's model and, when given, its API key. A key
// that cannot be the provider's comes back as keyProblem (KeyFormatProblem),
// which Save refuses with AI_PROVIDER_KEY_FORMAT before anything is asked.
func CheckInput(provider, model string, key *string) (_ string, _ *string, keyProblem string, _ error) {
	var errs apperr.FieldErrors
	model = strings.TrimSpace(model)
	switch {
	case keyInModel(model): // said without repeating it
		errs.Add("model", "must be a model name, e.g. deepseek-v4-flash: an API key goes in the API key box")
	case !modelName.MatchString(model):
		errs.Add("model", "must be a model name, e.g. deepseek-v4-flash")
	}
	if err := errs.Err(); err != nil {
		return model, key, "", err
	}
	if key != nil {
		k := strings.TrimSpace(*key)
		if problem := KeyFormatProblem(provider, k); problem != "" {
			return model, key, problem, nil
		}
		key = &k
	}
	return model, key, "", nil
}

// keyFormat is what every API key a provider issues looks like, as far as
// is certain, and where a company copies one. Only that is checked: exact
// lengths, the characters in it (Qwen's newer keys, sk-ws..., have dots) and
// other markers change without notice.
type keyFormat struct {
	name, card, prefix, at string // card: the name Settings > AI provider shows
}

var keyFormats = map[string]keyFormat{
	"deepseek": {"DeepSeek", "DeepSeek", "sk-", "platform.deepseek.com > API keys"},
	"claude":   {"Claude", "Claude", "sk-ant-", "platform.claude.com > API keys"},
	"openai":   {"OpenAI", "ChatGPT", "sk-", "platform.openai.com > API keys"},
	"qwen":     {"Qwen", "Qwen", "sk-", "Alibaba Cloud Model Studio > API keys"},
}

// onlyFrom are the beginnings only one provider's keys have: such a key
// pasted on another provider's card belongs on that provider's.
var onlyFrom = []struct{ prefix, provider string }{
	{"sk-ant-", "claude"},
	{"sk-proj-", "openai"}, {"sk-svcacct-", "openai"}, {"sk-admin-", "openai"}, {"sk-None-", "openai"},
}

// cannotAsk are keys a provider issues that can never ask its AI anything.
var cannotAsk = []struct{ provider, prefix, what string }{
	{"claude", "sk-ant-admin", "an admin key, which manages the account but cannot use the AI"},
	{"claude", "sk-ant-oat", "a sign-in token for Claude's own apps, not an API key"},
	{"openai", "sk-admin-", "an admin key, which manages the account but cannot use the AI"},
}

// MinKeyLength is the fewest characters a key may have: the shortest real
// ones (DeepSeek's, Qwen's) have 35.
const MinKeyLength = 20

// KeyFormatProblem says, in words for the company, why key cannot be one of
// provider's API keys (digits only, spaces in it, far too short, not
// starting as its keys do, another provider's key, a key that cannot use the
// AI), or "" when it may be one. Only the provider can tell whether it works.
func KeyFormatProblem(provider, key string) string {
	f, ok := keyFormats[provider]
	if !ok {
		return ""
	}
	copyAgain := " Copy it again from " + f.at + "."
	if strings.ContainsFunc(key, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) || r > unicode.MaxASCII }) {
		return capital(an(f.name)) + " API key has no spaces or special characters in it." + copyAgain
	}
	for _, o := range onlyFrom {
		if o.provider != provider && strings.HasPrefix(key, o.prefix) {
			other := keyFormats[o.provider]
			return fmt.Sprintf("This is %s API key: save it under %s, or copy %s key from %s.",
				an(other.name), other.card, an(f.name), f.at)
		}
	}
	if !strings.HasPrefix(key, f.prefix) {
		return fmt.Sprintf("This doesn't look like %s API key: they start with %s.%s", an(f.name), f.prefix, copyAgain)
	}
	for _, c := range cannotAsk {
		if c.provider == provider && strings.HasPrefix(key, c.prefix) {
			return fmt.Sprintf("This is %s. Create an API key at %s and save that.", c.what, f.at)
		}
	}
	switch {
	case len(key) < MinKeyLength:
		return fmt.Sprintf("This is too short to be %s API key.%s", an(f.name), copyAgain)
	case len(key) > 500:
		return fmt.Sprintf("This is too long to be %s API key: copy only the key from %s.", an(f.name), f.at)
	}
	return ""
}

// an puts "a" or "an" before a provider's name.
func an(name string) string {
	if strings.HasPrefix(name, "O") {
		return "an " + name
	}
	return "a " + name
}

func capital(s string) string { return strings.ToUpper(s[:1]) + s[1:] }

// ProviderName is a provider's name as Settings > AI provider shows it.
func ProviderName(provider string) string {
	if f, ok := keyFormats[provider]; ok {
		return f.card
	}
	return provider
}

// Problem is what a failed check says is wrong, as far as it decides what
// follows and what the company is told to do.
type Problem int

// The problems a check finds, from the AI worker's words.
const (
	// ProblemPassing may be gone in a minute (busy, no answer in time, not
	// reached, HTTP 5xx): the key and model may well be right.
	ProblemPassing Problem = iota
	// ProblemKey: the provider refused the key.
	ProblemKey
	// ProblemModel: the provider does not offer the model.
	ProblemModel
	// ProblemSealed: the saved key cannot be opened and must be entered again.
	ProblemSealed
	// ProblemAccount is put right elsewhere: no credit left at the provider,
	// or HP_AI_KEYS_SECRET not set for the AI worker.
	ProblemAccount
)

// ProblemOf tells what a failed check's message says is wrong. The words are
// the AI worker's (ai/src/hiringplug_ai: providers, keys.py), which a test
// here reads, so neither can drift.
func ProblemOf(message string) Problem {
	has := func(words string) bool { return strings.Contains(message, words) }
	switch {
	case has("does not offer the model"): // first: it quotes the model, which may be named anything
		return ProblemModel
	case has("key was refused"), has("refused the API key"): // the second: checked before 1.253.15
		return ProblemKey
	case has("enter it again"):
		return ProblemSealed
	case has("no credit left"), has("HP_AI_KEYS_SECRET"):
		return ProblemAccount
	}
	return ProblemPassing
}

// CheckFailedMessage says why a provider whose latest check failed cannot
// be chosen, from what the check said (without its pointer to Settings > AI
// provider, where the company is), and what to do. Check asks again about
// what is saved, so a new model or key must be saved, which checks it too.
func CheckFailedMessage(provider string, checkMessage *string) string {
	name, why := ProviderName(provider), "the provider did not answer"
	if checkMessage != nil && strings.TrimSpace(*checkMessage) != "" {
		why = *checkMessage
	}
	problem := ProblemOf(why)
	if problem == ProblemKey {
		at := "the provider"
		if f, ok := keyFormats[provider]; ok {
			at = f.at
		}
		return fmt.Sprintf("%s refused this key when it was checked, so it cannot be used. Copy a working key from %s, save it, then choose %s again.",
			name, at, name)
	}
	var todo string
	switch problem {
	case ProblemPassing, ProblemKey: // the key's is said above
		todo = "Press Check again in a minute"
	case ProblemModel:
		todo = "Change the model and press Save"
	case ProblemSealed:
		todo = "Paste the key again and press Save"
	case ProblemAccount:
		todo = "Once that is done, press Check"
	}
	why = strings.TrimSuffix(WithoutSettingsPointer(why), "; try again in a minute") // busy: said once, in todo
	return fmt.Sprintf("%s cannot be used until its check passes: %s. %s, then choose %s again.", name, why, todo, name)
}

// settingsPointer is where the AI worker's messages send a company to fix
// its key or model.
const settingsPointer = "Settings > AI provider"

// WithoutSettingsPointer is an AI worker's message without its last part
// when that part points to Settings > AI provider ("...: fix it in Settings
// > AI provider", "... (an owner or admin can fix it in Settings > AI
// provider)").
func WithoutSettingsPointer(m string) string {
	m = strings.TrimSpace(m)
	i := strings.Index(m, settingsPointer)
	if i < 0 {
		return m
	}
	if j := strings.LastIndexAny(m[:i], ":("); j > 0 {
		return strings.TrimSpace(m[:j])
	}
	return m
}

// Hint is what is shown of a saved key: its last four characters.
func Hint(key string) string {
	if len(key) <= 4 {
		return "…"
	}
	return "…" + key[len(key)-4:]
}

// Seal encrypts an API key for the AI worker (platform/sealbox: AES-256-GCM,
// the key derived from the secret with SHA-256), with the provider as
// associated data (a key sealed for one provider cannot be passed off as
// another's). The AI worker's hiringplug_ai.keys.open_key reverses it.
func Seal(random io.Reader, secret []byte, provider, key string) (string, error) {
	return sealbox.Seal(random, secret, associated(provider), key)
}

func associated(provider string) string { return "hiringplug-ai-key:" + provider }

// Entry is a provider's saved settings (the key only sealed).
type Entry struct {
	Provider, Model, SealedKey string
}

// Pick is which provider the AI uses: the company's choice when it has a
// key, the server's own provider for "server" (or no choice yet), none
// otherwise. entry is nil when the server's own provider is used or when
// the AI is off (on tells which).
func Pick(choice string, serverOn bool, entries []Entry) (entry *Entry, on bool) {
	switch choice {
	case "", "server":
		return nil, serverOn
	case "off":
		return nil, false
	}
	i := slices.IndexFunc(entries, func(e Entry) bool { return e.Provider == choice })
	if i < 0 {
		return nil, false
	}
	return &entries[i], true
}
