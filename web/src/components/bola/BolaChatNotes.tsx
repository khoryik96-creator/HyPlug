// What Bola's chat says of itself: what still works without the AI, in an
// empty chat what can be asked, and why a question was not taken.
import type { Permission } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { BolaSays } from "./BolaChatParts";

export function NoAiNote({ permissions }: { permissions: Permission[] }) {
  return (
    <p className="bola-note">Bola needs the AI to answer questions: no AI provider is set up.
      {permissions.includes("aiproviders:manage") && <> <a href="#/ai-provider">Set one up</a></>} <em>/find</em> and <em>open</em> a name still work, <em>how do I…</em> is still shown, and <em>search</em> some words (<em>search data engineer snowflake</em>) searches your candidates for them.
      {permissions.includes("companies:read") && <> A client&apos;s rate or benefits I still show too (<em>what rate did we sign with Northwind?</em>).</>}</p>
  );
}

export function EmptyChatNote({ permissions, onShowAround }: { permissions: Permission[]; onShowAround: () => void }) {
  return (
    <p className="bola-note">Ask <em>how do I…</em> or <em>where is…</em> and I fly there and show you (<button type="button" className="link" onClick={onShowAround}>show me around</button>).
      Ask me anything about your recruiting, or about a candidate by name (or the one you have open),
      {permissions.includes("companies:read") && <> ask what rate we signed with a client, or what benefits they give, and I show what is saved,</>}
      {" "}drop a candidate, a CV, a job, a company or a contact on me to ask about it,
      give me a client&apos;s benefits or terms of business (paste or type them, or drop their file on me) and I ask before I fill in its form,
      say <em>open</em> and a name to go to a candidate, job, company or contact,
      or type <em>/find</em> and a name, email or phone to search HyPlug.
      This is Owl&apos;s chat too: what you ask here shows in the LinkedIn companion.</p>
  );
}

/** A question that could not be asked (this month's allowance used up, no connection), where its answer would stand (1.299.0): said at the top of a long chat, nobody saw it. */
export function NotAsked({ question, error }: { question: string | undefined; error: unknown }) {
  return (
    <div className="bola-turn">
      {question && <p className="bola-msg you">{question}</p>}
      <BolaSays><ErrorMessage error={error} /></BolaSays>
    </div>
  );
}
