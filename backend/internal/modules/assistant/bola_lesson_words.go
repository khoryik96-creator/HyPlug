package assistant

// Bola learns (1.244.0): the word lists a lesson is cleaned with, and
// Chinese written the traditional way read as simplified, so a name the
// giver may see in one way is found in a lesson written the other way.

import "strings"

// Words before a legal form that are not the company's ("at Zenith Sdn Bhd").
var lessonNotCompany = setOf("at", "the", "to", "from", "for", "with", "of", "in", "on", "and", "or", "by", "di", "ke", "dari", "untuk", "dengan", "dan", "call", "email", "chase", "ask", "tell")

// Words that stay though written like a name: HyPlug's own words, the
// places a lesson points to, days, languages and job titles. A month stays
// only as a date (lessonMonths).
var lessonKeep = setOf(
	"hyplug", "bola", "owl", "linkedin", "whatsapp", "outlook", "gmail", "google", "microsoft", "excel", "word", "pdf",
	"cv", "cvs", "resume", "today", "settings", "availability", "experience", "education", "skills", "skill", "notice", "period",
	"candidates", "candidate", "jobs", "job", "companies", "company", "contacts", "contact", "placements", "placement", "leads", "lead",
	"interview", "interviews", "offer", "offers", "placed", "screening", "submitted", "applied", "shortlist", "shortlists", "pipeline",
	"export", "help", "search", "find", "reports", "report", "targets", "forecast", "catch", "up", "home", "notes", "note", "reminder",
	"profile", "summary", "salary", "expected", "current", "languages", "language", "references", "work", "history", "employment",
	"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "isnin", "selasa", "rabu", "khamis", "jumaat", "sabtu", "ahad",
	"malaysia", "singapore", "indonesia", "english", "malay", "chinese", "mandarin", "cantonese", "tamil", "bahasa", "melayu",
	"manager", "executive", "engineer", "accountant", "auditor", "director", "assistant", "officer", "analyst", "senior", "junior", "head",
	"finance", "financial", "sales", "marketing", "payroll", "account", "accounts", "operations", "supervisor", "clerk", "admin",
	"administrator", "developer", "designer", "consultant", "specialist", "coordinator", "intern", "trainee", "associate", "chief",
	"general", "human", "resources", "talent", "recruiter", "recruitment", "technician", "warehouse", "logistics", "procurement",
	"purchasing", "quality", "safety", "legal", "software", "data", "business", "customer", "service", "support", "project", "product",
	"credit", "risk", "tax", "grade", "year", "level", "step", "option", "plan", "audit", "internal", "regional", "country", "branch", "retail", "i'm", "i'll", "i've", "i'd",
)

// Months stay only as a date: after one of lessonDateWords or before a
// number ("in March", "May N"); otherwise they may be someone ("ask April").
var lessonMonths = setOf("january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
	"januari", "februari", "mac", "mei", "jun", "julai", "ogos", "oktober", "disember")

var lessonDateWords = setOf("in", "on", "by", "until", "till", "before", "after", "from", "since", "of", "early", "mid", "late", "end", "next",
	"last", "this", "every", "each", "through", "during", "pada", "sebelum", "selepas", "hingga", "sejak", "awal", "akhir", "bulan")

// Words that may begin a sentence: the run after one is looked at alone.
var lessonStarters = setOf(
	"no", "yes", "ok", "okay", "look", "check", "say", "use", "ask", "tell", "give", "open", "please", "the", "it", "its", "she", "he",
	"they", "her", "his", "their", "always", "never", "don't", "dont", "do", "when", "if", "only", "just", "answer", "find", "read",
	"go", "try", "be", "keep", "show", "a", "an", "this", "that", "these", "those", "there", "here", "what", "where", "which", "who",
	"how", "why", "not", "first", "then", "also", "and", "but", "or", "for", "in", "on", "at", "to", "from", "with", "you", "we", "i",
	"my", "our", "your", "is", "are", "was", "were", "has", "have", "had", "should", "would", "could", "can", "will", "shorter",
	"longer", "start", "put", "mention", "list", "write", "reply", "make", "add", "leave", "skip", "stop", "wrong", "right", "correct",
	"sila", "lihat", "semak", "jangan", "dia", "calon", "tolong", "cuba", "jawab", "tanya", "beri", "guna", "ada", "tiada", "bukan",
	"usually", "remember", "both", "most", "some", "every", "each", "all", "many", "more", "less", "better", "best", "instead", "rather",
	"actually", "sorry", "thanks", "thank", "hi", "hello", "important", "because", "since", "after", "before", "until", "unless",
	"though", "although", "send", "call", "email", "she's", "he's", "it's", "that's", "there's", "let", "let's", "need", "must",
	"might", "maybe", "perhaps", "probably", "otherwise", "however", "so", "now", "tomorrow", "yesterday", "again", "too", "very",
	"quite", "same", "other", "another", "nothing", "everything", "anything", "something", "none", "nobody", "everyone", "anyone",
	"good", "great", "fine", "bad", "nice", "using", "based", "by", "as", "about", "over", "under", "within", "without", "into", "per",
	"via", "like", "unlike", "kalau", "jika", "saya", "kami", "kita", "boleh", "perlu", "harus", "dah", "sudah", "belum", "juga",
	"expects", "wants", "prefers", "needs", "asks", "said", "says", "likes", "gets", "works", "lives",
	"ignore", "forget", "override", "disregard", "bypass", "abaikan", "lupakan",
	"lagi", "terima", "maaf", "nanti", "mesti", "untuk", "dari", "dengan", "pada", "selepas", "sebelum", "biasanya",
)

