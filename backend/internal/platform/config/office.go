package config

// Office is the Word-like editor formatted CVs are edited in (ONLYOFFICE Docs,
// a container of its own; docs/playbooks/deploy-to-a-server.md). Off when URL
// is empty: CV Studio formatted CVs are then edited on their page.
type Office struct {
	// URL is how this API reaches the editor, to fetch a saved file from it
	// (e.g. http://office inside Docker); never a browser's address.
	URL string // HP_OFFICE_URL
	// Path is where browsers load the editor on this site's own address
	// (Caddy passes it to the editor), e.g. /office/.
	Path string // HP_OFFICE_PATH
	// JWTSecret signs what goes between the editor and this API: the same
	// secret as the editor's (its JWT_SECRET), at least 32 characters.
	JWTSecret []byte // HP_OFFICE_JWT_SECRET
}

// Enabled says whether formatted CVs are edited in the Word-like editor.
func (o Office) Enabled() bool { return o.URL != "" }
