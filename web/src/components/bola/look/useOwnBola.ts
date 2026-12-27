// What each person chose for Bola: how it looks (1.279.0) and how large it is
// (1.282.0). Their own settings on the server, so they are the same on each of
// their computers and change nothing for anyone else.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../../api/client";
import { preferencesKey } from "../../candidateColumns";
import { START_SIZE } from "../bolaSize";
import { type BolaLook, START_LOOK } from "./looks";

type Preferences = Schemas["Preferences"];
type Own = { bolaLook: BolaLook; bolaSize: number };
/** Everyone's until they choose. */
const START: Own = { bolaLook: START_LOOK, bolaSize: START_SIZE };
const saving = "save-own-bola";

function useOwnBola<K extends keyof Own>(key: K, enabled: boolean) {
  const client = useQueryClient();
  const prefs = useQuery({ queryKey: preferencesKey, queryFn: async () => unwrap(await api.GET("/v1/me/preferences")), staleTime: 60_000, enabled });
  const save = useMutation({
    mutationKey: [saving, key],
    scope: { id: saving }, // one after another: the last one chosen is the one kept
    mutationFn: async (value: Own[K]) => unwrap(await api.PUT("/v1/me/preferences", { body: { [key]: value } })),
    // Shown at once; back to the one before when it could not be saved.
    onMutate: async (value) => {
      await client.cancelQueries({ queryKey: preferencesKey });
      const before = (client.getQueryData<Preferences>(preferencesKey)?.[key] as Own[K] | undefined) ?? START[key];
      client.setQueryData<Preferences>(preferencesKey, (old) => old && { ...old, [key]: value });
      return { before };
    },
    onError: (_, value, was) => {
      client.setQueryData<Preferences>(preferencesKey, (old) => (was && old?.[key] === value ? { ...old, [key]: was.before } : old));
    },
    // Read again once the last one chosen is saved, never between two (that would show the one before for a moment).
    onSettled: () => { if (client.isMutating({ mutationKey: [saving] }) === 1) void client.invalidateQueries({ queryKey: preferencesKey }); },
  });
  return {
    /** undefined until it is known; the one everyone starts with when none was chosen, or it could not be read. */
    own: prefs.data ? (prefs.data[key] as Own[K] | undefined) ?? START[key] : prefs.isError ? START[key] : undefined,
    /** done: once it is saved, or could not be. */
    choose: (value: Own[K], done?: () => void) => { save.mutate(value, { onSettled: done }); },
    saved: save.isSuccess,
    error: save.error,
  };
}

/** How Bola looks for the person signed in. */
export const useBolaLook = (enabled = true) => { const { own: look, ...rest } = useOwnBola("bolaLook", enabled); return { look, ...rest }; };
/** How large it is for them, px across. */
export const useBolaSize = (enabled = true) => { const { own: size, ...rest } = useOwnBola("bolaSize", enabled); return { size, ...rest }; };
