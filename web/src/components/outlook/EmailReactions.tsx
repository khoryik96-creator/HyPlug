// Reactions to an email (1.182.0), as Outlook has: like, heart, celebrate,
// laugh, surprised, sad. Kept by the email's Message-ID, so whoever at the
// company got the same email sees who reacted and how. Outlook's own
// reactions are not given to other apps: only those made in HyPlug show.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import "./email-reactions.css";

type Reaction = Schemas["EmailReaction"];

export const REACTIONS: { id: Reaction; emoji: string; name: string }[] = [
  { id: "like", emoji: "👍", name: "Like" },
  { id: "heart", emoji: "❤️", name: "Heart" },
  { id: "celebrate", emoji: "🎉", name: "Celebrate" },
  { id: "laugh", emoji: "😆", name: "Laugh" },
  { id: "surprised", emoji: "😮", name: "Surprised" },
  { id: "sad", emoji: "😢", name: "Sad" },
];
const BY_ID = new Map(REACTIONS.map((r) => [r.id, r]));

export const emailReactionsKey = (key: string) => ["email-reactions", key] as const;

/** Who reacted, in words: "You, Aina Rahman and 2 others" (me: the caller's name, shown as You). */
export function whoReacted(people: string[], mine: boolean, me: string): string {
  const at = mine ? people.indexOf(me) : -1;
  const names = mine ? ["You", ...people.filter((_, i) => i !== (at === -1 ? people.length - 1 : at))] : people;
  if (names.length <= 3) return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}` : (names[0] ?? "");
  return `${names.slice(0, 2).join(", ")} and ${String(names.length - 2)} others`;
}

export function EmailReactions({ messageKey }: { messageKey: string }) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) }).data?.user.name ?? "";
  const [picking, setPicking] = useState(false);
  const reactions = useQuery({
    queryKey: emailReactionsKey(messageKey),
    queryFn: async () => unwrap(await api.GET("/v1/email-reactions", { params: { query: { key: messageKey } } })),
  });
  const react = useMutation({
    mutationFn: async ({ reaction, on }: { reaction: Reaction; on: boolean }) =>
      unwrap(await api.PUT("/v1/email-reactions", { body: { key: messageKey, reaction, on } })),
    onSuccess: (r) => { queryClient.setQueryData(emailReactionsKey(messageKey), r); },
  });
  const groups = reactions.data?.reactions ?? [];
  const toggle = (reaction: Reaction) => {
    const mine = groups.find((g) => g.reaction === reaction)?.mine ?? false;
    react.mutate({ reaction, on: !mine });
    setPicking(false);
  };
  return (
    <div className="email-reactions" role="group" aria-label="Reactions">
      {groups.map((g) => {
        const r = BY_ID.get(g.reaction);
        const who = whoReacted(g.people, g.mine, me);
        return (
          <button key={g.reaction} type="button" className={g.mine ? "email-reaction mine" : "email-reaction"} aria-pressed={g.mine}
            title={`${who} reacted with ${r?.name.toLowerCase() ?? g.reaction}`} aria-label={`${r?.name ?? g.reaction}: ${who}`}
            disabled={react.isPending} onClick={() => { toggle(g.reaction); }}>
            <span aria-hidden="true">{r?.emoji}</span> {g.count}
          </button>
        );
      })}
      <div className="email-react-add">
        <button type="button" className="email-reaction add" aria-expanded={picking} aria-label="React" title="React"
          onClick={() => { setPicking(!picking); }}>
          <span aria-hidden="true">🙂+</span>
        </button>
        {picking && (
          <div className="email-react-picker" role="menu" aria-label="Choose a reaction">
            {REACTIONS.map((r) => (
              <button key={r.id} type="button" role="menuitem" aria-label={r.name} title={r.name} disabled={react.isPending}
                onClick={() => { toggle(r.id); }}>{r.emoji}</button>
            ))}
          </div>
        )}
      </div>
      <ErrorMessage error={reactions.error ?? react.error} />
    </div>
  );
}