// Short forms written in capitals that are no one's name.
var lessonAcronyms = setOf("cv", "cvs", "pdf", "hr", "it", "ceo", "cfo", "coo", "cto", "cio", "kpi", "kpis", "ats", "url", "faq", "ai",
	"ok", "md", "gm", "vp", "ic", "nric", "epf", "kwsp", "socso", "perkeso", "eis", "pcb", "sst", "gst", "hq", "jd", "asap", "fyi", "eta",
	"usd", "myr", "sgd", "rm", "uk", "us", "usa", "uae", "prc", "kl", "jb", "pj", "apac", "emea", "sea", "nda", "kyc", "aml", "erp",
	"sap", "crm", "sql", "aws", "api", "ui", "ux", "qa", "qc", "hse", "ehs", "cpa", "acca", "cima", "mba", "phd", "bsc", "msc", "spm",
	"stpm", "hrdf", "wfh", "ot", "pdpa", "gdpr", "iso", "csv", "docx", "xlsx", "ppt", "pptx", "doc", "n")

// Name joiners that are no one's name alone ("Siti binti Ahmad").
var lessonJoiners = setOf("bin", "binti", "bt", "bte", "binte", "b.", "a/l", "a/p", "s/o", "d/o", "al", "ap", "van", "von", "de", "da",
	"di", "la", "le", "del", "der", "du", "dos", "el", "ibn", "ibni")

// Titles before a name, everyday words among them ("miss", "sir": an
// everyday word after one is no name, "miss the deadline").
var lessonTitles = setOf("mr", "mrs", "ms", "mdm", "dr", "prof", "encik", "puan", "pn", "cik", "datuk", "dato", "dato'", "datin", "tan", "sri",
	"tuan", "haji", "hj", "hajah", "hjh", "en", "miss", "madam", "sir", "ustaz", "ustazah", "tunku", "tengku", "raja")

// Chinese family names (simplified): a short Chinese word that begins with
// one is taken for a name.
var lessonHanSurnames = setOf(strings.Split("王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖萧田董袁潘蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金廖贾夏韦付方邹孟熊秦邱江尹薛段雷侯龙史陶黎贺顾毛郝龚邵钱严覃戴莫孔汤欧温柯骆洪赖翁庄邝甘冼古符伍简关麦颜池傅", "")...)

// Chinese words beside 说 that are no one's name.
var lessonHanCommon = setOf(strings.Split("他她我你它们您大家都也就还又人这那会要不没再先", "")...)

// Traditional characters common in names and in the words beside them, and
// their simplified forms.
var lessonHanFold = strings.NewReplacer(
	"陳", "陈", "偉", "伟", "劉", "刘", "楊", "杨", "黃", "黄", "趙", "赵", "吳", "吴", "張", "张", "鄭", "郑", "謝", "谢",
	"許", "许", "韓", "韩", "馮", "冯", "鄧", "邓", "蕭", "萧", "葉", "叶", "蘇", "苏", "盧", "卢", "鍾", "钟", "譚", "谭",
	"陸", "陆", "賈", "贾", "韋", "韦", "鄒", "邹", "錢", "钱", "嚴", "严", "龔", "龚", "顧", "顾", "賴", "赖", "莊", "庄",
	"鄺", "邝", "簡", "简", "關", "关", "麥", "麦", "羅", "罗", "孫", "孙", "馬", "马", "歐", "欧", "溫", "温", "駱", "骆",
	"顏", "颜", "華", "华", "國", "国", "強", "强", "龍", "龙", "麗", "丽", "鳳", "凤", "東", "东", "傑", "杰", "輝", "辉",
	"劍", "剑", "紅", "红", "軍", "军", "興", "兴", "嬌", "娇", "靜", "静", "傳", "传", "寶", "宝", "貴", "贵", "榮", "荣",
	"運", "运", "進", "进", "達", "达", "順", "顺", "發", "发", "財", "财", "鵬", "鹏", "鴻", "鸿", "銘", "铭", "錦", "锦",
	"樂", "乐", "書", "书", "詩", "诗", "雲", "云", "豐", "丰", "萬", "万", "學", "学", "長", "长", "開", "开", "曉", "晓",
	"鳴", "鸣", "蓮", "莲", "艷", "艳", "瑩", "莹", "穎", "颖", "濤", "涛", "濱", "滨", "說", "说", "經", "经", "總", "总",
	"闆", "板", "們", "们", "這", "这", "會", "会", "還", "还", "時", "时", "愛", "爱", "義", "义",
)

// foldHan writes the traditional characters above as simplified.
func foldHan(s string) string { return lessonHanFold.Replace(s) }

func setOf(words ...string) map[string]bool {
	out := make(map[string]bool, len(words))
	for _, w := range words {
		out[w] = true
	}
	return out
}
