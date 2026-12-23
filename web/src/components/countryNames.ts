// Countries by the names people write, for what comes from outside: a spreadsheet's Nationality or Country column, a
// LinkedIn page's headquarters. A country's own name comes from the browser (labels.regionName).
import { regionName } from "../labels";
import { ALL_COUNTRIES } from "./countries";

// Their other names, as fold leaves them, "|" between: the server's list (alsoCalled in
// backend/internal/platform/country/country.go), checked by a test.
export const OTHER_NAMES: Record<string, string> = {
  AE: "uae|emirates", AG: "antigua", AT: "osterreich", AX: "aland", BA: "bosnia", BL: "st barthelemy|st barths|st barts",
  BN: "brunei darussalam", BO: "bolivia plurinational state of|plurinational state of bolivia",
  BQ: "bonaire|bonaire sint eustatius and saba", BR: "brasil", BY: "byelorussia", CC: "cocos islands|keeling islands",
  CD: "dr congo|drc|congo drc|congo kinshasa|democratic republic of congo|congo democratic republic of|zaire",
  CG: "congo|congo republic|congo brazzaville", CH: "schweiz", CI: "ivory coast|cote d ivoire",
  CN: "peoples republic of china|prc|china prc|mainland china", CV: "cabo verde", CZ: "czechia|czech republic",
  DE: "deutschland", DK: "danmark", DO: "dominican rep", ES: "espana", FK: "falklands|falkland islands malvinas",
  FM: "federated states of micronesia|micronesia federated states of", FO: "faeroe islands|faroes",
  GB: "uk|great britain|britain|england|scotland|wales|northern ireland|united kingdom of great britain and northern ireland",
  GS: "south georgia", HK: "hong kong|hong kong sar|hong kong sar china|hong kong china|hongkong", IE: "eire",
  IR: "iran islamic republic of", IT: "italia", KG: "kyrgyz republic", KN: "st kitts",
  KP: "dprk|korea north|korea democratic peoples republic of|democratic peoples republic of korea",
  KR: "korea|korea south|korea republic of", LA: "lao|lao pdr|lao peoples democratic republic", LY: "libyan arab jamahiriya",
  MD: "moldova republic of", MF: "st martin french part",
  MK: "north macedonia|macedonia|fyrom|macedonia former yugoslav republic of", MM: "myanmar|burma|myanmar burma",
  MO: "macao|macau|macao sar|macau sar|macao sar china|macau sar china", NL: "holland|nederland", NO: "norge", PH: "philippine",
  PL: "polska", PN: "pitcairn",
  PS: "palestine|palestinian territories|palestinian territory|palestinian territory occupied|palestine state of",
  RU: "russian federation", SA: "ksa|saudi", SE: "sverige", SH: "st helena ascension and tristan da cunha", SJ: "svalbard",
  SK: "slovak republic", ST: "sao tome", SX: "st maarten|sint maarten dutch part", SY: "syrian arab republic",
  SZ: "eswatini|swaziland", TL: "east timor", TR: "turkiye|turkey", TT: "trinidad",
  TW: "taiwan roc|taiwan province of china|chinese taipei|republic of china", TZ: "tanzania united republic of",
  US: "usa|us|united states of america|america", VA: "vatican|holy see", VC: "st vincent",
  VE: "venezuela bolivarian republic of", VG: "bvi|virgin islands british", VI: "us virgin islands|virgin islands us",
  VN: "viet nam",
};

