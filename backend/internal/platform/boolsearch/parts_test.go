package boolsearch

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPartsAreWhatABooleanAsksForWithTheirAlternatives(t *testing.T) {
	for in, want := range map[string][][]string{
		`"business analyst"`:                             {{"business analyst"}},
		`business analyst* sql`:                          {{"business"}, {"analyst*"}, {"sql"}},
		`"SAP FICO" AND (consultant OR analyst)`:         {{"sap fico"}, {"consultant", "analyst"}},
		`"finance controller" OR "financial controller"`: {{"finance controller", "financial controller"}},
		`(data AND engineer) OR "etl developer"`:         {{"data engineer", "etl developer"}},
		`"project manager" NOT (intern OR trainee)`:      {{"project manager"}},
		`data NEAR/3 engineer AND snowflake`:             {{"data engineer"}, {"snowflake"}},
	} {
		q, err := Parse(in)
		require.NoError(t, err, in)
		assert.Equal(t, want, q.Parts(), in)
	}
	assert.Nil(t, Query{}.Parts())
}
