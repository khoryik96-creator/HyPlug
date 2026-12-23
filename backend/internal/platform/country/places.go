package country

import (
	"strings"
	"sync"
)

// placesOf are the main cities and states of each country, for a place
// written without its country ("Riyadh", "Dubai Marina, Dubai"), as fold
// leaves them. A name two countries have is in both ("hyderabad"); places
// that are everyday words are left out ("Nice", "Reading", "Male"). A place
// here named after one elsewhere is in full ("medan tuanku", "kent ridge"):
// the longest name counts.
var placesOf = map[string]string{
	"AE": "dubai|abu dhabi|sharjah|ajman|al ain|ras al khaimah|fujairah|umm al quwain|jebel ali|ruwais",
	"AF": "kabul|kandahar|herat",
	"AL": "tirana|durres",
	"AM": "yerevan",
	"AO": "luanda",
	"AR": "buenos aires|rosario|mendoza",
	"AT": "vienna|wien|graz|linz|salzburg|innsbruck",
	"AU": "sydney|melbourne|brisbane|perth|adelaide|canberra|gold coast|darwin|hobart|newcastle|geelong|cairns|townsville|wollongong|new south wales|nsw|queensland|victoria|western australia|south australia|tasmania|northern territory|parramatta",
	"AZ": "baku",
	"BA": "sarajevo|banja luka",
	"BB": "bridgetown",
	"BD": "dhaka|chittagong|chattogram|sylhet|khulna|gazipur",
	"BE": "brussels|antwerp|ghent|bruges|liege|leuven",
	"BF": "ouagadougou",
	"BG": "sofia|plovdiv|varna|burgas",
	"BH": "manama|muharraq|riffa|sitra",
	"BI": "bujumbura",
	"BJ": "cotonou|porto novo",
	"BM": "hamilton",
	"BN": "bandar seri begawan|kuala belait|seria",
	"BO": "santa cruz de la sierra|cochabamba|la paz",
	"BR": "sao paulo|rio de janeiro|brasilia|belo horizonte|curitiba|porto alegre|campinas|recife|salvador|fortaleza",
	"BS": "nassau",
	"BT": "thimphu",
	"BW": "gaborone|francistown",
	"BY": "minsk",
	"BZ": "belmopan|belize city",
	"CA": "toronto|vancouver|montreal|calgary|ottawa|edmonton|winnipeg|mississauga|halifax|quebec city|saskatoon|regina|charlottetown|waterloo|kitchener|markham|brampton|burnaby|hamilton|london|victoria|kingston|" + stateNames["CA"],
	"CD": "kinshasa|lubumbashi|goma",
	"CF": "bangui",
	"CG": "brazzaville|pointe noire",
	"CH": "zurich|geneva|basel|bern|lausanne|zug|lugano|lucerne|winterthur",
	"CI": "abidjan|yamoussoukro",
	"CL": "santiago|valparaiso|concepcion|antofagasta",
	"CM": "yaounde|douala",
	"CN": "beijing|shanghai|shenzhen|guangzhou|hangzhou|chengdu|suzhou|nanjing|wuhan|tianjin|chongqing|xian|dongguan|foshan|ningbo|qingdao|dalian|xiamen|zhuhai|hefei|changsha|zhengzhou|guangdong|jiangsu|zhejiang|shandong|fujian|sichuan|hainan",
	"CO": "bogota|medellin|cali|barranquilla|cartagena",
	"CR": "san jose|heredia|alajuela",
	"CU": "havana",
	"CV": "praia",
	"CW": "willemstad",
	"CY": "nicosia|limassol|larnaca|paphos",
	"CZ": "prague|brno|ostrava|pilsen|plzen",
	"DE": "berlin|munich|frankfurt|hamburg|cologne|dusseldorf|stuttgart|leipzig|dresden|nuremberg|hannover|hanover|bremen|dortmund|essen|bonn|mannheim|karlsruhe|heidelberg|walldorf|bavaria|hesse|saxony|north rhine westphalia|baden wurttemberg|aachen|augsburg|muenchen|munchen|koln",
	"DK": "copenhagen|aarhus|odense|aalborg|billund",
	"DO": "santo domingo|punta cana",
	"DZ": "algiers|oran|constantine|hassi messaoud",
	"EC": "quito|guayaquil|cuenca",
	"EE": "tallinn|tartu",
	"EG": "cairo|alexandria|giza|port said|suez|new cairo|sharm el sheikh|hurghada|ain sokhna|6th of october|nasr city",
	"ER": "asmara",
	"ES": "madrid|barcelona|valencia|seville|sevilla|malaga|bilbao|zaragoza|alicante|catalonia|andalusia|palma de mallorca",
	"ET": "addis ababa",
	"FI": "helsinki|espoo|tampere|oulu|turku|vantaa",
	"FJ": "suva|nadi",
	"FR": "paris|lyon|marseille|toulouse|bordeaux|lille|nantes|strasbourg|grenoble|montpellier|rennes|sophia antipolis|la defense|ile de france",
	"GA": "libreville|port gentil",
	"GB": "london|manchester|birmingham|leeds|glasgow|edinburgh|liverpool|bristol|sheffield|newcastle upon tyne|newcastle|nottingham|leicester|southampton|cambridge|oxford|cardiff|belfast|aberdeen|coventry|milton keynes|slough|swindon|york|norwich|exeter|derby|brighton|portsmouth|croydon|reading berkshire|surrey|kent|essex|hampshire|berkshire|west midlands|greater manchester|yorkshire|lancashire|cheshire",
	"GE": "tbilisi|batumi|kutaisi",
	"GH": "accra|kumasi|tema|takoradi",
	"GM": "banjul",
	"GN": "conakry",
	"GQ": "malabo",
	"GR": "athens|thessaloniki|piraeus|patras|heraklion",
	"GT": "guatemala city",
	"GY": "georgetown",
	"HK": "kowloon|new territories|tsim sha tsui|kwun tong|wan chai|causeway bay|quarry bay|tsuen wan|sha tin",
	"HN": "tegucigalpa|san pedro sula",
	"HR": "zagreb|rijeka|osijek|dubrovnik",
	"HT": "port au prince",
	"HU": "budapest|debrecen|szeged|gyor",
	"ID": "jakarta|surabaya|bandung|bali|batam|medan|tangerang|bekasi|semarang|yogyakarta|makassar|balikpapan|denpasar|bogor|depok|cikarang|karawang|palembang",
	"IE": "dublin|cork|galway|limerick|waterford|leinster|munster",
	"IL": "tel aviv|jerusalem|haifa|herzliya|beer sheva|petah tikva",
	"IN": "bengaluru|bangalore|mumbai|delhi|new delhi|hyderabad|chennai|pune|gurugram|gurgaon|noida|kolkata|ahmedabad|kochi|cochin|jaipur|coimbatore|indore|chandigarh|vadodara|nagpur|lucknow|trivandrum|thiruvananthapuram|mysore|mysuru|visakhapatnam|bhubaneswar|surat|navi mumbai|thane|goa|karnataka|maharashtra|telangana|tamil nadu|kerala|gujarat|haryana|west bengal|uttar pradesh|andhra pradesh|rajasthan|punjab",
	"IQ": "baghdad|basra|erbil|kirkuk|sulaymaniyah|mosul|kurdistan",
	"IR": "tehran|isfahan|mashhad|shiraz|tabriz",
	"IS": "reykjavik",
	"IT": "rome|milan|turin|naples|bologna|florence|genoa|venice|verona|padua|trieste|bari|palermo|roma|milano|torino|lombardy|veneto|tuscany",
	"JE": "st helier",
	"JM": "kingston|montego bay",
	"JO": "amman|aqaba|zarqa|irbid",
	"JP": "tokyo|osaka|yokohama|nagoya|kyoto|fukuoka|kobe|sapporo|kawasaki|saitama|chiba|hiroshima|sendai|tsukuba|kanagawa|aichi|hokkaido|okinawa",
	"KE": "nairobi|mombasa|kisumu|nakuru",
	"KG": "bishkek",
	"KH": "phnom penh|siem reap|sihanoukville",
	"KP": "pyongyang",
	"KR": "seoul|busan|incheon|daegu|daejeon|gwangju|suwon|ulsan|pangyo|seongnam|gyeonggi",
	"KW": "kuwait city|ahmadi|al ahmadi|hawalli|salmiya|farwaniya|shuwaikh|shuaiba|fahaheel",
	"KY": "george town|grand cayman",
	"KZ": "almaty|astana|nur sultan|shymkent|atyrau|aktau",
	"LA": "vientiane|luang prabang",
	"LB": "beirut|tripoli|sidon",
	"LI": "vaduz",
	"LK": "colombo|kandy|galle|negombo",
	"LR": "monrovia",
	"LS": "maseru",
	"LT": "vilnius|kaunas|klaipeda",
	"LU": "luxembourg city|esch sur alzette",
	"LV": "riga",
	"LY": "tripoli|benghazi|misrata",
	"MA": "casablanca|rabat|marrakech|marrakesh|tangier|tanger|agadir|fes",
	"MC": "monte carlo",
	"MD": "chisinau",
	"ME": "podgorica",
	"MG": "antananarivo",
	"MK": "skopje",
	"ML": "bamako",
	"MM": "yangon|mandalay|naypyidaw|nay pyi taw",
	"MN": "ulaanbaatar|ulan bator",
	"MR": "nouakchott",
	"MT": "valletta|sliema|st julians|birkirkara",
	"MU": "port louis|ebene",
	"MV": "hulhumale|addu city",
	"MW": "lilongwe|blantyre",
	"MX": "mexico city|guadalajara|monterrey|queretaro|tijuana|puebla|cancun|ciudad de mexico|ciudad juarez|leon guanajuato|san luis potosi",
	"MY": "kuala lumpur|kl|selangor|penang|pulau pinang|johor|cyberjaya|putrajaya|petaling jaya|shah alam|labuan|kedah|kelantan|melaka|malacca|negeri sembilan|pahang|perak|perlis|sabah|sarawak|terengganu|johor bahru|iskandar puteri|alor setar|sungai petani|kota bharu|seremban|nilai|kuantan|george town|georgetown|butterworth|bayan lepas|ipoh|kangar|kota kinabalu|sandakan|tawau|kuching|miri|sibu|bintulu|subang jaya|klang|kajang|bangi|kulim|port klang|puchong|cheras|ampang|bangsar|mont kiara|damansara|seri kembangan|semenyih|rawang|sepang|kepong|bukit jalil|kl sentral|kuala terengganu|kuala selangor|langkawi|taiping|bukit mertajam|batu kawan|muar|kluang|batu pahat|skudai|senai|pasir gudang|port dickson|medan tuanku|mount austin|taman austin|little india",
	"MZ": "maputo|beira|pemba",
	"NA": "windhoek|walvis bay",
	"NC": "noumea",
	"NE": "niamey",
	"NG": "lagos|abuja|ikeja|port harcourt|ibadan|kano|kaduna|benin city|warri|lekki",
	"NI": "managua",
	"NL": "amsterdam|rotterdam|the hague|utrecht|eindhoven|den haag|groningen|tilburg|breda|delft|leiden|arnhem|haarlem|almere|hoofddorp|schiphol|veldhoven|maastricht|noord holland|north holland|zuid holland|south holland|noord brabant",
	"NO": "oslo|bergen|stavanger|trondheim|kristiansand|tromso",
	"NP": "kathmandu|pokhara|lalitpur|biratnagar",
	"NZ": "auckland|wellington|christchurch|hamilton|tauranga|dunedin|queenstown|palmerston north|canterbury|waikato",
	"OM": "muscat|sohar|salalah|duqm|sur oman|nizwa",
	"PA": "panama city|colon panama",
	"PE": "lima|arequipa|trujillo",
	"PG": "port moresby|lae",
	"PH": "manila|metro manila|makati|taguig|cebu|quezon city|pasig|davao|bgc|mandaluyong|pasay|paranaque|muntinlupa|alabang|clark|laguna|cavite|batangas|pampanga|iloilo|bacolod|baguio",
	"PK": "karachi|lahore|islamabad|rawalpindi|faisalabad|peshawar|multan|sialkot|hyderabad|quetta|sindh|punjab",
	"PL": "warsaw|krakow|wroclaw|poznan|gdansk|lodz|katowice|gdynia|szczecin|lublin|rzeszow",
	"PR": "san juan",
	"PS": "ramallah|gaza|nablus|hebron|bethlehem",
	"PT": "lisbon|porto|braga|coimbra|lisboa|aveiro|funchal",
	"PY": "asuncion",
	"QA": "doha|lusail|al rayyan|al wakrah|al khor|ras laffan|mesaieed|dukhan",
	"RE": "st denis",
	"RO": "bucharest|cluj napoca|cluj|timisoara|iasi|brasov|constanta|sibiu",
	"RS": "belgrade|novi sad|nis serbia",
	"RU": "moscow|st petersburg|novosibirsk|yekaterinburg|kazan",
	"RW": "kigali",
	"SA": "riyadh|jeddah|jiddah|dammam|khobar|al khobar|dhahran|mecca|makkah|medina|madinah|jubail|al jubail|yanbu|neom|tabuk|abha|hofuf|al ahsa|taif|buraidah|qassim|jazan|jizan|najran|ras tanura|rabigh|eastern province",
	"SC": "mahe|victoria",
	"SD": "khartoum|port sudan|omdurman",
	"SE": "stockholm|gothenburg|malmo|uppsala|lund|goteborg|linkoping|vasteras|orebro",
	"SG": "tampines|jurong|jurong east|jurong west|woodlands|punggol|sengkang|bedok|yishun|hougang|serangoon|clementi|bishan|sembawang|changi|tuas|ang mo kio|toa payoh|bukit batok|bukit panjang|bukit timah|bukit merah|pasir ris|choa chu kang|raffles place|kent ridge|holland village|holland road|holland drive|clarke quay|clark quay|little india",
	"SI": "ljubljana|maribor",
	"SK": "bratislava|kosice|zilina",
	"SL": "freetown",
	"SN": "dakar",
	"SO": "mogadishu|hargeisa",
	"SR": "paramaribo",
	"SS": "juba",
	"SV": "san salvador",
	"SY": "damascus|aleppo|homs|latakia",
	"SZ": "mbabane|manzini",
	"TD": "ndjamena",
	"TG": "lome",
	"TH": "bangkok|chonburi|chiang mai|phuket|rayong|samut prakan|nonthaburi|pathum thani|ayutthaya|pattaya|hat yai|khon kaen|sriracha|si racha|surat thani",
	"TJ": "dushanbe",
	"TL": "dili",
	"TM": "ashgabat",
	"TN": "tunis|sfax|sousse",
	"TR": "istanbul|ankara|izmir|bursa|antalya|gaziantep|adana|kocaeli|gebze|mersin",
	"TT": "port of spain|san fernando trinidad",
	"TW": "taipei|new taipei|hsinchu|taichung|kaohsiung|tainan|taoyuan",
	"TZ": "dar es salaam|dodoma|arusha|zanzibar|mwanza",
	"UA": "kyiv|kiev|lviv|kharkiv|odesa|odessa|dnipro",
	"UG": "kampala|entebbe|jinja",
	"US": "new york|new york city|nyc|los angeles|san francisco|chicago|houston|dallas|austin|boston|seattle|atlanta|miami|denver|philadelphia|phoenix|san diego|san jose|san antonio|washington dc|washington|charlotte|detroit|minneapolis|portland|orlando|tampa|las vegas|nashville|pittsburgh|raleigh|st louis|cleveland|columbus|indianapolis|cincinnati|kansas city|salt lake city|sacramento|palo alto|mountain view|menlo park|sunnyvale|santa clara|cupertino|redmond|bellevue|cambridge|birmingham|wilmington|baltimore|jersey city|brooklyn|manhattan|savannah|augusta|boise|" + stateNames["US"],
	"UY": "montevideo",
	"UZ": "tashkent|samarkand",
	"VE": "caracas|maracaibo|valencia",
	"VN": "ho chi minh|ho chi minh city|hanoi|ha noi|da nang|danang|hai phong|haiphong|can tho|binh duong|dong nai|bac ninh|saigon|hcmc",
	"VU": "port vila",
	"WS": "apia",
	"XK": "pristina|prishtina",
	"YE": "sanaa|aden",
	"ZA": "johannesburg|cape town|durban|pretoria|sandton|centurion|midrand|port elizabeth|gqeberha|bloemfontein|gauteng|western cape|kwazulu natal|stellenbosch",
	"ZM": "lusaka|ndola|kitwe",
	"ZW": "harare|bulawayo",
}

