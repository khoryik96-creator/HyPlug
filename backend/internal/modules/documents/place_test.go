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
		// Never a country besides one the place names, nor from a street named after a town or state.
		{"United Kingdom, Singapore", "14 Woodlands Road, Leeds, United Kingdom", false},
		{"Napier, New Zealand, Singapore", "12 Marine Parade, Napier, New Zealand", false},
		{"Aktau, Kazakhstan, Singapore", "5 Marine Parade, Aktau, Kazakhstan", false},
		{"UK, Singapore", "88 Jurong Street, Manchester M1 2AB, UK", false},
		{"3 Bedok Close, Perth WA 6000, Singapore", "3 Bedok Close, Perth WA 6000", false},
		{"1 Malacca Street, Raffles Place, Malaysia", "1 Malacca Street, Raffles Place", false},
		{"Perth WA, Singapore", "3 Bedok Close, Perth WA 6000", false},
		{"Kuala Lumpur, Malaysia", "Jalan Ipoh, Kuala Lumpur", true},
		{"Bedok Reservoir, Singapore", "Bedok Reservoir", true},
		{"Puchong, Malaysia", "No 3, Jalan Kenari, 47100 Puchong", true},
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

// A line of work history copied word for word is no place where someone
// lives, though each of its parts is text of its quote: it is dropped, and
// a place or an address as CVs write them is kept.
func TestALineOfWorkHistoryIsNoPlace(t *testing.T) {
	bullet := "• Launched Northwind Pay in, the first corporate internet banking to use Malaysia's Digital ID"
	for _, c := range []struct {
		value string
		ok    bool
	}{
		{bullet, false},
		{"Launched Northwind Pay in, the first corporate internet banking to use Malaysia's Digital ID", false},
		{"LAUNCHED NORTHWIND PAY IN, THE FIRST CORPORATE INTERNET BANKING TO USE MALAYSIA'S DIGITAL ID", false},
		{"- Led a team of five in Kuala Lumpur", false},
		{"Willing to relocate to Singapore", false},
		{"dana.lim@example.com, Kuala Lumpur", false},
		{"Bandar Baru Bangi, Selangor, Malaysia", true},
		{"Taman Tun Dr Ismail, Kuala Lumpur", true},
		{"Trinidad and Tobago", true},
		{"Federal Territory of Labuan, Malaysia", true},
		{"No. 8, Jalan Teluk Cempedak, 25050 Kuantan, Pahang", true},
		{"No: 12 Jalan Contoh 50450 Kuala Lumpur", true},
		{"Lot 5, Jalan 1/2, off Jalan Klang Lama, 58000 Kuala Lumpur", true},
		{"KUALA LUMPUR, MALAYSIA", true},
		// A small word in a place's own name: one is a name, two are a sentence.
		{"Barrow-in-Furness, United Kingdom", true},
		{"Stoke-by-Nayland", true},
		{"Sankt Johann in Tirol, Austria", true},
		{"Stow on the Wold", true},
		{"Kuala Lumpur with my family", false},
	} {
		assert.Equal(t, c.ok, ValueFromQuote(FieldPlace, c.value, c.value), "%q", c.value)
	}
	text := "DANA LIM\n012-345 6702 | dana.lim@example.com\nEXPERIENCE\n" + bullet + " for its business clients.\n"
	place := api.SourcedText{Value: bullet, Quote: bullet}
	got := groundProfile(text, "", api.ParsedProfile{Location: nullable.NewNullableWithValue(place)})
	assert.True(t, got.Location.IsNull()) // dropped: "Lives in" stays empty
}