// What each country's people are called. The CV reader has the same words (ai/src/hiringplug_ai/parsing/countries.py,
// checked by a test there).
export const PEOPLES: Record<string, string> = {
  AD: "andorran", AE: "emirati|emirian", AF: "afghan|afghani", AG: "antiguan", AL: "albanian", AM: "armenian", AO: "angolan",
  AR: "argentine|argentinian|argentinean", AT: "austrian", AU: "australian", AZ: "azerbaijani|azeri", BA: "bosnian",
  BB: "barbadian", BD: "bangladeshi", BE: "belgian", BF: "burkinabe", BG: "bulgarian", BH: "bahraini", BI: "burundian",
  BJ: "beninese", BM: "bermudian", BN: "bruneian", BO: "bolivian", BR: "brazilian", BS: "bahamian", BT: "bhutanese",
  BW: "botswanan|motswana", BY: "belarusian|belarussian", BZ: "belizean", CA: "canadian", CF: "central african", CH: "swiss",
  CI: "ivorian", CL: "chilean", CM: "cameroonian", CN: "chinese", CO: "colombian", CR: "costa rican", CU: "cuban",
  CV: "cape verdean", CY: "cypriot", CZ: "czech", DE: "german", DJ: "djiboutian", DK: "danish", DZ: "algerian",
  EC: "ecuadorian|ecuadorean", EE: "estonian", EG: "egyptian", ER: "eritrean", ES: "spanish", ET: "ethiopian", FI: "finnish",
  FJ: "fijian", FM: "micronesian", FR: "french", GA: "gabonese", GB: "british|english|scottish|welsh", GD: "grenadian",
  GE: "georgian", GH: "ghanaian|ghanian", GI: "gibraltarian", GM: "gambian", GN: "guinean", GQ: "equatorial guinean",
  GR: "greek", GT: "guatemalan", GY: "guyanese", HK: "hongkonger|hong konger|hong kongese", HN: "honduran",
  HR: "croatian|croat", HT: "haitian", HU: "hungarian", ID: "indonesian", IE: "irish", IL: "israeli", IN: "indian", IQ: "iraqi",
  IR: "iranian", IS: "icelandic|icelander", IT: "italian", JM: "jamaican", JO: "jordanian", JP: "japanese", KE: "kenyan",
  KG: "kyrgyz|kyrgyzstani", KH: "cambodian|khmer", KM: "comorian", KP: "north korean", KR: "korean|south korean", KW: "kuwaiti",
  KY: "caymanian", KZ: "kazakh|kazakhstani", LA: "laotian", LB: "lebanese", LI: "liechtensteiner", LK: "sri lankan|srilankan",
  LR: "liberian", LS: "basotho|mosotho", LT: "lithuanian", LU: "luxembourger|luxembourgish", LV: "latvian", LY: "libyan",
  MA: "moroccan", MC: "monegasque|monacan", MD: "moldovan", ME: "montenegrin", MG: "malagasy", MK: "macedonian", ML: "malian",
  MM: "burmese", MN: "mongolian", MO: "macanese", MR: "mauritanian", MT: "maltese", MU: "mauritian", MV: "maldivian",
  MW: "malawian", MX: "mexican", MY: "malaysian", MZ: "mozambican", NA: "namibian", NE: "nigerien", NG: "nigerian",
  NI: "nicaraguan", NL: "dutch", NO: "norwegian", NP: "nepali|nepalese", NR: "nauruan", NZ: "new zealander|kiwi", OM: "omani",
  PA: "panamanian", PE: "peruvian", PG: "papua new guinean", PH: "filipino|filipina", PK: "pakistani", PL: "polish",
  PR: "puerto rican", PS: "palestinian", PT: "portuguese", PW: "palauan", PY: "paraguayan", QA: "qatari", RO: "romanian",
  RS: "serbian|serb", RU: "russian", RW: "rwandan", SA: "saudi|saudi arabian", SB: "solomon islander", SC: "seychellois",
  SD: "sudanese", SE: "swedish", SG: "singaporean", SI: "slovenian|slovene", SK: "slovak|slovakian", SL: "sierra leonean",
  SM: "sammarinese", SN: "senegalese", SO: "somali|somalian", SR: "surinamese", SS: "south sudanese", ST: "sao tomean",
  SV: "salvadoran|salvadorean", SY: "syrian", SZ: "swazi", TD: "chadian", TG: "togolese", TH: "thai", TJ: "tajik|tajikistani",
  TL: "timorese|east timorese", TM: "turkmen", TN: "tunisian", TO: "tongan", TR: "turkish", TT: "trinidadian", TV: "tuvaluan",
  TW: "taiwanese", TZ: "tanzanian", UA: "ukrainian", UG: "ugandan", US: "american", UY: "uruguayan", UZ: "uzbek|uzbekistani",
  VE: "venezuelan", VN: "vietnamese", VU: "ni vanuatu", WS: "samoan", XK: "kosovar|kosovan", YE: "yemeni|yemenite",
  ZA: "south african", ZM: "zambian", ZW: "zimbabwean",
};

/** Small letters without accents, full stops, apostrophes or "the": "St. Kitts & Nevis" is "st kitts and nevis". */
function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f.'\u2019]/g, "").replaceAll("&", " and ").split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && w !== "the").map((w) => (w === "saint" ? "st" : w)).join(" ");
}

function table(...lists: Record<string, string>[]): Map<string, string> {
  return new Map(lists.flatMap((list) => Object.entries(list).flatMap(([code, names]) => names.split("|").map((n): [string, string] => [n, code]))));
}

/** Made when first asked for (names come from the browser, so not at load). */
let byName: Map<string, string> | undefined;
const byPeople = table(PEOPLES);

/** The code of the country a text is the name of ("Saudi Arabia", "KSA", "Türkiye", "Turkey"), else undefined. */
export function countryNamed(text: string): string | undefined {
  byName ??= new Map([...table(OTHER_NAMES), ...ALL_COUNTRIES.map((c): [string, string] => [fold(regionName(c) ?? c), c])]);
  return byName.get(fold(text));
}

/** The code of a nationality, as its people or its country ("Saudi", "Emirati", "Kuwait"), else undefined. */
export function nationalityNamed(text: string): string | undefined {
  return countryNamed(text) ?? byPeople.get(fold(text));
}
