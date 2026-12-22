package aiproviders

import (
	"bytes"
	"crypto/rand"
	"strings"
	"testing"
)

// The AI worker's tests open this very value (ai/tests/test_ai_providers.py), so the
// two languages cannot drift apart.
const (
	vectorSecret = "test-secret-0123456789-0123456789-abcdef"
	vectorKey    = "sk-test-0123456789abcdef"
	vectorSealed = "v1.AAECAwQFBgcICQoL0L_sahf3mXCUsEjZQevTMjksVWQCL7wDjTIRxzMizn_bZoPTlfISJw"
)

func TestSealMatchesTheWorkersVector(t *testing.T) {
	got, err := Seal(bytes.NewReader([]byte{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11}), []byte(vectorSecret), "deepseek", vectorKey)
	if err != nil {
		t.Fatal(err)
	}
	if got != vectorSealed {
		t.Fatalf("Seal = %q, want %q", got, vectorSealed)
	}
}

func TestSealUsesAFreshNonceEachTime(t *testing.T) {
	a, _ := Seal(rand.Reader, []byte(vectorSecret), "claude", vectorKey)
	b, _ := Seal(rand.Reader, []byte(vectorSecret), "claude", vectorKey)
	if a == b || !strings.HasPrefix(a, "v1.") || strings.Contains(a, vectorKey) {
		t.Fatalf("sealed keys must differ, start with v1. and hide the key: %q %q", a, b)
	}
}

func TestCheckInput(t *testing.T) {
	key := "  sk-test-0000aaaa1111bbbb  "
	model, k, problem, err := CheckInput("deepseek", " deepseek-v4-flash ", &key)
	if err != nil || problem != "" || model != "deepseek-v4-flash" || *k != "sk-test-0000aaaa1111bbbb" {
		t.Fatalf("got %q %q %q %v", model, *k, problem, err)
	}
	digits := "12345678901234567890123"
	_, _, problem, err = CheckInput("deepseek", "deepseek-v4-flash", &digits)
	if err != nil || !strings.Contains(problem, "DeepSeek") || strings.Contains(problem, digits) {
		t.Fatalf("a key of digits gave %q %v", problem, err)
	}
	if _, _, _, err := CheckInput("openai", "bad model!", nil); err == nil {
		t.Error("a bad model name was accepted")
	}
	if _, _, problem, err := CheckInput("claude", "claude-opus-5-5", nil); err != nil || problem != "" {
		t.Errorf("saving a model alone (keeping the key, whatever it is) failed: %q %v", problem, err)
	}
}

// Made-up keys shaped as each provider's real ones are (never real keys, and
// without the markers secret scanners look for).
var realShaped = map[string][]string{
	"deepseek": {"sk-0123456789abcdef0123456789abcdef", "sk-test-0000aaaa1111bbbb"},
	"claude": {
		"sk-ant-api03-made-up-test-key-0000aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff6666gggg7777hhhh8888iiii_jjjj",
		"sk-ant-api03-synthetic-0000aaaa",
	},
	"openai": {
		"sk-proj-made-up-test-key-0000aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff6666gggg7777_hhhh8888iiii9999jjjj",
		"sk-svcacct-made-up-test-key-0000aaaa1111bbbb",
		"sk-None-made-up-test-key-0000aaaa1111bbbb",
		"sk-madeUpTestKey0000aaaa1111bbbb2222cccc3333dddd", // the older kind: letters and digits
	},
	"qwen": {"sk-0123456789abcdef0123456789abcdef", "sk-sp-0123456789abcdef0123456789ab"},
}

func TestKeysShapedAsTheProvidersAreAccepted(t *testing.T) {
	for provider, keys := range realShaped {
		for _, key := range keys {
			if problem := KeyFormatProblem(provider, key); problem != "" {
				t.Errorf("%s refused %q: %s", provider, key, problem)
			}
		}
	}
}

