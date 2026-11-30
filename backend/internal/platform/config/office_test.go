package config

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTheWordEditorIsOffUnlessItsAddressIsSet(t *testing.T) {
	db := "postgres://u:p@localhost:5432/hp"
	c, err := Load(env(map[string]string{"HP_DATABASE_URL": db}))
	require.NoError(t, err)
	assert.False(t, c.Office.Enabled())
	assert.Equal(t, "/office/", c.Office.Path)

	c, err = Load(env(map[string]string{
		"HP_DATABASE_URL": db, "HP_OFFICE_URL": "http://office/", "HP_OFFICE_JWT_SECRET": "a-shared-secret-of-at-least-32-chars",
	}))
	require.NoError(t, err)
	assert.True(t, c.Office.Enabled())
	assert.Equal(t, "http://office", c.Office.URL)

	_, err = Load(env(map[string]string{"HP_DATABASE_URL": db, "HP_OFFICE_URL": "http://office", "HP_OFFICE_JWT_SECRET": "short"}))
	require.Error(t, err)
	assert.Contains(t, err.Error(), "HP_OFFICE_JWT_SECRET must be at least 32 characters")
	assert.NotContains(t, err.Error(), "short", "the secret never appears in an error")

	_, err = Load(env(map[string]string{"HP_DATABASE_URL": db, "HP_OFFICE_PATH": "office"}))
	require.Error(t, err)
	assert.Contains(t, err.Error(), "HP_OFFICE_PATH must start and end with /")
}
