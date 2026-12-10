// Settings › Integrations: internet search for job ads. An owner or admin
// chooses Off, Free (HyPlug's own leads only) or a search API with the
// company's own key (sealed on the server: only its last characters are ever
// shown), and a monthly cap on searches. Test makes one search (counted).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, unwrap } from "../api/client";
import { formatWhen, keysOf } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { isSearchAPI, leadSearchSettingsKey, SEARCH_PROVIDER, SEARCH_PROVIDER_HELP, type SearchProvider, type SearchSettings, usedText } from "./leadSearchLabels";
import "./lead-search.css";

export function LeadSearchSettings() {
  const settings = useQuery({ queryKey: leadSearchSettingsKey, queryFn: async () => unwrap(await api.GET("/v1/lead-search/settings")) });
  const saved = settings.data;
  return (
    <section className="panel lead-search-settings" aria-labelledby="lead-search-heading">
      <div className="row spread">
        <h3 id="lead-search-heading">Internet search for job leads</h3>
        {saved && <span className={saved.internet ? "badge lead-search-on" : "badge"}>{saved.internet ? `On: ${SEARCH_PROVIDER[saved.provider]}` : SEARCH_PROVIDER[saved.provider]}</span>}
      </div>
      <p className="muted small">
        Job leadsJob leads&apos; <strong>Search the internet</strong>apos; <strong>Find on JobStreet</strong> and Lead finder look for job ads with the search service chosen here, using your company&apos;s
        own account. Only direct ads are kept (no listings or articles), and only the ones a recruiter picks become leads.
      </p>
      {saved ? <SettingsForm key={`${saved.provider}-${String(saved.monthlyCap)}`} saved={saved} />
        : settings.error ? <ErrorMessage error={settings.error} /> : <p className="muted small" role="status">Loading…</p>}
    </section>
  );
}

function SettingsForm({ saved }: { saved: SearchSettings }) {
  const queryClient = useQueryClient();
  const [provider, setProvider] = useState<SearchProvider>(saved.provider);
  const [cap, setCap] = useState(String(saved.monthlyCap));
  const [key, setKey] = useState("");
  const keyOf = (p: SearchProvider) => saved.keys.find((k) => k.provider === p);
  const stored = (s: SearchSettings) => { queryClient.setQueryData(leadSearchSettingsKey, s); setKey(""); };
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PUT("/v1/lead-search/settings", { body: {
      provider, monthlyCap: Number(cap), apiKey: isSearchAPI(provider) && key.trim() ? key.trim() : undefined,
    } })),
    onSuccess: stored,
  });
  const remove = useMutation({
    mutationFn: async (p: SearchProvider) => unwrap(await api.DELETE("/v1/lead-search/settings/keys/{leadSearchProvider}", { params: { path: { leadSearchProvider: p } } })),
    onSuccess: stored,
  });
  const test = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/lead-search/settings/test")),
    onSettled: async () => { await queryClient.invalidateQueries({ queryKey: leadSearchSettingsKey }); },
  });
  const capNumber = Number(cap);
  const capOK = Number.isInteger(capNumber) && capNumber >= 1 && capNumber <= 100_000;
  const needsKey = isSearchAPI(provider) && !keyOf(provider) && key.trim() === "";
  const changed = provider !== saved.provider || capNumber !== saved.monthlyCap || key.trim() !== "";
  const savedKey = keyOf(provider);

  return (
    <>
      <fieldset className="lead-search-providers">
        <legend>Search with</legend>
        {keysOf(SEARCH_PROVIDER).map((p) => (
          <label key={p} className={provider === p ? "lead-search-provider on" : "lead-search-provider"}>
            <input type="radio" name="lead-search-provider" value={p} checked={provider === p} onChange={() => { setProvider(p); }} />
            <span><strong>{SEARCH_PROVIDER[p]}</strong>{keyOf(p) && <span className="muted small"> · key saved</span>}
              <span className="muted small lead-search-help">{SEARCH_PROVIDER_HELP[p]}</span></span>
          </label>
        ))}
      </fieldset>
      {isSearchAPI(provider) && (
        <div className="lead-search-key">
          {savedKey && (
            <p className="small">Saved key <code>{savedKey.hint}</code> <span className="muted">({formatWhen(savedKey.savedAt)})</span>{" "}
              <button type="button" className="link small" disabled={remove.isPending} onClick={() => { remove.mutate(provider); }}>Remove key</button></p>
          )}
          {saved.keysSupported ? (
            <label className="field">{savedKey ? `Replace the ${SEARCH_PROVIDER[provider]} API key` : `${SEARCH_PROVIDER[provider]} API key`}
              <input type="password" autoComplete="off" spellCheck={false} value={key} maxLength={500} placeholder="Paste the key from your account"
                onChange={(e) => { setKey(e.target.value); }} />
            </label>
          ) : (
            <p className="error small">This server cannot store search keys yet: whoever runs it sets HP_AI_KEYS_SECRET (a random secret of 32+ characters) and restarts it.</p>
          )}
        </div>
      )}
      <div className="row lead-search-cap">
        <label className="field">Searches a month, at most
          <input type="number" min={1} max={100000} value={cap} onChange={(e) => { setCap(e.target.value); }} />
        </label>
        <p className="small" role="status">{usedText(saved)}. Each query to the provider counts; a Job leads search makes up to 4, a Lead finder search up to 12.</p>
      </div>
      <div className="row lead-search-actions">
        <button type="button" className="primary" disabled={!changed || !capOK || needsKey || save.isPending} onClick={() => { save.mutate(); }}>
          {save.isPending ? "Saving…" : "Save"}
        </button>
        {saved.internet && (
          <button type="button" disabled={test.isPending || changed} onClick={() => { test.mutate(); }}>{test.isPending ? "Testing…" : "Test"}</button>
        )}
        {needsKey && <span className="muted small">Paste the key to save {SEARCH_PROVIDER[provider]}.</span>}
        {!capOK && <span className="error small">The cap is a whole number from 1 to 100,000.</span>}
      </div>
      {test.data && <p className="lead-search-test-ok small" role="status">✓ {test.data.message} ({test.data.results} results; one search used.)</p>}
      <ErrorMessage error={save.error ?? remove.error ?? test.error} />
    </>
  );
}
