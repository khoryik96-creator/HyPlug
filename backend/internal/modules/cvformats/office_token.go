package cvformats

// What goes between HyPlug and the Word-like editor (ONLYOFFICE Docs) is
// signed with the secret they share (HP_OFFICE_JWT_SECRET, the editor's
// JWT_SECRET), HS256: the editor's configuration (it checks the token against
// it), HyPlug's own short tokens on the links the editor calls (the file,
// where to send it back), and the editor's calls back (refused unsigned).

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	officeIssuer = "hyplug"
	// audOfficeFile and audOfficeCallback: a token for one link is never
	// taken for the other.
	audOfficeFile     = "hyplug-office-file"
	audOfficeCallback = "hyplug-office-callback"
	// The editor fetches the file as it opens it.
	officeFileTTL = time.Hour
	// It sends it back when the last person editing closes it (an editor
	// left open for days included); the call itself is signed by the editor.
	officeCallbackTTL = 7 * 24 * time.Hour
	// The editor's configuration is taken for a day: one copied from a
	// browser does not open the CV again later.
	officeConfigTTL = 24 * time.Hour
)

// linkKey signs HyPlug's own links (the file, where to send it back): a key
// of their own, made from the shared secret, so a token the editor signs is
// never taken for one of them, nor the other way round.
func linkKey(secret []byte) []byte {
	m := hmac.New(sha256.New, secret)
	_, _ = m.Write([]byte("hyplug office links"))
	return m.Sum(nil)
}

// officeClaims are HyPlug's own: which company's document, the edit's key
// in the editor, and who opened it.
type officeClaims struct {
	Tenant   string `json:"tid"`
	Document string `json:"did"`
	Key      string `json:"key"`
	User     string `json:"uid,omitempty"`
	jwt.RegisteredClaims
}

func signOffice(secret []byte, aud, tenant, document, key, user string, ttl time.Duration, now time.Time) (string, error) {
	c := officeClaims{Tenant: tenant, Document: document, Key: key, User: user, RegisteredClaims: jwt.RegisteredClaims{
		Issuer: officeIssuer, Audience: jwt.ClaimStrings{aud},
		IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
	}}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(linkKey(secret))
}

// readOffice checks one of HyPlug's own tokens for the link aud.
func readOffice(secret []byte, aud, token string, now time.Time) (officeClaims, error) {
	var c officeClaims
	key := linkKey(secret)
	_, err := jwt.ParseWithClaims(token, &c, func(*jwt.Token) (any, error) { return key, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}), jwt.WithIssuer(officeIssuer),
		jwt.WithAudience(aud), jwt.WithExpirationRequired(), jwt.WithTimeFunc(func() time.Time { return now }))
	if err != nil {
		return officeClaims{}, err
	}
	if c.Tenant == "" || c.Document == "" || c.Key == "" {
		return officeClaims{}, errors.New("office token without its document")
	}
	return c, nil
}

// signConfig signs the editor's configuration, for a day: the editor opens
// only a configuration whose token says the same.
func signConfig(secret []byte, config map[string]any, now time.Time) (string, error) {
	claims := jwt.MapClaims{"iat": now.Unix(), "exp": now.Add(officeConfigTTL).Unix()}
	for k, v := range config {
		claims[k] = v
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(secret)
}

// officeCallback is what the editor says about a document it edits.
type officeCallback struct {
	Key    string   `json:"key"`
	Status int      `json:"status"` // 1 edited, 2 ready to save, 3 save failed, 4 closed unchanged, 6/7 forced save
	URL    string   `json:"url"`
	Users  []string `json:"users"`
}

// Statuses the editor sends (ONLYOFFICE Docs' callback).
const (
	officeEditing      = 1
	officeReadyToSave  = 2
	officeSaveFailed   = 3
	officeClosedAsWas  = 4
	officeForcedSave   = 6
	officeForcedFailed = 7
)

// callbackFrom reads the editor's call back from its signature, never from
// the unsigned body: the token in the body (signing the call itself), or
// the one in the Authorization header (signing it under "payload"); a token
// with no expiry is not taken (the editor's last a few minutes).
func callbackFrom(secret []byte, body []byte, authorization string, now time.Time) (officeCallback, error) {
	var raw struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(body, &raw)
	token, header := raw.Token, false
	if token == "" {
		token, header = strings.TrimSpace(strings.TrimPrefix(authorization, "Bearer ")), true
	}
	if token == "" {
		return officeCallback{}, errors.New("the editor's call back is not signed")
	}
	claims := jwt.MapClaims{}
	if _, err := jwt.ParseWithClaims(token, claims, func(*jwt.Token) (any, error) { return secret, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}), jwt.WithExpirationRequired(),
		jwt.WithTimeFunc(func() time.Time { return now })); err != nil {
		return officeCallback{}, fmt.Errorf("the editor's call back: %w", err)
	}
	var signed any = map[string]any(claims)
	if header {
		signed = claims["payload"]
	}
	data, err := json.Marshal(signed)
	if err != nil {
		return officeCallback{}, err
	}
	var cb officeCallback
	if err := json.Unmarshal(data, &cb); err != nil || cb.Key == "" {
		return officeCallback{}, errors.New("the editor's call back says no document")
	}
	return cb, nil
}
