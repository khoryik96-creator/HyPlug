import { describe, expect, it } from "vitest";

import { replyToAsk } from "./benefitsReply";

const yes = (name = "") => ({ yes: true, name }), only = (name: string) => ({ yes: null, name }), no = { yes: false, name: "" };

describe("an answer to the card, typed or said", () => {
  it.each<[string, ReturnType<typeof replyToAsk>]>([
    ["yes", yes()], ["Yes please.", yes()], ["ok", yes()], ["yes to ATS", yes()], ["put it in", yes()], ["yes thanks", yes()], ["sure, go ahead", yes()], ["ok bluewater", yes("bluewater")], ["yes, Contoh Logistik", yes("Contoh Logistik")],
    ["yes, put them into Bluewater", yes("Bluewater")], ["put it into Bluewater", yes("Bluewater")], ["yes parse it to ats for Bluewater", yes("Bluewater")], ["yes it's for Bluewater", yes("Bluewater")],
    ["yes, parse to ATS, company is Bluewater", yes("Bluewater")], ["yes, Contoso Medical", yes("Contoso Medical")], ["ya masukkan untuk bluewater", yes("bluewater")], ["no, put it into Bluewater", yes("Bluewater")],
    ["yes, add to my ats", yes()], ["put into my ats", yes()], ["yes la", yes()], ["ok, add them for this client", yes()], ["do it", yes()], ["yes for Swift Travel", yes("Swift Travel")],
  ])("yes: %j", (words, want) => { expect(replyToAsk(words)).toEqual(want); });

  it.each(["no", "No thanks", "just chat", "No, just chat.", "no need", "don't add it", "tak payah", "skip"])("no: %j", (words) => { expect(replyToAsk(words)).toEqual(no); });

  it.each([
    ["Bluewater.", "Bluewater"], ["no, Bluewater", "Bluewater"], ["the contoh logistics one", "contoh logistics"], ["it's for Northwind", "Northwind"], ["this is for bluewater", "bluewater"], ["the singapore one", "singapore"],
    ["no, it's for Bluewater", "Bluewater"], ["I meant Northwind", "Northwind"], ["should be Northwind", "Northwind"],
  ])("only a company, so nothing is read yet: %j", (words, name) => { expect(replyToAsk(words)).toEqual(only(name)); });

  it.each(["thanks", "ok thanks", "add optical RM200", "put the dental as RM500", "add optical", "save dental RM500", "fill in the leave only", "read this email", "who is furthest along on this job?", "yes what is her notice period",
    "ok now find me data engineers", "no, not now, she is on leave", "no, save it", "is it for Bluewater?", "",
    "should i put this in ats", "should I add them", "do i put this into the ats", "is this to put into the ats", "yes should i put it in", "do they read it", "is it for Bluewater", // a question without its mark
    "add a client", "add a company", "put the client in ats", "add a company called Fabrikam", "add new client Bluewater", // another thing to add
    "ok for now", "ok that is all", "read it to them", "later"])("an ordinary message: %j", (words) => { expect(replyToAsk(words)).toBeNull(); });
});
