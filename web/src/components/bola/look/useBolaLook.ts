// How Bola looks for the person signed in (1.279.0): one of their own
// settings on the server, so it is the same on each of their computers and
// changes nothing for anyone else.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../../api/client";
import { preferencesKey } from "../../candidateColumns";
import { type BolaLook, START_LOOK } from "./looks";

type Preferences = Schemas["Preferences"];
const saveKey = ["save-bola-look"] as const;

export function useBolaLook(enabled = true) {
  const client = useQueryClient();
  const prefs = useQuery({ queryKey: preferencesKey, queryFn: async () => unwrap(await api.GET("/v1/me/preferences")), staleTime: 60_000, enabled });
  const save = useMutation({
    mutationKey: saveKey,
    scope: { id: "bola-look" }, // one after another: the last one chosen is the one kept
    mutationFn: async (look: BolaLook) => unwrap(await api.PUT("/v1/me/preferences", { body: { bolaLook: look } })),
    // Shown at once; back to the one before when it could not be saved.
    onMutate: async (look) => {
      await client.cancelQueries({ queryKey: preferencesKey });
      const before = client.getQueryData<Preferences>(preferencesKey)?.bolaLook ?? START_LOOK;
      client.setQueryData<Preferences>(preferencesKey, (old) => old && { ...old, bolaLook: look });
      return { before };
    },
    onError: (_, look, was) => {
      client.setQueryData<Preferences>(preferencesKey, (old) => (was && old?.bolaLook === look ? { ...old, bolaLook: was.before } : old));
    },
    // Read again once the last one chosen is saved, never between two (that would show the one before for a moment).
    onSettled: () => { if (client.isMutating({ mutationKey: saveKey }) === 1) void client.invalidateQueries({ queryKey: preferencesKey }); },
  });
  return {
    /** undefined until it is known; the one everyone starts with when none was chosen, or it could not be read. */
    look: prefs.data ? prefs.data.bolaLook ?? START_LOOK : prefs.isError ? START_LOOK : undefined,
    choose: (look: BolaLook) => { save.mutate(look); },
    saved: save.isSuccess,
    error: save.error,
  };
}