func TestKeysNoProviderIssuesAreRefusedSayingWhy(t *testing.T) {
	cases := []struct{ provider, key, want string }{
		{"deepseek", "12345678901234567890", "This doesn't look like a DeepSeek API key: they start with sk-. Copy it again from platform.deepseek.com > API keys."},
		{"deepseek", "", "they start with sk-"},
		{"qwen", "SK-0123456789abcdef0123456789abcdef", "they start with sk-. Copy it again from Alibaba Cloud Model Studio > API keys."},
		{"claude", "sk-0123456789abcdef0123456789abcdef", "This doesn't look like a Claude API key: they start with sk-ant-. Copy it again from platform.claude.com > API keys."},
		{"openai", "sk-proj-made up-test-key-0000", "An OpenAI API key has no spaces or other symbols in it. Copy it again from platform.openai.com > API keys."},
		{"deepseek", "sk-0123456789abcdef\n0123456789abcdef", "no spaces or other symbols"},
		{"qwen", "sk-0123456789abcdéf0123456789abcdef", "no spaces or other symbols"},
		{"deepseek", "sk-0123456789abcdef.0123456789abcdef", "A DeepSeek API key has only letters, digits, - and _ in it."},
		{"deepseek", "sk-12345", "This is too short to be a DeepSeek API key. Copy it again from platform.deepseek.com > API keys."},
		{"deepseek", "sk-", "This is too short to be a DeepSeek API key."},
		{"claude", "sk-ant-", "This is too short to be a Claude API key."},
		{"deepseek", "sk-ant-api03-synthetic-0000aaaa", "This is a Claude API key: save it under Claude, or copy a DeepSeek key from platform.deepseek.com > API keys."},
		{"openai", "sk-ant-api03-synthetic-0000aaaa", "This is a Claude API key: save it under Claude, or copy an OpenAI key from platform.openai.com > API keys."},
		{"claude", "sk-proj-made-up-test-key-0000aaaa1111bbbb", "This is an OpenAI API key: save it under ChatGPT, or copy a Claude key from platform.claude.com > API keys."},
		{"qwen", "sk-svcacct-made-up-test-key-0000aaaa1111bbbb", "This is an OpenAI API key: save it under ChatGPT"},
		{"claude", "sk-ant-admin01-made-up-test-key-0000aaaa1111bbbb", "This is an admin key, which manages the account but cannot use the AI. Create an API key at platform.claude.com > API keys and save that."},
		{"claude", "sk-ant-oat01-made-up-test-key-0000aaaa1111bbbb", "a sign-in token for Claude's own apps, not an API key"},
		{"openai", "sk-admin-made-up-test-key-0000aaaa1111bbbb", "This is an admin key"},
		{"deepseek", "sk-" + strings.Repeat("a", 500), "too long"},
	}
	for _, c := range cases {
		got := KeyFormatProblem(c.provider, c.key)
		if !strings.Contains(got, c.want) {
			t.Errorf("%s %q: got %q, want %q", c.provider, c.key, got, c.want)
		}
		if len(c.key) > 8 && strings.Contains(got, c.key[3:]) {
			t.Errorf("%s: the message repeats the key: %q", c.provider, got)
		}
	}
}

func TestCheckFailedMessage(t *testing.T) {
	refused := "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)"
	if got := CheckFailedMessage("deepseek", &refused); got != "DeepSeek refused this key when it was checked, so it cannot be used. "+
		"Copy a working key from platform.deepseek.com > API keys, save it, then choose DeepSeek again." {
		t.Errorf("refused: %q", got)
	}
	old := "the AI provider refused the API key: check it in Settings > AI provider" // checked before 1.253.10
	if got := CheckFailedMessage("openai", &old); !strings.HasPrefix(got, "ChatGPT refused this key") {
		t.Errorf("refused before: %q", got)
	}
	credit := "the AI provider account has no credit left: top it up, or switch provider"
	if got := CheckFailedMessage("qwen", &credit); got != "Qwen cannot be used until its check passes: "+
		"the AI provider account has no credit left: top it up, or switch provider. Fix that and press Check, then choose Qwen again." {
		t.Errorf("no credit: %q", got)
	}
	model := "the AI provider does not offer the model 'x': change it in Settings > AI provider"
	if got := CheckFailedMessage("claude", &model); !strings.Contains(got, "passes: the AI provider does not offer the model 'x'. Fix") {
		t.Errorf("model: %q", got)
	}
	if got := CheckFailedMessage("claude", nil); !strings.Contains(got, "the provider did not answer") {
		t.Errorf("no message: %q", got)
	}
}

func TestHint(t *testing.T) {
	if got := Hint("sk-abcdef1234"); got != "…1234" {
		t.Errorf("Hint = %q", got)
	}
	if got := Hint("abc"); got != "…" {
		t.Errorf("a short key showed %q", got)
	}
}

func TestPick(t *testing.T) {
	entries := []Entry{{Provider: "claude", Model: "claude-opus-5-5", SealedKey: "v1.x"}}
	cases := []struct {
		choice   string
		serverOn bool
		want     string
		on       bool
	}{
		{"", true, "", true},       // no choice yet: the server's own
		{"", false, "", false},     // ... which is off
		{"server", true, "", true}, //
		{"off", true, "", false},   // switched off although the server has one
		{"claude", false, "claude", true},
		{"openai", true, "", false}, // chosen but no key: off, not the server's
	}
	for _, c := range cases {
		e, on := Pick(c.choice, c.serverOn, entries)
		got := ""
		if e != nil {
			got = e.Provider
		}
		if got != c.want || on != c.on {
			t.Errorf("Pick(%q, %v) = %q %v, want %q %v", c.choice, c.serverOn, got, on, c.want, c.on)
		}
	}
}
