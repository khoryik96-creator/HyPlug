package aiproviders

// The rules, as plain functions on plain values: no database, no HTTP.

import (
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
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

// CheckInput checks a provider's model and, when given, its API key
// (KeyFormatProblem: refused with AI_PROVIDER_KEY_FORMAT, nothing asked).
func CheckInput(provider, model string, key *string) (string, *string, error) {
	var errs apperr.FieldErrors
	model = strings.TrimSpace(model)
	if !modelName.MatchString(model) {
		errs.Add("model", "must be a model name, e.g. deepseek-v4-flash")
	}
	if err := errs.Err(); err != nil {
		return model, key, err
	}
	if key != nil {
		k := strings.TrimSpace(*key)
		if problem := KeyFormatProblem(provider, k); problem != "" {
			return model, key, apperr.New(api.ErrorCodeAIPROVIDERKEYFORMAT, problem).
				WithDetail("fields", apperr.FieldErrors{{Field: "apiKey", Message: problem}})
		}
		key = &k
	}
	return model, key, nil
}

// keyFormat is what every API key a provider issues looks like, as far as
// is certain, and where a company copies one. Only that is checked: exact
// lengths, hex-only bodies and other markers change without notice.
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

var keyBody = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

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
		return capital(an(f.name)) + " API key has no spaces or other symbols in it." + copyAgain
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
	case !keyBody.MatchString(key[len(f.prefix):]):
		return capital(an(f.name)) + " API key has only letters, digits, - and _ in it." + copyAgain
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

// CheckFailedMessage says why a provider whose latest check failed cannot
// be chosen, from what the check said (without its pointer to Settings > AI
// provider, where the company is), and what to do.
func CheckFailedMessage(provider string, checkMessage *string) string {
	name, why := ProviderName(provider), "the provider did not answer"
	if checkMessage != nil && strings.TrimSpace(*checkMessage) != "" {
		why = WithoutSettingsPointer(*checkMessage)
	}
	if strings.Contains(why, "refused") {
		at := "the provider"
		if f, ok := keyFormats[provider]; ok {
			at = f.at
		}
		return fmt.Sprintf("%s refused this key when it was checked, so it cannot be used. Copy a working key from %s, save it, then choose %s again.",
			name, at, name)
	}
	return fmt.Sprintf("%s cannot be used until its check passes: %s. Fix that and press Check, then choose %s again.", name, why, name)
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
