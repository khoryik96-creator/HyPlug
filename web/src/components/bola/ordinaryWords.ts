// Words that are not a company's name by themselves (1.256.0), in English and
// Malay, so "their benefits", "for managers" or "extract Northwind's" never
// make a company of "their", "managers" or "extract". Which company is meant
// is told by the agency's own companies (findBenefitsCompany.ts); these only
// save looking for, and complaining about, words that name none.

const setOf = (...lines: string[]) => new Set(lines.join(" ").split(" "));

/** Small words, never a company's name even where one is expected ("for them", "into the"). */
const SMALL = setOf(
  "a an the this that these those it its he she him her his hers they them their theirs we us our ours you your yours u ya i me my mine im ive",
  "to for of in into onto on at by from with without and or but nor if as so than then not no yes per via about under over between within during dalam oleh kepada",
  "is are was were be been being am do does did done has have had having can could cant cannot will would wont shall should may might must dont",
  "what which who whom whose when where why how here there now just also only too very more most much many less least some any each every all both either neither other another",
  "one ones two three first second third last next same such own up out off down again still yet already soon later before after since until while",
  "not dont doesnt didnt isnt arent wasnt never jangan vs versus inside whats ill youll theyll youre theyre weve theyve eh ah oh um uh lah",
  "bcos because coz cos cuz however though although unless except besides instead therefore hence sini sana situ macam seperti juga jugak lagi pula nanti kalau jika sebab kerana supaya agar tapi tetapi cuma hanya",
  "untuk utk kat di ke dari daripada pada dan atau dengan yang yg ini itu ni tu nya ada adalah ialah punya kepunyaan je saja sahaja la pun sekarang dia mereka kami kita saya awak",
  "rm myr sgd usd ats hyplug hy plug crm bola owl jobadder",
  "ok okay pls plz please thanks thank thx tq hi hello hey dear yep yeah yup nope sila tolong boleh nak hendak mahu mau dah sudah belum tak tidak bukan semua setiap terima kasih",
);

