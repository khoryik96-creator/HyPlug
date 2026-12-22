import { describe, expect, it } from "vitest";

import { replyToAsk } from "./benefitsReply";

const yes = (name = "") => ({ yes: true, name }), only = (name: string) => ({ yes: null, name }), no = { yes: false, name: "" };

describe("an answer to the card, typed or said", () => {
  it.each<[string, ReturnType<typeof replyToAsk>]>([
    ["yes", yes()], ["Yes please.", yes()], ["ok", yes()], ["yes to ATS", yes()], ["put it in", yes()], ["yes thanks", yes()], ["sure, go ahead", yes()], ["ok bluewater", yes("bluewater")], ["yes, Contoh Logistik", yes("Contoh Logistik")],
    ["yes, put them into Bluewater", yes("Bluewater")], ["put it into Bluewater", yes("Bluewater")], ["yes parse it to ats for Bluewater", yes("Bluewater")], ["yes it's for Bluewater", yes("Bluewater")],
    ["yes, parse to ATS, company is Bluewater", yes("Bluewater")], ["yes, Contoso Medical", yes("Contoso Medical")], ["ya masukkan untuk bluewater", yes("bluewater")], ["no, put it into Bluewater", yes("Bluewater")],
  ])("yes: %j", (words, want) => { expect(replyToAsk(words)).toEqual(want); });

  it.each(["no", "No thanks", "just chat", "No, just chat."])("no: %j", (words) => { expect(replyToAsk(words)).toEqual(no); });

  it.each([
    ["Bluewater.", "Bluewater"], ["no, Bluewater", "Bluewater"], ["the contoh logistics one", "contoh logistics"], ["it's for Northwind", "Northwind"], ["this is for bluewater", "bluewater"], ["the singapore one", "singapore"],
    ["no, it's for Bluewater", "Bluewater"], ["I meant Northwind", "Northwind"],
  ])("only a company, so nothing is read yet: %j", (words, name) => { expect(replyToAsk(words)).toEqual(only(name)); });

  it.each(["thanks", "ok thanks", "add optical RM200", "put the dental as RM500", "add optical", "save dental RM500", "fill in the leave only", "read this email", "who is furthest along on this job?", "yes what is her notice period",
    "ok now find me data engineers", "no, not now, she is on leave", "no, save it", "is it for Bluewater?", ""])("an ordinary message: %j", (words) => { expect(replyToAsk(words)).toBeNull(); });
});
