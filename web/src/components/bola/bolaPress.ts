// A card's button: pressed once however fast it is pressed again, and what it
// did marked on the answer for every device.
import { type QueryClient, type UseMutationResult, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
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

/** An answer as the server has it now, in the open chat. */
const keepAnswer = (client: QueryClient, answer: Answer) => {
  client.setQueryData<Answer[]>(chatKey, (old) => old?.map((x) => (x.id === answer.id ? answer : x)));
};

/** Marks offer index of an answer done, with what was done; false when it could not (the card still says it was). */
export function useMarkOffer(answerId: string | undefined, index: number) {
  const client = useQueryClient();
  return async (done: Schemas["AssistantActionDone"]): Promise<boolean> => {
    if (!answerId) return false;
    const marked = await api.POST("/v1/assistant/answers/{answerId}/actions/{index}/done", {
      params: { path: { answerId, index } }, body: done,
    }).catch(() => null);
    if (!marked?.data) return false;
    keepAnswer(client, marked.data);
    return true;
  };
}

/**
 * Puts the reminder offer index of an answer set on the calendar and marks it there, both or neither (1.253.13).
 * Asked again (the answer was lost, or the card is open on another device), the server makes no second one.
 * When it fails, the chat is read again: only the answer may have been lost, and the card then says it is there.
 */
export function usePutOnCalendar(answerId: string, index: number) {
  const client = useQueryClient();
  return async (body: Schemas["AssistantReminderPlaceholder"]): Promise<void> => {
    try {
      keepAnswer(client, unwrap(await api.POST("/v1/assistant/answers/{answerId}/actions/{index}/calendar", {
        params: { path: { answerId, index } }, body,
      })));
    } catch (error) {
      void client.invalidateQueries({ queryKey: chatKey });
      throw error;
    }
    void client.invalidateQueries({ queryKey: ["calendar"] });
  };
}
