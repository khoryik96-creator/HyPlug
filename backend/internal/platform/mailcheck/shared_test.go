package mailcheck

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestSharedAddressesAreNoOnesOwn(t *testing.T) {
	for _, a := range []string{
		"applications@jobadder.com", "Applications@JobAdder.com", "notify@mail.jobstreet.com", "x7f3k2@indeedemail.com",
		"careers@bluewater.example", "no-reply@northwind.example", "noreply-12123@ats.example", "applications+12123@agency.example",
		"jobs-listings@linkedin.com", "hr@northwind.example",
	} {
		assert.True(t, Shared(a), a)
	}
	for _, a := range []string{
		"lutz.koller@gmail.com", "dana.lim@example.com", "job.seeker@gmail.com", "careerist@yahoo.com", "hrithik@example.com",
		"mei@jobadder.com.fake.example", "", "not-an-address",
	} {
		assert.False(t, Shared(a), a)
	}
}
