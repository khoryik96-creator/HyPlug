// Where a client's benefits may be another company's than first looks, or no
// client's at all (1.256.0): Bola then offers the companies and picks none,
// says which name it does not know, or leaves the words an ordinary question.
import { B, COMPANIES, N } from "./benefitsMessagesFixtures";
import { LIST, type Way } from "./benefitsWaysFixtures";

type Rest = Omit<Way, "words" | "text">;
const pasted = (words: string[], rest: Rest = {}): Way[] => words.map((w) => ({ words: w, text: LIST, ...rest }));
const typed = (words: string[], rest: Rest = {}): Way[] => words.map((w) => ({ words: w, ...rest }));
const texts = (tops: string[], rest: Rest = {}): Way[] => tops.map((t) => ({ words: "", text: `${t}\n${LIST}`, ...rest }));

const F = "Northwind Foods", L = "Litware Solutions Sdn Bhd";
const TWO = [...COMPANIES, F], MOVERS = "Swift Movers Sdn Bhd", SHOPS = [MOVERS, "Seri Murni Hospital", "Bright Hospital Group", "Harvest", "Unity", "Tailspin Toys"];
const ITEMS = "AL 14, MC 14, dental RM300";
const SAYS = "[12/3, 10:14 AM] Aina Northwind Foods: Our benefits as below";
const LETTER = `Hi Siti,\nHere is what we give our people.\n${Array.from({ length: 3 }, () => LIST).join("\n")}\nRegards,\nAina\nHR Manager, ${N}`;

