package identity

// Sign in with Microsoft: the rules, as pure functions (unit tested).

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"slices"
	"strings"
)

// Why signing in with Microsoft did not work (details.reason of
// MICROSOFT_SIGN_IN_FAILED). Nothing more precise is ever said: not whether
// a team member was deactivated, nor anything Microsoft answered.
const (
	ReasonNotOnTeam         = "not_on_team"
	ReasonOtherOrganisation = "other_organisation"
	ReasonPersonalAccount   = "personal_account"
	ReasonConnectFirst      = "connect_first"
	ReasonFailed            = "failed"
)

// Why connecting a Microsoft account (Your account) did not work
// (details.reason of MICROSOFT_CONNECT_FAILED), besides the reasons above.
const (
	ReasonAlreadyConnected = "already_connected"
	ReasonLinkedElsewhere  = "linked_elsewhere"
	// ReasonOtherAddress: an invitation that went from the inviter's own
	// mailbox (InvitationAddressMatches) was used with another address's account.
	ReasonOtherAddress = "other_address"
)

// InvitationAddressMatches reports whether a Microsoft account may accept
// an invitation sent to email that went deliveredVia. One that went from
// someone's own mailbox may have been read there (a copy kept, a delegate,
// a mail app), so only an account whose verified addresses (entra
// Identity.Addresses: its sign-in name, and its email when its domain is
// verified, a member's only) include the one invited may accept it. One
// from the server's mail, or passed on by whoever invited, links whatever
// account opens it (someone whose sign-in name is not their HyPlug email).
func InvitationAddressMatches(deliveredVia, email string, addresses []string) bool {
	return deliveredVia != "mailbox" || slices.Contains(addresses, strings.ToLower(strings.TrimSpace(email)))
}

// BindingMatches reports whether binding is the value whose SHA-256 (hex)
// the sign-in was started with, in the same browser tab.
func BindingMatches(bindingHash, binding string) bool {
	if len(binding) < 32 {
		return false
	}
	sum := sha256.Sum256([]byte(binding))
	return subtle.ConstantTimeCompare([]byte(hex.EncodeToString(sum[:])), []byte(bindingHash)) == 1
}

// MicrosoftAccount is a team member a Microsoft account may sign in as.
type MicrosoftAccount struct {
	TenantID, TenantName, Slug, UserID string
	Linked                             bool // matched by the account linked to them, not by an address
	Owner                              bool
	ConnectOnly                        bool // their Microsoft account was unlinked: linked again only on purpose
}

// MayLinkByAddress reports whether a Microsoft account may be linked to
// someone because its address is theirs: never to an owner, nor to someone
// whose account was unlinked (connectOnly). They link one on purpose: from
// Your account, or with an invitation or reconnect link.
func MayLinkByAddress(owner, connectOnly bool) bool {
	return !owner && !connectOnly
}

// ChooseMicrosoftAccounts narrows the team members a Microsoft account
// matches to those it may sign in as: at the company the sign-in was started
// for (tenantID, if any) and the company chosen (slug, if any). A company
// where it matches more than one person (its sign-in name and email are two
// people's) is left out: nobody can tell which they meant. Someone matched
// by an address only, who may not be linked that way (MayLinkByAddress), is
// left out too, and leftOut says so: they connect the account first.
func ChooseMicrosoftAccounts(found []MicrosoftAccount, tenantID, slug string) (out []MicrosoftAccount, leftOut bool) {
	slug = strings.ToLower(strings.TrimSpace(slug))
	perTenant := map[string]int{}
	for _, a := range found {
		perTenant[a.TenantID]++
	}
	for _, a := range found {
		if perTenant[a.TenantID] != 1 || (tenantID != "" && a.TenantID != tenantID) || (slug != "" && a.Slug != slug) {
			continue
		}
		if !a.Linked && !MayLinkByAddress(a.Owner, a.ConnectOnly) {
			leftOut = true
			continue
		}
		out = append(out, a)
	}
	return out, leftOut
}

// MicrosoftLinkState is whether a person's invitation link may be used with
// a password, given the company's Microsoft settings: "none" (Microsoft is
// off), "available" (either), or "required" (Microsoft only; owners may
// always use a password).
func MicrosoftLinkState(signInOn, required bool, role string) string {
	switch {
	case !signInOn:
		return "none"
	case required && role != "owner":
		return "required"
	default:
		return "available"
	}
}

// PasswordRefused reports whether a password may not be used (signing in,
// resetting, choosing or changing one, or a session signed in with one):
// the company requires Microsoft and the person is not an owner.
func PasswordRefused(microsoftRequired bool, role string) bool {
	return microsoftRequired && role != "owner"
}
