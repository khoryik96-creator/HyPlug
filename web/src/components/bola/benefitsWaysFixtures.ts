// The many ways a client's benefits come and are said to be some company's
// (1.256.0), by what makes each hard to tell: how a name is put, what else is
// in the list, and what only looks like one. No text: typed in one message.
import { B, CK, COMPANIES, CS, N } from "./benefitsMessagesFixtures";

export type Way = { words: string; text?: string; on?: string; company?: string; named?: string; among?: string[]; agency?: string[] };

export const LIST = ["Annual leave: 14 days", "Medical leave: 14 days", "Hospitalisation: 60 days", "GHS and GPA covered", "Dental: RM300 a year", "Optical: RM200 a year", "Bonus: up to 2 months"].join("\n");
const pasted = (words: string[], rest: Omit<Way, "words">): Way[] => words.map((w) => ({ words: w, text: LIST, ...rest }));
const typed = (words: string[], rest: Omit<Way, "words"> = {}): Way[] => words.map((w) => ({ words: w, ...rest }));

const SHOPS = [...COMPANIES, "Family Store Malaysia Sdn Bhd", "Salesfolk Malaysia Sdn Bhd", "Pick Malaysia Sdn Bhd"];
const CLINICS = [...COMPANIES, "Contoso Berhad", "Contoso Medical Centre Sdn Bhd"], MEDICAL = "Contoso Medical Centre Sdn Bhd";
const TWO = [CK, "Proseware Foods Bhd"], DENTAL = [CK, "Contoh Dental Group"];
const AFTER = "AL 14, MC 14, GHS, dental RM300, EPF 13%";

/** Which company the words mean; without one of these, the page's own (on). */
export const SAID: Record<string, Way[]> = {
  "a name after the typed list": [
    ...[undefined, B].flatMap((on) => typed([`${AFTER}\nNorthwind`, `${AFTER} northwind`, `${AFTER}, Northwind`, `${AFTER} - Northwind`, `${AFTER} (Northwind)`, `${AFTER} at Northwind`, `${AFTER}. company is Northwind`,
      "AL 14\nMC 14\nGHS\nNorthwind"], { on, company: N })),
    ...typed(["AL 14 days, MC 14 days, GHS, dental RM300 bluewater", "AL 14\nMC 14\nGHS\nDental RM300\nBluewater"], { on: N, company: B }),
    ...typed(["AL 14, MC 14, GHS, dental RM300, Fabrikam"], { on: B, named: "Fabrikam" }),
    ...typed(["AL 14, MC 14, dental RM300, GHS Litware", "AL 14, MC 14, GHS (Litware), dental RM300", "AL 14, MC 14, GHS, dental RM300, uniform"], { on: B, company: B }), // the insurer is not the client
  ],
  "a name before the typed list, however it is put": [
    ...typed(["hey bola, northwind just updated their benefits. AL 16 now, MC 14, GHS, dental RM300", "He said Northwind has AL 14, MC 14, GHS, dental RM300", "update: northwind AL 16, dental RM500"], { on: B, company: N }),
    ...typed(["List of benefits for Northwind: AL 14, MC 14, GHS, dental RM300", "What Northwind gives: AL 14, MC 14, GHS, dental RM300, EPF 13%"], { company: N }),
  ],
  "an ordinary word after the list's last for": [
    ...typed(["Northwind gives AL 14, MC 14, dental RM300, insurance for spouse and children", "Northwind gives AL 14, MC 14, dental RM300, car allowance for managers"], { on: N, company: N }),
    ...typed(["Northwind gives AL 14, MC 14, dental RM300, car allowance for sales", "Northwind gives AL 14, MC 14, dental RM300, GHS for staff and family"], { agency: SHOPS, company: N }),
  ],
  "ordinary words with a paste, on a company's page": [
    ...pasted(["their benefits", "that's their benefits", "let's put this into hyplug", "there's the benefits list", "save this for reference", "keep for our records", "benefits for managers", "for permanent staff",
      "these are for permanent staff", "need this for tomorrow's pitch", "explain these benefits", "put into the benefits tab", "for reference", "for managers", "add to company profile", "for onboarding",
      "for the executives", "their HR sent this", "is this competitive for KL?", "for our Cyberjaya office"], { on: B, company: B }),
    ...pasted(["benefits for sales", "pick this and put into ATS"], { on: B, company: B, agency: SHOPS }),
  ],
  "an everyday word that is a company's whole name": [
    ...pasted(["for Pick", "Pick benefits", "Pick's benefits", "pick"], { agency: SHOPS, company: "Pick Malaysia Sdn Bhd" }), ...pasted(["for Family Store"], { agency: SHOPS, company: "Family Store Malaysia Sdn Bhd" }),
  ],
  "a verb before the name": [
    ...pasted(["extract Northwind's benefits", "process Northwind's benefits please", "Dana sent Northwind's benefits", "see Northwind's benefits", "digitise Northwind's benefits", "for the client called Northwind",
      "edit northwind benefits", "change Northwind's benefits", "replace northwind benefits with this", "let's put this in for Northwind", "need to send this into Northwind"], { on: B, company: N }),
    ...pasted(["insert Bluewater's benefits", "sharing Bluewater's benefits", "tolong kemaskini utk bluewater"], { on: N, company: B }),
  ],
  "a company named after a person or a label": [
    ...pasted(["Siti from Northwind sent this", "company name: Northwind", "client is Northwind"], { on: B, company: N }), ...pasted(["ni bluewater punya"], { on: N, company: B }),
    ...pasted(["for our interview with northwind", "Dana sent this"], { on: B, agency: [...COMPANIES, "Dana Foods Sdn Bhd"] }), // may not be the client: neither is picked
  ],
  "a line of business in the name": [
    ...pasted(["for Contoh Dental"], { agency: TWO, named: "Contoh Dental", among: [CK] }), ...pasted(["for Contoh Medical Centre"], { agency: TWO, named: "Contoh Medical Centre", among: [CK] }),
    ...pasted(["for Proseware System"], { agency: TWO, named: "Proseware System", among: ["Proseware Foods Bhd"] }), ...typed(["Contoh Insurance: AL 14, MC 14, GHS, dental RM300"], { agency: TWO, named: "Contoh Insurance", among: [CK] }),
    ...pasted(["for Contoh Dental Group"], { agency: DENTAL, company: "Contoh Dental Group" }), ...typed(["Contoh Dental gives AL 14, MC 14, GHS, EPF 13%"], { agency: DENTAL, company: "Contoh Dental Group" }),
    ...pasted(["for Contoso Medical Centre", "Contoso Medical Centre", "fill Contoso Medical's benefits with this"], { agency: CLINICS, company: MEDICAL }),
    ...pasted(["Contoso Medical Centre benefits"], { agency: CLINICS, on: MEDICAL, company: MEDICAL }), ...pasted(["for Contoso"], { agency: CLINICS, company: "Contoso Berhad" }),
    { words: "", text: `Contoso Medical Centre Sdn Bhd\n${LIST}`, agency: CLINICS, company: MEDICAL },
  ],
  "a profile, a salary or a candidate in the words": [
    ...pasted(["put these benefits in Bluewater's profile", "add these to Bluewater's company profile", "update Bluewater's company profile with these benefits", "Bluewater's salary and benefits", "add these to Bluewater's profile"], { company: B }),
    ...pasted(["benefits for Northwind, share with candidates later", "add to Northwind's profile", "northwind salary and benefits"], { company: N }), ...pasted(["here are the benefits, salary excluded"], {}),
  ],
  "an insurer in the text": [
    { words: "", text: "Northwind Trading - Employee Benefits 2027\nGHS & GPA insured by Litware Solutions Sdn Bhd\nAnnual leave 14 days\nMedical leave 14 days\nHospitalisation 60 days\nDental RM300", company: N },
    { words: "", text: `GHS & GPA insured by Litware Solutions Sdn Bhd\n${LIST}`, on: B, company: B },
  ],
  "a slip of the keys, or a space": [
    ...pasted(["Nothwind", "north wind", "northwnd"], { company: N }), ...pasted(["bluewatr", "Blue Water", "blue water logistics"], { company: B }), ...pasted(["CONTOH LOGISITK SDN. BHD."], { company: CK }),
  ],
  "the country of one of two": [...pasted(["for Contoh Singapore"], { company: CS, among: [CK, CS] })],
};