/** The company each means: company picked, or none (undefined); named: the name told as unknown; among: all that is offered. */
export const DOUBTS: Record<string, Way[]> = {
  "an everyday word that ends the name": [
    ...["Swift Travel", "Swift Education", "Swift Finance", "Swift Card", "Swift People", "Swift Mobile", "Swift Print"].flatMap((name) => [
      ...pasted([`${name} benefits`, `for ${name}`, name], { agency: SHOPS, named: name, among: [MOVERS] }), ...typed([`${name}: AL 14 days, medical RM1,000, dental RM300`], { agency: SHOPS, named: name, among: [MOVERS] })]),
    ...pasted(["for Seri Murni Clinic"], { agency: SHOPS, named: "Seri Murni Clinic", among: ["Seri Murni Hospital"] }), ...pasted(["Harvest Clinic benefits"], { agency: SHOPS, named: "Harvest Clinic", among: ["Harvest"] }),
    ...typed(["Seri Murni Clinic: AL 14, MC 14, dental RM300", "Seri Murni Clinic, AL 14, MC 14, dental RM300"], { agency: SHOPS, named: "Seri Murni Clinic", among: ["Seri Murni Hospital"] }),
    ...pasted(["Swift Travel benefits"], { agency: SHOPS, on: "Tailspin Toys", named: "Swift Travel", among: [MOVERS, "Tailspin Toys"] }),
    ...texts(["Swift Travel\nEmployee benefits"], { agency: SHOPS, on: "Tailspin Toys", named: "Swift Travel", among: [MOVERS, "Tailspin Toys"] }),
    ...pasted(["Harvest Market benefits", "for Harvest Market"], { agency: [...SHOPS, "Harvest Market Sdn Bhd"], company: "Harvest Market Sdn Bhd" }),
    ...pasted(["Swift Movers benefits", "for Swift, thanks", "Swift's latest staff benefits package", "new Swift benefits, please update"], { agency: SHOPS, company: MOVERS }), // plainly said of them
    ...pasted(["for unity in the team"], { agency: SHOPS, among: ["Unity"] }),
  ],
  "another of the agency's companies in the text, on a company's page": [
    ...texts(["Hi, benefits from Northwind Foods as below", "Northwind Foods | Employee benefits", "Benefits at Northwind Foods", "Company: Northwind Foods", "At Northwind Foods, we take care of our people", "Life at Northwind Foods",
      "Welcome to Northwind Foods", "Northwind Foods offers its staff:"], { agency: TWO, on: B, among: [F, B] }),
    ...texts(["Employee Benefits | Northwind Trading", "Subject: Benefits - Northwind Trading"], { on: B, among: [N, B] }), { words: "", text: LETTER, on: B, among: [N, B] }, { words: "", text: `${LIST}\n(for Northwind Foods)`, agency: TWO, on: B, among: [F, B] },
    ...[...texts([SAYS]), ...typed([`${SAYS}\n${LIST}`])].map((w) => ({ ...w, agency: TWO, on: B, named: "Aina Northwind Foods", among: [F, N, B] })), // a contact saved with her company
    ...texts(["Life at Bluewater, a sister of Northwind Foods"], { agency: TWO, on: B, company: B }), // its own name too
    ...texts(["for northwind ya", "for Northwind"], { company: N }), ...texts(["for northwind ya"], { on: B, among: [N, B] }), { words: "", text: `${LIST}\nthis one for northwind`, company: N },
    ...texts(["Annual dinner at Wingtip Tower", "Discount at Tailspin Toys", "Extra leave for Hari Raya", "For Muslim employees: Friday prayers", "Referral from Dr Lim needed", "Hi Siti,\nAttached is our list\nThanks,\nAina"], { on: B, company: B }), // places and people, no company
  ],
  "a name HyPlug does not know, on a company's page": [
    ...texts(["FABRIKAM SDN BHD\nEmployee Benefits 2027", "Fabrikam Sdn Bhd - Employee Benefits"], { on: B, named: "Fabrikam Sdn Bhd", among: [B] }).map((w) => ({ ...w, named: w.text?.startsWith("FAB") ? "FABRIKAM SDN BHD" : w.named })),
    ...pasted(["from Fabrikam", "this is from Fabrikam HR", "got this from Fabrikam", "Siti from Fabrikam sent this", "this one is Fabrikam", "Fabrikam latest", "wrong one, not Northwind but Fabrikam", "Fabrikam not Northwind"], { on: B, named: "Fabrikam", among: [B] }),
    ...pasted(["for Fabrikam and Northwind"], { on: B, named: "Fabrikam", among: [N, B] }), ...pasted(["for Northwind, not Fabrikam"], { on: B, company: N }),
  ],
  "an insurer, a broker or a place, not the client": [
    ...typed([`${ITEMS}, GHS from Litware Solutions`, `${ITEMS}, GHS (Litware)`, `${ITEMS}, insurance: Litware`, `${ITEMS}, medical card - Litware`, `${ITEMS}, medical card Litware`, `${ITEMS}, insurer Litware`, `${ITEMS}, insurer is Litware`,
      `${ITEMS}, gym membership Litware`, `${ITEMS}, parking at Northwind building`], { on: B, company: B }),
    ...typed([`${ITEMS}, GHS from Litware Solutions`, `${ITEMS}, insurer Litware`], { among: [] }), ...typed(["AL 14 MC 14 GHS GPA Bluewater"], { on: N, among: [B, N] }), // the client, or their insurer
    ...pasted(["insurer Litware", "insurance from Litware", "broker is Litware", "their panel is Litware"], { on: B, company: B }), ...texts([`Employee benefits\nInsurer: ${L}`, `Employee benefits\nBroker - ${L}`], { among: [] }),
  ],
  "a company named to compare with, or ruled out": [
    ...pasted(["same as Northwind", "similar to Northwind", "same format as Northwind", "parse this, use the Northwind template", "follow Northwind format", "formerly Northwind", "ex Northwind", "previously Northwind", "competitor Northwind",
      "Northwind's competitor", "is this better than what Northwind gives", "subsidiary of Northwind", "a client of Northwind", "Northwind's customer", "not sure if it is Northwind", "part of Northwind", "leaving Northwind for this"], { on: B, among: [N, B] }),
    ...typed([`${ITEMS}, GHS, same as Northwind`], { on: B, among: [N, B] }),
    ...pasted(["not for Northwind", "don't put in Northwind", "instead of Northwind", "ignore Northwind"], { on: B, company: B }), ...pasted(["not for Northwind"], { on: N, among: [N] }),
    ...pasted(["for Northwind? no, Bluewater", "Bluewater's, not for Northwind", "for Bluewater, not Northwind"], { company: B }), ...pasted(["for Northwind or Bluewater"], { among: [N, B] }),
  ],
  "a letter that makes another name": [
    ...pasted(["for Southwind", "for Northwood"], { among: [N] }).map((w) => ({ ...w, named: w.words.slice(4) })), ...pasted(["for Contoso"], { agency: ["Contosa Berhad"], named: "Contoso", among: ["Contosa Berhad"] }),
    ...pasted(["for Sunrise Foods"], { agency: ["Sunrice Foods Sdn Bhd"], named: "Sunrise Foods", among: ["Sunrice Foods Sdn Bhd"] }), ...pasted(["for Delta"], { agency: ["Delia Marine Sdn Bhd"], named: "Delta", among: ["Delia Marine Sdn Bhd"] }),
  ],
  "the same name in another country": [
    ...pasted(["for Northwind Singapore", "for Northwind Singapore Pte Ltd"], { agency: ["Northwind Malaysia Sdn Bhd"], among: ["Northwind Malaysia Sdn Bhd"] }).map((w) => ({ ...w, named: w.words.slice(4) })),
    ...pasted(["for Northwind Singapore"], { agency: ["Northwind (M) Sdn Bhd"], named: "Northwind Singapore", among: ["Northwind (M) Sdn Bhd"] }), ...pasted(["for Northwind Malaysia"], { company: N }),
  ],
  "many companies with the same letters": [
    ...pasted(["for Ace"], { agency: ["Palace Lucerne Hotels", "Space Contoso Sdn Bhd", "Grace Tailspin Bhd", "Surface Wingtip Sdn Bhd", "Workplace Fabrikam", "Ace Marine Sdn Bhd"], company: "Ace Marine Sdn Bhd" }),
    ...pasted(["for Ace"], { agency: ["Palace Lucerne Hotels", "Space Contoso Sdn Bhd", "Grace Tailspin Bhd", "Surface Wingtip Sdn Bhd", "Ace Tailspin Bhd", "Ace Marine Sdn Bhd"], among: ["Ace Tailspin Bhd", "Ace Marine Sdn Bhd"] }),
    ...pasted(["for Ace"], { agency: [...Array.from({ length: 9 }, (_, i) => `Palace Lucerne ${String(i)}`), "Ace Marine Sdn Bhd"], company: "Ace Marine Sdn Bhd" }),
  ],
};