const PLACES = "kl pj jb johor bahru penang selangor kuala lumpur klang shah alam petaling subang bangsar damansara puchong cyberjaya putrajaya seremban melaka ipoh perak pahang kuantan sabah sarawak kuching";
// Nouns, verbs and describing words. Their other forms (-s, -ed, -ing, -er) are known by ordinary() too.
const EVERYDAY = setOf(
  // asking for it
  "fill help put add read parse save update upload import key enter load store record set insert include input attach change replace edit extract process copy paste move transfer sync",
  "populate complete capture submit log get got take took taken use make made go let want need like know see look find search show tell told say said ask give gave given send sent",
  "share forward receive bring keep kept call check review confirm verify compare summarise summarize analyse analyze explain describe translate convert format tidy clean sort draft write",
  "wrote email mail reply answer print open close start stop begin run try think believe hope wish plan prepare create build turn delete remove clear drop pull push grab pick choose match",
  "correct fix finish continue proceed handle manage arrange work leave apply follow provide offer cover come came pass handed hand ahead file attached above below please kindly quick quickly asap",
  "earn draw reject decline accept resign quit complain join relocate rewrite highlight sound line paragraph sentence bullet reason unhappy bad polite",
  "remind note mean define discuss talk speak spoke hear heard mention refer pitch present negotiate counter hire recruit interview place source shortlist screen elaborate clarify list detail digest",
  // what is given, and where it goes
  "benefit perk faedah manfaat kemudahan package entitlement scheme welfare compensation remuneration reward information info data text doc document word pdf excel sheet spreadsheet",
  "table matrix chart screenshot scan image img photo picture whatsapp telegram message chat thread attachment page tab section field form profile database",
  "platform template summary overview guide handbook booklet brochure manual policy policies terms contract agreement letter version ver draft final latest new old current existing previous",
  "original updated revised recent full short long part whole rest item point thing stuff bit reference record purpose use case example sample update question answer issue bot",
  // who
  "company client customer employer business firm organisation organization agency account branch office department dept hr team boss management manager director executive exec non-exec officer",
  "supervisor lead leader head senior junior staff employee worker pekerja kakitangan staf people person someone somebody anyone everyone everybody candidate applicant consultant recruiter",
  "talent intern trainee graduate operator driver technician engineer analyst assistant clerk admin associate vp ceo cfo coo gm sales finance marketing accounting payroll audit procurement",
  "warehouse production operations ops maintenance security family spouse wife husband child children kid parent dependant dependent legal friend colleague guy lady sir madam mr mrs ms",
  "name title label insurer broker underwriter provider vendor administrator operator rival sister subsidiary affiliate formerly previously ex",
  // what kind, how much and when
  "permanent contract temporary temp probation confirmed probationary full-time part-time time grade level tier band rank position role job title salary gaji pay wage basic base bonus allowance",
  "expat expatriate local foreign foreigner general specific standard normal usual special good better best great nice right wrong different similar competitive generous important urgent private public",
  "today tomorrow yesterday tonight morning afternoon evening night week weekend month year day hour minute date daily weekly monthly yearly annually annual quarter monday tuesday wednesday thursday",
  "friday saturday sunday mon tue wed thu fri sat sun january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec",
  "hari bulan tahun minggu esok semalam pagi petang malam isnin selasa rabu khamis jumaat sabtu ahad number amount figure total value limit up-to maximum minimum max min unlimited average rate percent",
  // benefits, their terms and what is said about them
  "leave cuti tahunan sakit mc al hl opd ghs gpa gtl epf socso eis kwsp perkeso sip cpf statutory sick hospitalisation hospitalization hosp outpatient inpatient panel klinik perubatan elaun",
  "maternity paternity parental childcare compassionate birthday marriage wedding study exam emergency replacement unpaid prolonged illness sabbatical vacation holiday public accident term life",
  "surgical room board ward plan card claim cost expense fee charge charged reimbursement subsidy subsidised subsidized transport travel travelling outstation overseas shift overtime ot meal lunch",
  "food snack phone mobile handphone laptop car vehicle petrol fuel toll mileage parking uniform training learning education course seminar trip event dinner gift voucher discount product share stock",
  "option incentive commission gratuity retirement pension increment performance appraisal hybrid remote home flexi flexible hours working wfh rest relocation housing accommodation visa permit",
  "spec specs spectacles glasses checkup check-up screening medication medicine treatment specialist doctor clinic gym wellness fitness prorated pro-rated eligible eligibility entitled completion",
  "service continuous carry forward encash encashment advance loan notice period background reference condition remark excluded included applicable available covered coverage cover subject according",
  // Malay
  "masuk masukkan isi isikan kemas kini kemaskini simpan tambah letak hantar minta bagi beri baca tengok semak guna buat tukar ganti cari kerja jawatan calon syarikat pelanggan klien senarai maklumat",
  "butiran baru baharu lama terkini penuh staff pekerja fail borang untuk benda tadi",
  "kejap sekejap cepat segera lepas sebelum selepas semasa memang betul salah kena abang kakak encik cik puan tuan",
  // the rest of what is said with a paste
  "onboarding discussion approval budget budgeting safekeeping comparison archive backup future deck proposal newbie headquarters hq joiner vacancy opening headcount accountant nurse cashier designer",
  "plant factory developer programmer teacher chef lawyer secretary receptionist planner buyer trainer auditor storekeeper packer comprehensive attractive core fringe additional extra other miscellaneous",
  "main partial preliminary confidential internal external outdated official unofficial signed unsigned fortnight soonest immediate early earlier late lately found spot spotted obtain download type typing",
  "write written learn learnt meet met visit ring rang benchmark research analysis report statistics market survey sector peer competitor negotiation counteroffer mum dad boyfriend girlfriend buddy bro sis",
  "lad folk peep mate babe career portal intranet flyer leaflet poster slide presentation powerpoint notion drive folder desktop camscanner scanner pxl dsc inbox mailbox actual basically literal maybe perhaps probably possibly",
  "hopefully obvious serious honest haha hmm umm oops wow yay lol ringgit dollar percentage tax taxable deduction net gross payout payment paid cash cashless proper fully most especial exact accurate precise",
  "verbatim identical alike dentist vaccine vaccination flu covid pregnancy newborn baby babies step quality pretty simple easy hard small big large huge high low cheap decent okay thing works done ready pending",
  // places and languages said of a list, not of a company
  PLACES, "belong increase reduce improve amend finalise finalize intern non-exec non-executive",
  "kota kinabalu kedah kelantan terengganu perlis labuan malay english chinese mandarin bahasa melayu inggeris internet website web linkedin google",
);

/**
 * Words that may stand beside a client's name and leave no doubt that the
 * benefits are its own: whose they are, who says so, what they are and
 * putting them in. Any other ("same as X", "X's competitor", "insurer X",
 * "X Travel") may make it another company's, so it is asked, never picked.
 */
export const PLAIN = setOf(
  "a an the this that these those it its their theirs our we us my i me to for of in into on at by from with and here there now just also only new latest updated one",
  "current currently recent existing is are was were be been he she him us they them you your has have had having can could will would should let please pls plz kindly ok okay yes yep ya sure",
  "give gives gave given giving get gets got offer offers offered offering provide provides provided providing cover covers covered include includes included",
  "say says said told tell sent send sending share shared sharing confirm confirmed mentioned forwarded received receive receives emailed enjoy enjoys entitled entitlement see seen found need needs want",
  "everyone everybody all each every per staff employee employees worker workers team executive executives exec managers grade benefit benefits perk perks list lists detail details",
  "summary package packages salary basic base pay probation notice period hr client clients company customer name called hi hey hello dear bola as follows follow following below above",
  "what up out annual yearly year month day days months so well alright right then too already inside eh ah oh um uh la lah thanks thank attached today",
  "untuk utk kat di ke dari daripada dalam bagi beri ada adalah ialah ini ni itu tu dan pekerja kakitangan staf syarikat klien pelanggan faedah manfaat kemudahan tolong sila dapat baru terkini punya kepunyaan gaji nak je",
  // putting them in, and where
  "parse put fill update save add key keyed enter load import upload record store insert input extract process change replace edit copy attach move digitise digitize set",
  "masuk masukkan isi isikan kemaskini simpan tambah hantar ats hyplug system sistem profile record records tab section page",
  // what they are written in
  "handbook booklet policy policies guide overview scheme document doc file pdf email whatsapp letter form table sheet copy version ver final draft signed full complete image photo scan screenshot",
);

