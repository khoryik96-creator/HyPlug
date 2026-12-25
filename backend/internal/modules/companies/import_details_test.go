package companies

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestAnImportsDetailsAreOnlyThoseHyPlugTakes(t *testing.T) {
	of := func(s string) *string { return &s }
	good := importedValues(ImportedDetails{Category: of("signed_client"), Website: of("Northwind.example"), LinkedinURL: of("linkedin.com/company/northwind"),
		Size: of("small"), Phone: of(" 03-5555 1001 "), Address: of("1 Jalan Satu"), City: of("Ipoh"), Country: of("MY"), About: of(strings.Repeat("a", 5000))})
	assert.Equal(t, []string{"signed_client", "https://northwind.example", "https://www.linkedin.com/company/northwind", "small", "03-5555 1001", "1 Jalan Satu", "Ipoh", "MY"},
		[]string{*good.Category, *good.Website, *good.LinkedinURL, *good.Size, *good.Phone, *good.Address, *good.City, *good.Country})
	assert.Len(t, *good.About, 4000)

	bad := importedValues(ImportedDetails{Category: of("signed_client"), Website: of("n/a"), LinkedinURL: of("see their page"), Size: of("huge"),
		Phone: of(strings.Repeat("1", 41)), Address: of(strings.Repeat("a", 501)), City: of(" "), Country: of("Malaysia")})
	assert.Equal(t, []*string{nil, nil, nil, nil, nil, nil, nil},
		[]*string{bad.Website, bad.LinkedinURL, bad.Size, bad.Phone, bad.Address, bad.City, bad.Country}, "one it refuses is left out")
	assert.Equal(t, "signed_client", *bad.Category, "the others stay")
}

func TestAnImportsPlaceIsNeverMixedWithAnother(t *testing.T) {
	of := func(s string) *string { return &s }
	assert.True(t, samePlace(nil, nil))
	assert.True(t, samePlace(nil, of("Ipoh")))
	assert.True(t, samePlace(of("shah alam "), of("Shah Alam")))
	assert.False(t, samePlace(of("Ipoh"), of("Shah Alam")))
	assert.False(t, samePlace(of("Ipoh"), nil), "it may be another")
}
