// What is saved of a client in words, where Bola's card cannot be drawn
// (1.299.0): the LinkedIn companion's chat, which shows an answer as text, and
// Bola's voice. Read as the recruiter when it is said, and never kept with the
// chat.
import type { QueryClient } from "@tanstack/react-query";

import type { Schemas } from "../../api/client";
import type { Benefit, Step } from "../benefitRows";
import { sameTogether } from "../GradeValues";
import { benefitsQuery, termsQuery } from "../ofCompany";
import { conditionsOf } from "../termsNotes";
import { guaranteeLabel, rangeLabel, type Tier } from "../termsTiers";
import { benefitAsked, type ClientCard, clientCards, stepAsked } from "./clientCards";

type Terms = Schemas["CompanyTerms"];
type Benefits = Schemas["CompanyBenefits"];

/** The most said of one thing: a long text is read in HyPlug. */
const MOST = 600;
/** What a voice reads out before it leaves the rest to the screen. */
const ALOUD = 400;
/** A grade's value longer than this has a line of its own. */
const LONG = 40;

/** A text of several lines in one, cut where it gets too long. */
function flat(text: string): string {
  const lines = text.split("\n").map((l) => l.trim().replace(/^[-–—•*·▪]\s*/, "").replace(/;$/, "")).filter(Boolean);
  const one = lines.reduce((all, l) => (all === "" ? l : `${all}${/[.!?]$/.test(all) ? "" : ";"} ${l}`), "");
  if (one.length <= MOST) return one;
  const at = one.lastIndexOf(" ", MOST);
  return `${one.slice(0, at > 0 ? at : MOST)}… (the rest is in HyPlug)`;
}

/** What one rate says: its fee, guarantee and payment terms, each with its name. */
const rateParts = (r: Tier): [string, string][] => [
  ...(r.feePercent ? [["fee", `${r.feePercent}%`] as [string, string]] : []),
  ...(r.guaranteeDays !== null ? [["guarantee", guaranteeLabel(r.guaranteeDays)] as [string, string]] : []),
  ...(r.paymentTermsDays !== null ? [["payment terms", `${String(r.paymentTermsDays)} days`] as [string, string]] : []),
];
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The rates: "Fee: 20%", "Guarantee: 3 months" for one, a line for each of several, by salary. */
export function rateLines(t: Terms): string[] {
  const [one] = t.tiers;
  if (one && t.tiers.length === 1) {
    return [
      ...rateParts(one).map(([name, value]) => `${capital(name)}: ${value}`),
      ...(one.salaryFrom ?? one.salaryBelow ? [`Annual salary: ${rangeLabel(one, t.salaryCurrency)}`] : []),
      ...(one.remarks ? [`Remarks: ${flat(one.remarks)}`] : []),
    ];
  }
  return t.tiers.map((r) => {
    const parts = rateParts(r).map(([name, value]) => `${name} ${value}`).join(", ") || "no rate yet";
    return `${rangeLabel(r, t.salaryCurrency)}: ${parts}${r.remarks ? ` (${flat(r.remarks)})` : ""}`;
  });
}

/** The conditions kept with them, a line for each thing they are about. */
export const conditionLines = (t: Terms): string[] => conditionsOf(t.notes).map((c) => `${c.about}: ${flat(c.lines.join("\n"))}`);

function benefitLines(b: Benefit): string[] {
  const values = sameTogether(b.byGrade ?? []).map((v) => ({ grades: v.grades, value: flat(v.value) }));
  const remarks = b.remarks ? flat(b.remarks) : null;
  if (values.some((v) => v.value.length > LONG)) {
    return [...values.map((v) => `${b.label} (${v.grades}): ${v.value}`), ...(remarks ? [`${b.label}: ${remarks}`] : [])];
  }
  const value = values.length > 0 ? values.map((v) => `${v.grades}: ${v.value}`).join("; ") : flat(b.value ?? "");
  return [`${b.label}: ${[remarks ? value.replace(/\.$/, "") : value, remarks].filter(Boolean).join(". ")}`];
}

const stepLine = (s: Step) => `${s.label}: ${s.applies === null ? "not known" : s.applies ? "yes" : "no"}${s.remarks ? ` (${flat(s.remarks)})` : ""}`;

/** The benefits and the steps before an offer, those asked for (left out: all). */
export const benefitsLines = (b: Benefits, items?: readonly string[]): string[] => [
  ...b.benefits.filter((x) => benefitAsked(x, items)).flatMap(benefitLines), ...b.preOffer.filter((x) => stepAsked(x, items)).map(stepLine),
];

/** Read a moment ago, not again: the companion asks for the chat every second while an answer is written. */
const FRESH = 60_000;
async function linesOf(client: QueryClient, c: ClientCard, aloud: boolean): Promise<string[]> {
  const [terms, benefits] = await Promise.all([
    c.terms ? client.query({ ...termsQuery(c.id), staleTime: FRESH }) : null, c.benefits ? client.query({ ...benefitsQuery(c.id), staleTime: FRESH }) : null,
  ]);
  return [...(terms ? [...rateLines(terms), ...(aloud ? [] : conditionLines(terms))] : []), ...(benefits ? benefitsLines(benefits, c.items) : [])];
}

type Actions = readonly Schemas["AssistantAction"][];

/** Under an answer in the companion: a point for each thing saved, under the client's name where there are several. */
export async function clientPoints(client: QueryClient, actions: Actions): Promise<string> {
  const cards = clientCards(actions);
  const said = await Promise.all(cards.map(async (c) => {
    const lines = await linesOf(client, c, false).catch(() => ["HyPlug could not read it just now: ask again, or open Bola in HyPlug."]);
    return lines.length === 0 ? "" : `\n\n${cards.length > 1 ? `**${c.name}**\n` : ""}${lines.map((l) => `- ${l}`).join("\n")}`;
  }));
  return said.join("");
}

/** After an answer read aloud: the rates, or the benefits asked for, as far as they are short; "" when there is nothing to say. */
export async function clientAloud(client: QueryClient, actions: Actions): Promise<string> {
  const cards = clientCards(actions);
  const all = (await Promise.all(cards.map(async (c) => {
    const lines = await linesOf(client, c, true).catch(() => []);
    return cards.length > 1 && lines.length > 0 ? [`${c.name}.`, ...lines] : lines;
  }))).flat();
  const read: string[] = [];
  let left = ALOUD;
  for (const line of all) {
    left -= line.length;
    if (left < 0) break;
    read.push(line);
  }
  const more = read.length === all.length ? [] : [read.length > 0 ? "The rest is on the screen." : "It is on the screen."];
  return [...read, ...more].join("\n");
}
