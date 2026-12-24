// Settings › LinkedIn companion › "When LinkedIn changes a page" (1.264.0):
// how far HyPlug goes by itself, chosen by an owner or admin. By default it
// tries a sure fix by itself and keeps it only when the reads work again.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { companionActionsKey } from "./companionReads";

type Mode = Schemas["CompanionSelfHealMode"];

const selfHealKey = ["companion", "self-heal"] as const;

const MODES: { mode: Mode; label: string; detail: string }[] = [
  { mode: "trial", label: "Try a fix by itself, and keep it if the reads work again (recommended)",
    detail: "Only a fix checked on several pages, for places that do not decide who is read. It is taken back by itself when reads do not improve, and you are told either way." },
  { mode: "suggest", label: "Only suggest a fix for me to apply", detail: "HyPlug makes and checks the fix; nothing changes until you apply it." },
  { mode: "off", label: "Do nothing until I ask", detail: "A fix is made only when you press Suggest a fix." },
];

export function SelfHealSetting() {
  const queryClient = useQueryClient();
  const setting = useQuery({ queryKey: selfHealKey, queryFn: async () => unwrap(await api.GET("/v1/companion/self-heal")) });
  const save = useMutation({
    mutationFn: async (mode: Mode) => unwrap(await api.PUT("/v1/companion/self-heal", { body: { mode, version: setting.data?.version ?? 0 } })),
    onSuccess: (data) => { queryClient.setQueryData(selfHealKey, data); },
    // Someone else may have changed it (what is shown is theirs then); turning it off ends a trial.
    onSettled: (_data, error) => Promise.all([
      queryClient.invalidateQueries({ queryKey: companionActionsKey }),
      error ? queryClient.invalidateQueries({ queryKey: selfHealKey }) : undefined,
    ]),
  });
  const data = setting.data;
  return (
    <section className="panel self-heal" aria-labelledby="self-heal">
      <h3 id="self-heal">When LinkedIn changes a page</h3>
      {setting.isError && <p className="error" role="alert">This choice could not be loaded.</p>}
      {!data && !setting.isError && <p className="muted">Loading…</p>}
      {data && (
        <>
          <p className="muted small">
            A read that keeps failing is looked at by itself: HyPlug finds a new way to read the page from private samples (no names, no
            numbers), and checks it on pages that worked too. A fix can only change where the companion looks, never what it clicks or sends.
          </p>
          <div role="radiogroup" aria-labelledby="self-heal">
            {MODES.map((m) => (
              <label key={m.mode} className="self-heal-mode">
                <input type="radio" name="self-heal" value={m.mode} checked={data.mode === m.mode} disabled={save.isPending}
                  onChange={() => { save.mutate(m.mode); }} />
                <span><strong>{m.label}</strong><span className="muted small">{m.detail}</span></span>
              </label>
            ))}
          </div>
          {save.isError && <p className="error" role="alert">{save.error.message}</p>}
          <p className="muted small">
            {data.aiReady ? "Your AI provider is asked only when the pages do not show the fix themselves: it counts as LinkedIn fixes in AI usage, 3 a day at most."
              : <>Without an AI provider (<a href="#/ai-provider">Settings › AI provider</a>), a fix is made only when a page that worked shows how.</>}
          </p>
          {data.mode === "trial" && !data.trialCapable && (
            <p className="warning small">Fixes are tried by companions from version 1.26.0: none read LinkedIn in the last day. Until then they wait for you.</p>
          )}
        </>
      )}
    </section>
  );
}
