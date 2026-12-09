package leads

// How a company searches the internet for job ads: the provider (off, free,
// or a search API with the company's own key, sealed), a monthly cap, and
// this month's searches. Each search is counted in a short transaction of
// its own before it is made, so the cap holds however many run at once.

import (
	"context"
	"crypto/rand"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/sealbox"
)

// SearchConfig is how the server searches the internet for job ads.
type SearchConfig struct {
	KeysSecret []byte         // seals the companies' keys (HP_AI_KEYS_SECRET); empty: none can be saved
	Client     SearchClient   // the search APIs (their addresses can be changed for tests only)
	Zone       *time.Location // the month is counted in the agency's time zone
}

// DefaultMonthlyCap is a company's cap until it sets one.
const DefaultMonthlyCap = 200

// SearchSettings are a company's search settings as shown (never a key).
type SearchSettings struct {
	Provider        string
	MonthlyCap      int
	Used            int
	Keys            []store.SearchKeysRow // only for those who may manage integrations
	KeysSupported   bool
	InternetEnabled bool
}

// searchAccess is what a search needs: the provider, its key (opened) and the cap.
type searchAccess struct {
	provider, key string
	cap           int
}

func isSearchAPI(p string) bool {
	for _, a := range SearchAPIs {
		if a == p {
			return true
		}
	}
	return false
}

func (s *Service) month(t time.Time) time.Time {
	zone := s.search.Zone
	if zone == nil {
		zone = time.UTC
	}
	local := t.In(zone)
	return time.Date(local.Year(), local.Month(), 1, 0, 0, 0, 0, time.UTC)
}

func associatedKey(tenantID, provider string) string {
	return "hiringplug-search-key:" + tenantID + ":" + provider
}

func setting(ctx context.Context, q *store.Queries) (store.LeadSearchSetting, error) {
	row, err := q.GetSearchSetting(ctx)
	if database.IsNoRows(err) {
		return store.LeadSearchSetting{Provider: SearchOff, MonthlyCap: DefaultMonthlyCap}, nil
	}
	return row, err
}

func (s *Service) searchSettingsIn(ctx context.Context, tx pgx.Tx, p authz.Principal) (SearchSettings, error) {
	q := store.New(tx)
	row, err := setting(ctx, q)
	if err != nil {
		return SearchSettings{}, err
	}
	used, err := q.SearchesUsed(ctx, s.month(time.Now()))
	if err != nil {
		return SearchSettings{}, err
	}
	out := SearchSettings{Provider: row.Provider, MonthlyCap: int(row.MonthlyCap), Used: int(used), KeysSupported: len(s.search.KeysSecret) > 0,
		InternetEnabled: isSearchAPI(row.Provider)}
	if p.Can(api.PermissionIntegrationsManage) {
		if out.Keys, err = q.SearchKeys(ctx); err != nil {
			return SearchSettings{}, err
		}
	}
	return out, nil
}

// SearchSettings returns the company's search settings and this month's searches.
func (s *Service) SearchSettings(ctx context.Context, p authz.Principal) (SearchSettings, error) {
	var out SearchSettings
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = s.searchSettingsIn(ctx, tx, p)
		return err
	})
	return out, err
}

// checkSearchKey tidies a key typed in.
func checkSearchKey(key string) (string, error) {
	k := strings.TrimSpace(key)
	var errs apperr.FieldErrors
	switch {
	case len(k) < 8 || len(k) > 500:
		errs.Add("apiKey", "must be the provider's API key")
	case strings.ContainsFunc(k, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) || r > unicode.MaxASCII }):
		errs.Add("apiKey", "must not contain spaces or other characters a key cannot have")
	}
	return k, errs.Err()
}

// keyHint is what is shown of a saved key: its last four characters.
func keyHint(key string) string { return "…" + key[len(key)-4:] }