const CLIENTS = [`Staff benefits\nLeave 14 days\nMedical RM1,000 a year\nYearly bonus\nUniform provided\nOvertime paid`, "Faedah pekerja\nCuti 14 hari setahun\nPerubatan RM1,000 setahun\nBonus tahunan\nBaju seragam percuma\nMakan percuma",
  "Benefit | Entitlement\nAnnual | 14 days\nMaternity | 98 days\nPaternity | 7 days\nMarriage | 3 days\nCompassionate | 3 days\nMedical | RM1,500", "14 days al\n14 days mc\nghs and gpa covered\n1 month bonus\nfree parking"];
const SENTENCES = ["Your salary will be paid on the 28th of each month.", "Dental: submit the quotation first for work above RM300", "Outpatient: RM1,500 for policy year 2025-2026, RM1,800 for 2026-2027", "Overtime follows the Employment Act 1955 to present",
  "EPF, SOCSO, EIS and PCB deductions are made from your gross pay", "Basic salary, gross pay and net pay are shown on the payslip each month", "Medical claims: a screening call with the TPA is needed first", "Leave record",
  "We are hiring: refer a friend for RM500 referral bonus", "Staff referral: we're hiring, RM1,000 per hire"];

/** Plainly said of a company's own benefits, so it is picked, whatever else is said. */
export const PICKED = ["Bluewater benefits revised", "Bluewater HR just replied with their benefits", "benefits for Bluewater (warehouse staff)", "Bluewater factory benefits", "Bluewater head office benefits", "for Bluewater HQ", "for Bluewater KL office",
  "Bluewater Penang branch benefits", "help me key in for Bluewater ya", "can you help me save this under Bluewater", "Bluewater benefits for sales role", "this belongs to Bluewater", "Bluewater full benefits list for execs and non-execs",
  "Bluewater's HR manager confirmed these benefits", "Bluewater changed their benefits, pls update", "Bluewater management staff", "Bluewater contract staff benefits", "parse to Bluewater account", "for Bluewater's drivers", "for Bluewater not sure if complete",
  "Bluewater benefits part 1", "please process this for Bluewater asap", "for the Bluewater role", "bluewater punya benefits, masuk ats", "Bluewater replied", "for our client Bluewater", "I got this from Bluewater's HR today"];

