// A card's button: pressed once however fast it is pressed again, and what it
// did marked on the answer for every device.
import { type UseMutationResult, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import { api, type Schemas } from "../../api/client";
import { assistantAnswersKey } from "../../api/keys";

type Answer = Schemas["AssistantAnswer"];
const chatKey = assistantAnswersKey("chat", "me");

/** Runs one of a card's mutations at a time: a second press before the button is redrawn does nothing. */
export function usePressOnce() {
  const busy = useRef(false);
  return (m: Pick<UseMutationResult<unknown, Error, void>, "mutate">) => {
    if (busy.current) return;
    busy.current = true;
    m.mutate(undefined, { onSettled: () => { busy.current = false; } });
  };
}

/** Marks offer index of an answer done, with what was done; false when it could not (the card still says it was). */
export function useMarkOffer(answerId: string | undefined, index: number) {
  const client = useQueryClient();
  return async (done: Schemas["AssistantActionDone"]): Promise<boolean> => {
    if (!answerId) return false;
    const marked = await api.POST("/v1/assistant/answers/{answerId}/actions/{index}/done", {
      params: { path: { answerId, index } }, body: done,
    }).catch(() => null);
    if (!marked?.data) return false;
    const answer = marked.data;
    client.setQueryData<Answer[]>(chatKey, (old) => old?.map((x) => (x.id === answer.id ? answer : x)));
    return true;
  };
}