// stateNames are the United States' states and Canada's provinces: a place
// ending in one is there, whatever its city is called elsewhere ("Dublin,
// Ohio"). Not New York or Washington, cities too ("London, New York"), nor
// Georgia, a country (settle).
var stateNames = map[string]string{
	"US": "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|west virginia|wisconsin|wyoming",
	"CA": "quebec|ontario|british columbia|alberta|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland|newfoundland and labrador|prince edward island",
}

// stateCodes are the short names of the United States' states and Canada's
// provinces, as addresses end in them ("Dublin, OH", "London, ON"), and the
// other countries' states that have the same letters: a city of theirs
// before it says which ("Perth, WA", "Chennai, TN", "Bogota, DC").
var stateCodes = map[string][]string{
	"US": strings.Fields("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY"),
	"CA": strings.Fields("AB BC MB NB NL NS NT NU ON PE QC SK YT"),
	"AE": {"AZ"}, "AU": {"NT", "WA"}, "BR": strings.Fields("AL MA MS MT PA PE SC"), "CN": strings.Fields("HI NM SC SD"), "CO": {"DC"},
	"ES": strings.Fields("CT GA MD NC"), "ID": strings.Fields("MA NT PA RI"), "IE": strings.Fields("CO MN MO"),
	"IN": strings.Fields("AR GA MN NL OR SK TN UT"), "IT": strings.Fields("AL AR CA CO CT MB ME MI MN MO MS MT PA PE RI VA VT"),
	"MX": strings.Fields("BC CO MI MO NL"), "NG": strings.Fields("DE LA NE RI"), "NL": strings.Fields("FL NB NH UT"), "PK": {"SD"},
	"PL": {"MA"}, "SE": {"AB"}, "VE": {"DC"}, "ZA": {"NC", "NL"},
}

// notCountries hold a country's name but are not one.
var notCountries = []string{"latin america", "south america", "north america", "central america", "bank of america"}

// place is a name's meaning: a country, or the countries that have a place so called.
type place struct {
	country string
	in      []string
}

var byPlace = sync.OnceValue(func() map[string]place {
	out := map[string]place{}
	for code, list := range placesOf {
		for name := range strings.SplitSeq(list, "|") {
			key := fold(name)
			out[key] = place{in: append(out[key].in, code)}
		}
	}
	for name, code := range byName() {
		out[name] = place{country: code}
	}
	for _, name := range notCountries {
		out[name] = place{}
	}
	return out
})

var byState = sync.OnceValue(func() map[string]string {
	out := map[string]string{}
	for code, list := range stateNames {
		for name := range strings.SplitSeq(list, "|") {
			out[name] = code
		}
	}
	return out
})
