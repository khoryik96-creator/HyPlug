// Whether a text may ask for what is saved of a client (1.299.0): "what rate
// did we sign with Northwind?", "annual leave at Northwind", "berapa kadar kita
// dengan Northwind". Only a guess, on the generous side: HyPlug's server reads
// the question itself (bola_client_words.go) and answers it, with the AI on or
// off, or leaves it. Used where the words would be taken for something else
// first ("pull up the terms for Northwind" for a record to open), or refused
// with the AI off. Pure: unit tested, every phrase of the server's among them.
import type { Schemas } from "../../api/client";
import type { OpenPick } from "./bolaOpen";

/** How the words such a question names begin ("." the whole word), as they are often mistyped too. */
const NAMED = `
  rate. rates. rtae. ratecard term. terms. trems. tob. fee. fees. percent percant charg guarant gaurant guarent replacement warrant retainer rebate credit. credits. payment. payments. pric quote.
  sign. signed. agree agrement contract. deal. pay. pays. kadar yuran caj. terma. jaminan gantian perjanjian tempoh bayaran
  benef benf bennef benif beenf perk. perks. entitle leave. leaves. vacation days_off al. mc. pto. medical meidcal insur hospitali hosp. outpatient clinic gp. ghs. gtl. gpa. coverage cover. covers. covered.
  dental dentist optical glasses spectacles bonus 13th_month thirteenth_month aws. allowance allowence commi comis comp_and_ben incentive epf. kwsp. socso. esop esos. shares. pension increment
  hybrid hybird wfh. wfo. remote onsite. on_site. flexi office_hours office_days in_office. in_the_office. work_from working_from work_mode working_mode work_arr working_arr work_hour working_hour work_time
  working_time work_day working_day work_on work_permit work_pass work_saturday work_weekend day_week. day_work_week. days_a_week. hours. what_time. overtime ot. shift. shifts.
  parking car. car_park company_car laptop phone. handphone mobile. internet. meal. meals. food. lunch. snacks pantry transport travel petrol mileage toll. outstation gym. wellness uniform discount loan.
  training. relocation housing accommodation visa. childcare company_trip probation notice_period matern patern public_holiday staff_get. offer_staff offer_their_staff offer_employees offer_their_employees
  give. gives. provide. provides. cuti faedah manfaat kemudahan perubatan elaun komisen gigi waktu_kerja waktu_bekerja masa_kerja kerja_dari
  reference_check background_check background_screen health_screen health_check pre_employment payslip pay_slip slip_gaji nric. passport certificate preoffer pre_offer before_offer before_an_offer before_the_offer offer_process`;
const ASKS = new RegExp(` (?:${NAMED.trim().split(/\s+/).map((w) => w.replaceAll("_", " ").replace(/\.$/, " ")).join("|")})`, "u");

export function asksOfClient(text: string): boolean {
  const words = text.toLowerCase().replaceAll("%", " percent ").normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ");
  return ASKS.test(` ${words} `);
}

/**
 * "pull up the terms for Northwind" opens no record: nothing found has such words in its own name, only a client's
 * name is alike. "open Medical Suplies" does (Medical Supplies).
 */
export const asksNotOpens = (q: string, found: OpenPick) => !found.go && asksOfClient(q) && !found.choices.some((h) => !h.alike || asksOfClient(h.name));

/**
 * With the AI off: whether HyPlug is asked, which answers what is saved of a client itself. It names such a thing, or
 * (when the words surely mean nothing else in the chat) goes on from an answer HyPlug gave itself: "and Bluewater?".
 */
export const askedWithoutAi = (words: string, last: Pick<Schemas["AssistantAnswer"], "status" | "model"> | undefined, nothingElse: boolean) =>
  asksOfClient(words) || (nothingElse && words.trim() !== "" && last?.status === "done" && last.model === null);