// SaveSearchSettings chooses the provider and the cap and, when given,
// saves the provider's key (sealed). A search API needs its key saved.
func (s *Service) SaveSearchSettings(ctx context.Context, p authz.Principal, provider string, monthlyCap int, key *string) (SearchSettings, error) {
	if key != nil {
		if !isSearchAPI(provider) {
			return SearchSettings{}, apperr.Validation(apperr.FieldErrors{{Field: "apiKey", Message: "Off and Free take no key"}})
		}
		if len(s.search.KeysSecret) == 0 {
			return SearchSettings{}, apperr.New(api.ErrorCodeLEADSEARCHKEYSNOTSETUP,
				"This server cannot store search keys yet: ask whoever runs it to set HP_AI_KEYS_SECRET.")
		}
		k, err := checkSearchKey(*key)
		if err != nil {
			return SearchSettings{}, err
		}
		key = &k
	}
	var out SearchSettings
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		before, err := setting(ctx, q)
		if err != nil {
			return err
		}
		if key != nil {
			sealed, err := sealbox.Seal(rand.Reader, s.search.KeysSecret, associatedKey(p.TenantID, provider), *key)
			if err != nil {
				return err
			}
			if err := q.SaveSearchKey(ctx, store.SaveSearchKeyParams{Provider: provider, SealedKey: sealed, KeyHint: keyHint(*key)}); err != nil {
				return err
			}
		}
		if isSearchAPI(provider) {
			if _, err := q.GetSearchKey(ctx, provider); database.IsNoRows(err) {
				return apperr.New(api.ErrorCodeLEADSEARCHNOKEY, "Save an API key for "+ProviderName(provider)+" first.")
			} else if err != nil {
				return err
			}
		}
		if _, err := q.SaveSearchSetting(ctx, store.SaveSearchSettingParams{Provider: provider, MonthlyCap: int32(monthlyCap)}); err != nil { //nolint:gosec // at most 100,000
			return err
		}
		// Never the key, not even sealed: only whether it changed.
		if err := audit.Record(ctx, tx, audit.Entry{Action: "lead_search.settings_saved", EntityType: "lead_search_setting", EntityID: p.TenantID,
			Changes: map[string]any{
				"provider":   map[string]any{"from": before.Provider, "to": provider},
				"monthlyCap": map[string]any{"from": before.MonthlyCap, "to": monthlyCap},
				"keyChanged": key != nil,
			}}); err != nil {
			return err
		}
		out, err = s.searchSettingsIn(ctx, tx, p)
		return err
	})
	return out, err
}

// RemoveSearchKey deletes a provider's key; internet search turns off if it
// was the provider in use.
func (s *Service) RemoveSearchKey(ctx context.Context, p authz.Principal, provider string) (SearchSettings, error) {
	var out SearchSettings
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		n, err := q.DeleteSearchKey(ctx, provider)
		if err != nil {
			return err
		}
		if n > 0 {
			if row, err := setting(ctx, q); err != nil {
				return err
			} else if row.Provider == provider {
				if err := q.SetSearchProvider(ctx, SearchOff); err != nil {
					return err
				}
			}
			if err := audit.Record(ctx, tx, audit.Entry{Action: "lead_search.key_removed", EntityType: "lead_search_setting", EntityID: p.TenantID,
				Changes: map[string]any{"provider": provider}}); err != nil {
				return err
			}
		}
		out, err = s.searchSettingsIn(ctx, tx, p)
		return err
	})
	return out, err
}

// errSearchOff is why a search cannot be made: internet search is off.
func errSearchOff(provider string) error {
	if provider == SearchFree {
		return apperr.New(api.ErrorCodeLEADSEARCHNOTSETUP,
			"Internet search is set to Free: HyPlug looks only at the leads it has. An owner or admin can choose a search provider in Settings › Integrations.")
	}
	return apperr.New(api.ErrorCodeLEADSEARCHNOTSETUP,
		"Internet search is off. An owner or admin can choose a search provider in Settings › Integrations.")
}

