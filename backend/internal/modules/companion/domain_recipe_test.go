package companion

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The cases the companion's findrecipe.js and the AI worker's
// companion_fix_recipe.py answer too: the three never disagree on what a
// find recipe is.
func TestFindRecipesAreCheckedByTheCompanionsOwnRules(t *testing.T) {
	data, err := os.ReadFile("testdata/recipecases.json")
	require.NoError(t, err)
	var shared struct {
		Cases []struct {
			Name    string `json:"name"`
			Recipe  any    `json:"recipe"`
			Pairs   bool   `json:"pairs"`
			Invalid string `json:"invalid"`
			Skip    bool   `json:"skip"`
		} `json:"cases"`
	}
	require.NoError(t, json.Unmarshal(data, &shared))
	require.GreaterOrEqual(t, len(shared.Cases), 60)
	refused := 0
	for _, c := range shared.Cases {
		want := c.Invalid
		if c.Skip {
			want = recipeSkip
		}
		if want != "" {
			refused++
		}
		assert.Equal(t, want, CheckRecipe(c.Recipe, c.Pairs), c.Name)
	}
	assert.GreaterOrEqual(t, refused, 20)
}

func TestARecipeCanNeverDoAnythingButFind(t *testing.T) {
	for _, step := range []string{`{"click": "button"}`, `{"type": "hello"}`, `{"scroll": 1}`, `{"set": "x"}`, `{"eval": "alert(1)"}`, `{"fetch": "https://example.com"}`,
		`{"find": "h1", "click": true}`, `{"find": "a[href^='javascript:alert(1)']"}`, `{"find": "<script>"}`, `{"find": "a[style*='url(x)']"}`} {
		assert.NotEmpty(t, CheckRecipe(map[string]any(recipe(t, `{"v": 1, "from": "main", "steps": [`+step+`]}`)), false), step)
	}
	assert.NotEmpty(t, CheckRecipe(map[string]any(recipe(t, `{"v": 1, "from": "main", "steps": [{"find": "h1"}], "run": "x"}`)), false))
}