/** Lists typed in one message, and what else is said in them. */
export const TYPED: Record<string, Way[]> = {
  "a 13th month, a bonus or an increment of salary, a notice period": [
    ...typed(["Contoh Logistik: AL 14, MC 14, GHS, dental RM300, 13th month salary"], { company: CK }),
    ...typed(["Bluewater: AL 14, MC 14, medical RM500, EPF 13%, bonus 1 month salary", "Bluewater: AL 14, MC 14, medical RM500, annual salary increment, bonus", "Bluewater: AL 14 days per calendar year, MC 14, GHS, dental RM300"], { company: B }),
    ...typed(["Northwind: probation 3 months, notice period 1 month, AL 14, MC 14, GHS, dental RM300", "northwind al 14 mc 14 ghs dental 300 bonus 2 bulan gaji", "Northwind gives AL 14, MC 14, medical RM1000, bonus 2 months salary",
      "Northwind package: basic RM5,000 to RM7,000, AL 14, MC 14, GHS, dental RM300"], { company: N }),
  ],
  "two or three items": [
    ...typed(["update Bluewater benefits: AL 16, dental RM500"], { company: B }), ...typed(["Northwind AL 14 MC 14 dental 300", "Northwind benefits: AL 16, MC 14", "AL 14 MC 14 GHS for Northwind"], { company: N }),
  ],
  "A/L, M/C and H/L": typed(["Northwind: A/L 14, M/C 14, H/L 60, dental RM300, EPF 13%", "Northwind A/L 14 days, M/C 14 days, medical claim RM500"], { company: N }),
};

const beside = (before: string, after: string) => `${before}${before && "\n"}${LIST}${after && "\n"}${after}`;
const LEVELS = ["Annual Leave", "Outpatient", "Dental", "Mobile allowance"].map((h) => `${h}\nExecutive: RM100\nManager: RM200\nDirector: RM300`).join("\n");

