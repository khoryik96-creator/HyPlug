package app_test

import (
	"fmt"
	"testing"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestZZDebug(t *testing.T) {
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c, doc := readTwoPhonesCV(t, a, token)
	fmt.Printf("phone=%v email=%v title=%v loc=%v\n", c.Phone, c.Email, c.CurrentTitle, c.Location)
	d := getDocument(t, a, token, doc.Id)
	fmt.Printf("status=%v parse=%v err=%v\n", d.Status, d.ParseStatus, d.ParseError)
	p := d.ParsedProfile.MustGet()
	fmt.Printf("phone=%v dropped=%d two=%v\n", p.Phone, p.Dropped, p.ReadTwoWays)
}
