package listfilter_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/listfilter"
)

func TestAListIsNarrowedOnlyWhenAsked(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	nobody := listfilter.Holding(func(context.Context, pgx.Tx, authz.Principal) ([]string, error) { return nil, nil })
	ids, err := nobody.IDs(ctx, nil, authz.Principal{}, false)
	require.NoError(t, err)
	assert.Nil(t, ids, "not asked: every record")
	ids, err = nobody.IDs(ctx, nil, authz.Principal{}, true)
	require.NoError(t, err)
	assert.Equal(t, []string{}, ids, "asked, and it holds of nobody: none, not all")

	var from time.Time
	touched := listfilter.InTouch(func(_ context.Context, _ pgx.Tx, _ authz.Principal, since time.Time) ([]string, error) {
		from = since
		return []string{"cand_1"}, nil
	})
	ids, err = touched.Within(ctx, nil, authz.Principal{}, nil)
	require.NoError(t, err)
	assert.Nil(t, ids)
	days := 90
	ids, err = touched.Within(ctx, nil, authz.Principal{}, &days)
	require.NoError(t, err)
	assert.Equal(t, []string{"cand_1"}, ids)
	assert.WithinDuration(t, time.Now().AddDate(0, 0, -90), from, 2*time.Hour)
}

func TestTwoNarrowingsLeaveThoseInBoth(t *testing.T) {
	t.Parallel()
	assert.Nil(t, listfilter.Both(nil, nil))
	assert.Equal(t, []string{"a"}, listfilter.Both(nil, []string{"a"}))
	assert.Equal(t, []string{"a"}, listfilter.Both([]string{"a"}, nil))
	assert.Equal(t, []string{"c", "a"}, listfilter.Both([]string{"c", "b", "a"}, []string{"a", "c"}))
	assert.Equal(t, []string{}, listfilter.Both([]string{"a"}, []string{}), "none, not all")
}

func TestAFilterSomeoneMayNotUseIsNotCounted(t *testing.T) {
	t.Parallel()
	n, err := listfilter.Counted(3, nil)
	require.NoError(t, err)
	assert.Equal(t, 3, *n)
	n, err = listfilter.Counted(0, listfilter.Needs(authz.Principal{}, "quietDays", "needs a role that may read notes", "notes:read"))
	require.NoError(t, err)
	assert.Nil(t, n)
	n, err = listfilter.Counted(0, apperr.NotFound("folder"))
	require.NoError(t, err)
	assert.Nil(t, n)
	_, err = listfilter.Counted(0, errors.New("the database is gone"))
	assert.Error(t, err)
}