// searchAccessIn reads, in the caller's transaction, the provider in use and
// its key (opened): ok is false when the company searches no search API.
// The key is read as the system (only those who manage integrations see it).
func (s *Service) searchAccessIn(ctx context.Context, tx pgx.Tx, tenantID string) (acc searchAccess, ok bool, err error) {
	q := store.New(tx)
	row, err := setting(ctx, q)
	if err != nil || !isSearchAPI(row.Provider) {
		return searchAccess{provider: row.Provider}, false, err
	}
	k, err := q.GetSearchKey(ctx, row.Provider)
	if database.IsNoRows(err) {
		return searchAccess{provider: row.Provider}, false, nil
	}
	if err != nil {
		return searchAccess{}, false, err
	}
	key, err := sealbox.Open(s.search.KeysSecret, associatedKey(tenantID, row.Provider), k.SealedKey)
	if err != nil {
		return searchAccess{provider: row.Provider}, false, apperr.New(api.ErrorCodeLEADSEARCHNOKEY,
			"The saved "+ProviderName(row.Provider)+" key cannot be opened on this server: save it again in Settings › Integrations.")
	}
	return searchAccess{provider: row.Provider, key: key, cap: int(row.MonthlyCap)}, true, nil
}

// useSearch counts one internet search in a short transaction of its own;
// false (and nothing counted) when the month's cap is reached.
func (s *Service) useSearch(ctx context.Context, p authz.Principal, limit int) (bool, error) {
	counted := false
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		_, err := store.New(tx).UseSearch(ctx, store.UseSearchParams{Month: s.month(time.Now()), Cap: int32(limit)}) //nolint:gosec // at most 100,000
		if database.IsNoRows(err) {
			return nil
		}
		counted = err == nil
		return err
	})
	return counted, err
}

func limitReached(limit int) error {
	return apperr.New(api.ErrorCodeLEADSEARCHLIMITREACHED,
		"This month's internet searches are used up ("+strconv.Itoa(limit)+"). An owner or admin can raise the cap in Settings › Integrations.")
}

// TestQuery is the one search the settings' Test makes.
const TestQuery = `"Software Engineer" Malaysia job`

// TestSearch makes one search with the saved provider and key (counted in
// the cap) and says how many results it gave; none is kept.
func (s *Service) TestSearch(ctx context.Context, p authz.Principal) (int, error) {
	var acc searchAccess
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var ok bool
		var err error
		if acc, ok, err = s.searchAccessIn(ctx, tx, p.TenantID); err == nil && !ok {
			if isSearchAPI(acc.provider) {
				return apperr.New(api.ErrorCodeLEADSEARCHNOKEY, "Save an API key for "+ProviderName(acc.provider)+" first.")
			}
			return errSearchOff(acc.provider)
		}
		return err
	})
	if err != nil {
		return 0, err
	}
	if counted, err := s.useSearch(ctx, p, acc.cap); err != nil {
		return 0, err
	} else if !counted {
		return 0, limitReached(acc.cap)
	}
	again := func() bool { counted, err := s.useSearch(ctx, p, acc.cap); return err == nil && counted }
	hits, searchErr := s.search.Client.Search(ctx, acc.provider, acc.key, TestQuery, 3, again) // no transaction open
	changes := map[string]any{"provider": acc.provider, "ok": searchErr == nil}
	if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_search.tested", EntityType: "lead_search_setting", EntityID: p.TenantID, Changes: changes})
	}); err != nil {
		return 0, err
	}
	if searchErr != nil {
		return 0, providerFailed(searchErr)
	}
	return len(hits), nil
}

// providerFailed is a provider's failure as the API reports it (in words
// that never hold the key).
func providerFailed(err error) error {
	msg := "The search provider did not answer."
	if pe, ok := err.(*ProviderError); ok { //nolint:errorlint // ours, never wrapped
		msg = pe.Message + "."
	}
	return apperr.New(api.ErrorCodeLEADSEARCHPROVIDERFAILED, msg)
}