/** A client's benefits, for all that is odd in how they are said: the card. */
export const CARDS: Record<string, Way[]> = {
  "plain words for leave and perks": [...CLIENTS.map((text) => ({ words: "", text })), ...typed(["Bluewater: 14 days leave, medical RM1000, bonus 1 month"])],
  "few figures, or none": typed(["bluewater benefits: AL 14 days, medical card, free lunch", "bluewater benefits: annual leave, medical, bonus", "add benefits to Northwind: 14 days AL, medical card, free lunch", "Northwind perks: free lunch, gym, birthday leave, WFH 2 days"]),
  "an update": typed(["update bluewater benefits AL now 16 days, medical up to RM3000", "update bluewater benefits AL 16 days, medical RM3000", "update AL 16 days, medical RM3000, dental RM500 for bluewater"]),
  "said aloud": typed(["okay so for bright hospital the benefits are eighteen days annual leave, medical card covers family, shift allowance and they pay bonus two months", "Bluewater punya benefit: cuti tahunan 14 hari, medical RM1k, bonus 1 bulan",
    "not northwind, this is for bluewater:\nbenefits AL 14 days, medical RM1000, EPF SOCSO"]),
  "small letters": typed(["bluewater 14 days al, 14 days mc, ghs", "al 14, mc 14, ghs, bluewater", "14 days al 14 days mc dental 300 bluewater", "14 days annual leave, 14 days mc, ghs, dental rm300, bluewater", "bluewater gives 16 days al, 14 days mc, dental rm500"]),
  "one sentence that may be something else's": SENTENCES.flatMap((s) => ["", "put into ATS for Bluewater"].map((words) => ({ words, text: `Employee benefits\n${LIST}\n${s}` }))),
};

const ONE = "RM5,000 basic\nRM300 transport allowance\nAL 16 days\nMedical RM1,000\nBonus 2 months";
const CHAT = "Hi Siti, thanks for the call just now.\nI am still thinking about the role and the commute.\nCan I let you know by Friday?";

/** One person's package, or something else asked for: no card, or only once a company is named. */
export const NO_CARDS: Record<string, Way[]> = {
  "what one person gets, or wants": [
    ...["", "Ahmad", "save this for Ahmad"].map((words) => ({ words, text: ONE, on: B })), { words: "", text: `Ahmad current package\n${ONE}`, on: B }, { words: "", text: "Ahmad\nRM5,000\nRM300 allowance\nAL 16 days\nMedical RM1,000\nBonus 2 months", on: B },
    ...typed(["Ahmad currently getting RM5k basic, RM300 transport allowance, AL 16 days, bonus 2 months. expecting 6.5k", "Gaji sekarang RM3200, elaun RM200, cuti 12 hari, medical RM500, bonus sebulan. Nak RM3800",
      "save this for Ahmad: RM5k basic, allowance RM300, AL 16 days, bonus 2 months", "Priya's current benefits: AL 14 days, medical RM1000, bonus 1 month, notice 2 months", "Farah now earning RM5,000 with AL 16 days, medical RM1000 and 2 months bonus",
      "Farah rejected, reasons: AL only 12 days, medical RM500, no bonus, no parking", "Farah is on RM5k, AL 16 days, medical RM1000, bonus 2 months", "expected: 9k basic, AL 18, bonus 2 months, medical for family"], { on: B }),
  ],
  "benefits in words that ask for something else": ["pls draft a reply about the benefits", "summarise the benefits", "Dana asked about benefits", "reply to him on the perks", "add a line on benefits", "check the benefits mentioned", "translate this, keep the benefits part",
    "highlight the benefits of our agency", "rewrite this with more benefits", "my candidate is unhappy with the benefits"].map((words) => ({ words, text: CHAT })),
};
