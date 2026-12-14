package documents

import (
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func TestAPlaceIsReadFromItsQuoteWithItsCountryAdded(t *testing.T) {
	for _, c := range []struct {
		value, quote string
		ok           bool
	}{
		// As written, or tidied: postcodes, units and a state's title left out.
		{"Ipoh, Perak, Malaysia", "Ipoh, Perak, Malaysia", true},
		{"Kajang, Selangor, Malaysia", "No. 5, Jalan Contoh 3/2, 43000 Kajang, Selangor Darul Ehsan, Malaysia", true},
		{"Kuala Lumpur, Malaysia", "Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia", true},
		{"Tampines, Singapore", "Blk 123 Tampines Street 11, #05-67, Singapore 521123", true},
		// The country the CV leaves out, from its state or town.
		{"Shah Alam, Selangor, Malaysia", "Shah Alam, Selangor", true},
		{"Cheras, Kuala Lumpur, Malaysia", "Cheras, Wilayah Persekutuan Kuala Lumpur", true},
		{"Kuala Lumpur, Malaysia", "58000 Kuala Lumpur", true},
		{"Tampines, Singapore", "Tampines", true},
		{"Singapore", "Based in Singapore", true},
		// Nothing else added, nor reordered.
		{"Shah Alam, Selangor, Singapore", "Shah Alam, Selangor", false},
		{"Tampines, Malaysia", "Tampines", false},
		{"Pune, Maharashtra, India", "Pune, Maharashtra", false},
		{"Shah Alam, Penang, Malaysia", "Shah Alam, Selangor", false},
		{"Selangor, Shah Alam", "Shah Alam, Selangor", false},
		{"Malaysia", "Shah Alam, Selangor", false}, // a country alone is no place read
		{"", "Shah Alam, Selangor", false},
	} {
		assert.Equal(t, c.ok, ValueFromQuote(FieldPlace, c.value, c.quote), "%q from %q", c.value, c.quote)
	}
}

// A CV's location keeps the country the reader added ("Shah Alam,
// Selangor" read as "Shah Alam, Selangor, Malaysia"), not dropped as
// unreadable from its quote.
func TestALocationWithItsCountryAddedIsKept(t *testing.T) {
	text := "NUR AISYAH BINTI MOHD ZAKI\n012-345 6702 | aisyah@example.com | Shah Alam, Selangor\n"
	place := api.SourcedText{Value: "Shah Alam, Selangor, Malaysia", Quote: "Shah Alam, Selangor"}
	got := groundProfile(text, "", api.ParsedProfile{Location: nullable.NewNullableWithValue(place)})
	assert.Equal(t, "Shah Alam, Selangor, Malaysia", got.Location.MustGet().Value)
	elsewhere := api.SourcedText{Value: "Shah Alam, Selangor, Indonesia", Quote: "Shah Alam, Selangor"}
	got = groundProfile(text, "", api.ParsedProfile{Location: nullable.NewNullableWithValue(elsewhere)})
	assert.True(t, got.Location.IsNull()) // dropped: no place of Indonesia in the quote
}
