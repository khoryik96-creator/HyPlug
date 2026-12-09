// Package sealbox seals a secret a company saves (an API key) before it is
// stored, so a database dump or a backup does not give it away: AES-256-GCM,
// the key derived from a server secret with SHA-256, a random 12-byte nonce,
// and associated data naming what the secret is for (one sealed for one use
// or company cannot be passed off as another's). A sealed secret is "v1." +
// base64url(nonce || ciphertext || tag); the AI worker's
// hiringplug_ai.keys.open_key reads the same format.
package sealbox

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"strings"
)

// version starts every sealed secret, so the format can change later.
const version = "v1."

// ErrCannotOpen: the sealed secret is not one this server's secret sealed
// for this use (the server secret changed, or it was sealed for another).
var ErrCannotOpen = errors.New("the saved key cannot be opened (the server's key secret changed): save the key again")

func aead(secret []byte) (cipher.AEAD, error) {
	sum := sha256.Sum256(secret)
	block, err := aes.NewCipher(sum[:])
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// Seal encrypts plain for associated (what it is for), with a nonce read from random.
func Seal(random io.Reader, secret []byte, associated, plain string) (string, error) {
	gcm, err := aead(secret)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(random, nonce); err != nil {
		return "", fmt.Errorf("seal: %w", err)
	}
	out := gcm.Seal(nonce, nonce, []byte(plain), []byte(associated))
	return version + base64.RawURLEncoding.EncodeToString(out), nil
}

// Open decrypts what Seal sealed for associated.
func Open(secret []byte, associated, sealed string) (string, error) {
	gcm, err := aead(secret)
	if err != nil {
		return "", err
	}
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(sealed, version))
	if err != nil || !strings.HasPrefix(sealed, version) || len(raw) < gcm.NonceSize() {
		return "", ErrCannotOpen
	}
	plain, err := gcm.Open(nil, raw[:gcm.NonceSize()], raw[gcm.NonceSize():], []byte(associated))
	if err != nil {
		return "", ErrCannotOpen
	}
	return string(plain), nil
}