/** Such words beside a name that say nothing of what is pasted: a client's places and people, and what they did. */
export const PLAIN_BESIDE = setOf(PLACES, "hq headquarters head office factory warehouse plant site branch account department dept manager managers director boss intern interns trainee trainees driver drivers engineer engineers",
  "technician technicians nurse nurses job jobs role roles position positions execs teams non-exec non-execs non-executive non-executives leave cuti revise revised revises change changed changes increase increased increases",
  "improve improved reduce reduced amend amended finalise finalised finalize finalized approve approved reply replied replies belong belongs help asap complete incomplete missing ready done free under use");
/** A client's staff by kind, before the word for them: "Contoh warehouse staff", "Contoh sales team". */
export const KIND_OF_STAFF = setOf("warehouse factory office sales contract management permanent temporary temp part-time full-time foreign local junior senior field admin support technical production shift probation operations hr it");
export const STAFF = setOf("staff team teams worker workers employee employees executive executives exec execs crew people role roles position positions");

/** Words of many companies' names that name none alone ("for logistics", "Northwind Group"). */
const COMMON_IN_NAMES = setOf(
  "trading logistics logistic logistik freight cargo shipping food foods beverage service services solution solutions technology technologies tech engineering construction holdings holding group",
  "enterprise enterprises industry industries industrial manufacturing marketing resource resources consulting consultancy consultants international global worldwide regional asia pacific apac asean",
  "southeast sea property properties development developments developer capital venture ventures partner partners associates system systems sistem digital media network networks energy power marine",
  "electronics electronic electrical electric automation hardware software retail tour tours hotel hotels resort resorts bank banking centre center college school university academy institute hospital",
  "hospitals pharmacy pharma pharmaceutical pharmaceuticals plastics plastic chemical chemicals steel metal metals auto automotive motor motors machinery equipment supply supplies suppliers supermarket",
  "mart store stores shop kedai restaurant cafe catering bakery studio design designs creative express delivery transportation aviation airlines insurance insurans takaful assurance healthcare health",
  "medical dental optical vision surgery wellness fitness hospitality agensi pekerjaan perniagaan perkhidmatan perusahaan industri makanan teknologi pembinaan kejuruteraan jaya",
);
/** A country beside a name changes nothing: "Northwind Malaysia" is Northwind. */
export const COUNTRY = setOf("malaysia singapore indonesia thailand vietnam philippines hong kong china taiwan japan korea india australia my sg m");
/** Benefits that are also a line of business: "Contoh Dental" is a client, "Contoh dental RM300" is not. */
export const BUSINESS_BENEFITS = setOf("dental optical medical insurance insurans takaful health healthcare vision wellness fitness gym parking clinic clinics hospital commission");
/** The legal form of a company, set aside when names are compared. */
export const LEGAL = setOf("sdn bhd berhad sendirian pte ltd limited plc inc incorporated corp corporation co llc llp gmbh bv sa ag tbk pt the");

const bare = (w: string) => w.toLowerCase().replace(/^[.-]+|[.-]+$|'/g, ""); // "don't" is "dont"
const known = (set: Set<string>, w: string) => set.has(w) || (w.length > 3 && [
  w.replace(/s$/, ""), w.replace(/es$/, ""), w.replace(/ie[sd]$/, "y"), w.replace(/d$/, ""), w.replace(/ed$/, ""), w.replace(/ing$/, ""), w.replace(/ing$/, "e"),
  w.replace(/([a-z])\1(?:ed|ing)$/, "$1"), w.replace(/r$/, ""), w.replace(/er$/, ""), w.replace(/n?ly$/, ""),
].some((f) => f !== w && f.length > 1 && set.has(f)));

/** What a word may be: small (never a name), everyday, common (in many names) or a name of its own. */
export function wordKind(word: string): "small" | "everyday" | "common" | "own" {
  const w = bare(word);
  if (/\p{Script=Han}/u.test(w)) return "everyday"; // no spaces between words: "年假" is annual leave, not a name
  if (SMALL.has(w)) return "small";
  if (COMMON_IN_NAMES.has(w) || COUNTRY.has(w) || LEGAL.has(w)) return "common";
  return known(EVERYDAY, w) ? "everyday" : "own";
}