/** Whole texts that are a client's benefits, whatever is said with them. */
export const LISTS: Record<string, string> = {
  "a period of years and HR's email": beside("Benefits 2026-2027", "Questions: hr@northwind.example"),
  "a period of years and a phone number": beside("Benefits 2026-2027", "Call 012-345 6789"),
  "a notice period": beside("", "Probation 3 months, notice period 1 month"),
  "a basic plan": beside("", "Basic outpatient RM1,000\nRM500 basic dental plan"),
  "a salary advance": beside("", "Salary advance up to RM1,000"),
  "a package line": beside("", "Package: RM100 phone"),
  "requirements of staff": beside("", "Requirements: confirmed staff only"),
  "an Education heading and an email": beside("Education", "hr@northwind.example"),
  "how the 13th month is paid": beside("", "13th month: one month basic salary is paid every December"),
  "how to claim": beside("", "Submit all claims by the 25th\nSubmit receipts in the HR app\nEnsure receipts are original"),
  "a salary range": beside("Basic salary: RM5,000 to RM7,000", ""),
  "HR's email about a period of years": `From: HR <hr@northwind.example>\nTo: Siti <siti@agency.example>\nSubject: Employee Benefits 2026-2027\n\nHi Siti,\n${LIST}\nRegards,\nHR`,
  "years of service under each benefit": "Employee Benefits\nAnnual Leave\nLess than 2 years: 8 days\n2 to 5 years: 12 days\nMore than 5 years: 16 days\nMedical Leave\nLess than 2 years: 14 days\n2 to 5 years: 18 days\nMore than 5 years: 22 days\nHospitalisation: 60 days",
  "each level under each benefit": LEVELS,
  "a table copied a cell on each line": "Benefit\nNon-exec\nExecutive\nManager\nAnnual Leave\n12 days\n14 days\n18 days\nMedical Leave\n14 days\n14 days\n18 days\nHospitalisation Leave\n60 days\n60 days\n60 days\nDental\nRM200\nRM300\nRM500\nCar allowance\n-\n-\nRM800",
  "a handbook with its list far down": `${"This handbook sets out how we work together and what the company expects of everyone who joins it.\n".repeat(94)}Employee Benefits\n${LIST}`,
};

const PACKAGE = "Existing package:\nBase: RM8,500\nBonus: 2 months\nAL: 18 days\nMedical: family covered\nDental: RM500\nCar allowance: RM600\nEPF: 15%";
const BALANCE = "Leave balance as at Nov 2026\nAnnual leave: 6 days\nMedical leave: 11 days\nHospitalisation leave: 60 days\nReplacement leave: 1 day\nUnpaid leave: 0";
const NEW_AD = "HR Executive\nNorthwind Trading Sdn Bhd\nAbout us\nWe are a trading company in Shah Alam.\nWhat you'll be doing\n- Run payroll with EPF and SOCSO\n- Look after annual leave and medical claims\n- Renew the group insurance\nWhat you'll need\n- 3 years in HR\n- Good English\nWhat's in it for you\n- 18 days annual leave\n- Medical and dental\n- Bonus";
const WITH_DANAU = [...COMPANIES, "Danau Foods Sdn Bhd"];

/** What only looks like a client's benefits: no card. */
export const NOT_ONE: Record<string, Way[]> = {
  "a question or a remark with a list of benefits in it": typed(["tell me Bluewater's annual leave, medical leave, dental and insurance", "explain AL, MC, GHS and dental to me", "difference between annual leave, medical leave, hospitalisation and unpaid leave",
    "looking for someone with hospital, clinic, dental, insurance and wellness background", "Dana gets AL 14, MC 14, medical RM500, EPF 13% at Contoh", "give me Northwind's AL, MC, GHS and dental", "I need to know the AL, MC, GHS and dental of Northwind", "send Dana this: AL 14, MC 14, GHS, dental RM300"]),
  "an agenda, or an insurer's prices": [{ words: "", text: "Agenda\n1. Medical insurance renewal\n2. Annual leave carry forward\n3. Bonus timeline\n4. Parking" },
    { words: "", text: "Insurance quotation\nGroup hospitalisation: RM12,000\nGroup personal accident: RM3,000\nTerm life: RM5,500\nOutpatient: RM20,000\nDental: RM4,000" }],
  "one person's package": [...typed(["Dana's package: AL 18, medical, dental, bonus 2 months", "note for Arif: has AL 16, medical, bonus 1 month"], { agency: WITH_DANAU }),
    ...["what should Northwind offer her", "Dana's package now", ""].map((words) => ({ words, text: PACKAGE }))],
  "a leave balance": ["how many days do I have left?", ""].map((words) => ({ words, text: BALANCE })),
  "a candidate's questions": [{ words: "help me answer these", text: "Questions from Dana\n- How many days annual leave?\n- Is medical for family?\n- Dental?\n- Bonus last year?\n- Hybrid?" }],
  "a job ad with new headings": [{ words: "", text: NEW_AD }, { words: "", text: NEW_AD, on: N }, { words: "Northwind", text: NEW_AD }],
};
