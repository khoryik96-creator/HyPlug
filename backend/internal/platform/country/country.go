// Package country names countries by their ISO 3166-1 alpha-2 code, for
// documents the server writes (the web app uses the browser's own names), and
// reads the country a text names: a company website's, an ad's place.
package country

import (
	"maps"
	"slices"
	"strings"
	"sync"
	"unicode"

	"golang.org/x/text/language"
	"golang.org/x/text/unicode/norm"
)

// names are every country of the web app's lists (ALL_COUNTRIES in
// web/src/components/countries.ts, checked by a test), as the browser names
// them in English, but for a few shorter ("Hong Kong", "Myanmar").
var names = map[string]string{
	"AD": "Andorra", "AE": "United Arab Emirates", "AF": "Afghanistan", "AG": "Antigua & Barbuda", "AI": "Anguilla",
	"AL": "Albania", "AM": "Armenia", "AO": "Angola", "AR": "Argentina", "AS": "American Samoa", "AT": "Austria",
	"AU": "Australia", "AW": "Aruba", "AX": "Åland Islands", "AZ": "Azerbaijan", "BA": "Bosnia & Herzegovina",
	"BB": "Barbados", "BD": "Bangladesh", "BE": "Belgium", "BF": "Burkina Faso", "BG": "Bulgaria", "BH": "Bahrain",
	"BI": "Burundi", "BJ": "Benin", "BL": "St. Barthélemy", "BM": "Bermuda", "BN": "Brunei", "BO": "Bolivia",
	"BQ": "Caribbean Netherlands", "BR": "Brazil", "BS": "Bahamas", "BT": "Bhutan", "BW": "Botswana", "BY": "Belarus",
	"BZ": "Belize", "CA": "Canada", "CC": "Cocos (Keeling) Islands", "CD": "Congo - Kinshasa",
	"CF": "Central African Republic", "CG": "Congo - Brazzaville", "CH": "Switzerland", "CI": "Côte d’Ivoire",
	"CK": "Cook Islands", "CL": "Chile", "CM": "Cameroon", "CN": "China", "CO": "Colombia", "CR": "Costa Rica",
	"CU": "Cuba", "CV": "Cape Verde", "CW": "Curaçao", "CX": "Christmas Island", "CY": "Cyprus", "CZ": "Czechia",
	"DE": "Germany", "DJ": "Djibouti", "DK": "Denmark", "DM": "Dominica", "DO": "Dominican Republic", "DZ": "Algeria",
	"EC": "Ecuador", "EE": "Estonia", "EG": "Egypt", "EH": "Western Sahara", "ER": "Eritrea", "ES": "Spain",
	"ET": "Ethiopia", "FI": "Finland", "FJ": "Fiji", "FK": "Falkland Islands", "FM": "Micronesia", "FO": "Faroe Islands",
	"FR": "France", "GA": "Gabon", "GB": "United Kingdom", "GD": "Grenada", "GE": "Georgia", "GF": "French Guiana",
	"GG": "Guernsey", "GH": "Ghana", "GI": "Gibraltar", "GL": "Greenland", "GM": "Gambia", "GN": "Guinea",
	"GP": "Guadeloupe", "GQ": "Equatorial Guinea", "GR": "Greece", "GS": "South Georgia & South Sandwich Islands",
	"GT": "Guatemala", "GU": "Guam", "GW": "Guinea-Bissau", "GY": "Guyana", "HK": "Hong Kong", "HN": "Honduras",
	"HR": "Croatia", "HT": "Haiti", "HU": "Hungary", "ID": "Indonesia", "IE": "Ireland", "IL": "Israel",
	"IM": "Isle of Man", "IN": "India", "IO": "British Indian Ocean Territory", "IQ": "Iraq", "IR": "Iran",
	"IS": "Iceland", "IT": "Italy", "JE": "Jersey", "JM": "Jamaica", "JO": "Jordan", "JP": "Japan", "KE": "Kenya",
	"KG": "Kyrgyzstan", "KH": "Cambodia", "KI": "Kiribati", "KM": "Comoros", "KN": "St. Kitts & Nevis",
	"KP": "North Korea", "KR": "South Korea", "KW": "Kuwait", "KY": "Cayman Islands", "KZ": "Kazakhstan", "LA": "Laos",
	"LB": "Lebanon", "LC": "St. Lucia", "LI": "Liechtenstein", "LK": "Sri Lanka", "LR": "Liberia", "LS": "Lesotho",
	"LT": "Lithuania", "LU": "Luxembourg", "LV": "Latvia", "LY": "Libya", "MA": "Morocco", "MC": "Monaco",
	"MD": "Moldova", "ME": "Montenegro", "MF": "St. Martin", "MG": "Madagascar", "MH": "Marshall Islands",
	"MK": "North Macedonia", "ML": "Mali", "MM": "Myanmar", "MN": "Mongolia", "MO": "Macao",
	"MP": "Northern Mariana Islands", "MQ": "Martinique", "MR": "Mauritania", "MS": "Montserrat", "MT": "Malta",
	"MU": "Mauritius", "MV": "Maldives", "MW": "Malawi", "MX": "Mexico", "MY": "Malaysia", "MZ": "Mozambique",
	"NA": "Namibia", "NC": "New Caledonia", "NE": "Niger", "NF": "Norfolk Island", "NG": "Nigeria", "NI": "Nicaragua",
	"NL": "Netherlands", "NO": "Norway", "NP": "Nepal", "NR": "Nauru", "NU": "Niue", "NZ": "New Zealand", "OM": "Oman",
	"PA": "Panama", "PE": "Peru", "PF": "French Polynesia", "PG": "Papua New Guinea", "PH": "Philippines",
	"PK": "Pakistan", "PL": "Poland", "PM": "St. Pierre & Miquelon", "PN": "Pitcairn Islands", "PR": "Puerto Rico",
	"PS": "Palestine", "PT": "Portugal", "PW": "Palau", "PY": "Paraguay", "QA": "Qatar", "RE": "Réunion",
	"RO": "Romania", "RS": "Serbia", "RU": "Russia", "RW": "Rwanda", "SA": "Saudi Arabia", "SB": "Solomon Islands",
	"SC": "Seychelles", "SD": "Sudan", "SE": "Sweden", "SG": "Singapore", "SH": "St. Helena", "SI": "Slovenia",
	"SJ": "Svalbard & Jan Mayen", "SK": "Slovakia", "SL": "Sierra Leone", "SM": "San Marino", "SN": "Senegal",
	"SO": "Somalia", "SR": "Suriname", "SS": "South Sudan", "ST": "São Tomé & Príncipe", "SV": "El Salvador",
	"SX": "Sint Maarten", "SY": "Syria", "SZ": "Eswatini", "TC": "Turks & Caicos Islands", "TD": "Chad",
	"TF": "French Southern Territories", "TG": "Togo", "TH": "Thailand", "TJ": "Tajikistan", "TK": "Tokelau",
	"TL": "Timor-Leste", "TM": "Turkmenistan", "TN": "Tunisia", "TO": "Tonga", "TR": "Türkiye",
	"TT": "Trinidad & Tobago", "TV": "Tuvalu", "TW": "Taiwan", "TZ": "Tanzania", "UA": "Ukraine", "UG": "Uganda",
	"US": "United States", "UY": "Uruguay", "UZ": "Uzbekistan", "VA": "Vatican City", "VC": "St. Vincent & Grenadines",
	"VE": "Venezuela", "VG": "British Virgin Islands", "VI": "U.S. Virgin Islands", "VN": "Vietnam", "VU": "Vanuatu",
	"WF": "Wallis & Futuna", "WS": "Samoa", "XK": "Kosovo", "YE": "Yemen", "YT": "Mayotte", "ZA": "South Africa",
	"ZM": "Zambia", "ZW": "Zimbabwe",
}

// alsoCalled are a country's other names, as people and websites write them,
// and as fold leaves them. "Korea" is South Korea, and "Congo" (ISO's) the
// Republic of the Congo. A name browsers may write another way is here too
// ("Hong Kong" is their "Hong Kong SAR China"): the web app and the CV reader
// know the same names (web/src/components/countryNames.ts,
// ai/src/hiringplug_ai/parsing/countries.py; tests compare them).
var alsoCalled = map[string]string{
	"AE": "uae|emirates", "AG": "antigua", "AT": "osterreich", "AX": "aland", "BA": "bosnia",
	"BL": "st barthelemy|st barths|st barts", "BN": "brunei darussalam",
	"BO": "bolivia plurinational state of|plurinational state of bolivia",
	"BQ": "bonaire|bonaire sint eustatius and saba", "BR": "brasil", "BY": "byelorussia",
	"CC": "cocos islands|keeling islands",
	"CD": "dr congo|drc|congo drc|congo kinshasa|democratic republic of congo|congo democratic republic of|zaire",
	"CG": "congo|congo republic|congo brazzaville", "CH": "schweiz", "CI": "ivory coast|cote d ivoire",
	"CN": "peoples republic of china|prc|china prc|mainland china", "CV": "cabo verde", "CZ": "czechia|czech republic",
	"DE": "deutschland", "DK": "danmark", "DO": "dominican rep", "ES": "espana",
	"FK": "falklands|falkland islands malvinas", "FM": "federated states of micronesia|micronesia federated states of",
	"FO": "faeroe islands|faroes",
	"GB": "uk|great britain|britain|england|scotland|wales|northern ireland|united kingdom of great britain and northern ireland",
	"GS": "south georgia", "HK": "hong kong|hong kong sar|hong kong sar china|hong kong china|hongkong", "IE": "eire",
	"IR": "iran islamic republic of", "IT": "italia", "KG": "kyrgyz republic", "KN": "st kitts",
	"KP": "dprk|korea north|korea democratic peoples republic of|democratic peoples republic of korea",
	"KR": "korea|korea south|korea republic of", "LA": "lao|lao pdr|lao peoples democratic republic",
	"LY": "libyan arab jamahiriya", "MD": "moldova republic of", "MF": "st martin french part",
	"MK": "north macedonia|macedonia|fyrom|macedonia former yugoslav republic of", "MM": "myanmar|burma|myanmar burma",
	"MO": "macao|macau|macao sar|macau sar|macao sar china|macau sar china", "NL": "holland|nederland", "NO": "norge",
	"PH": "philippine", "PL": "polska", "PN": "pitcairn",
	"PS": "palestine|palestinian territories|palestinian territory|palestinian territory occupied|palestine state of",
	"RU": "russian federation", "SA": "ksa|saudi", "SE": "sverige", "SH": "st helena ascension and tristan da cunha",
	"SJ": "svalbard", "SK": "slovak republic", "ST": "sao tome", "SX": "st maarten|sint maarten dutch part",
	"SY": "syrian arab republic", "SZ": "eswatini|swaziland", "TL": "east timor", "TR": "turkiye|turkey",
	"TT": "trinidad", "TW": "taiwan roc|taiwan province of china|chinese taipei|republic of china",
	"TZ": "tanzania united republic of", "US": "usa|us|united states of america|america", "VA": "vatican|holy see",
	"VC": "st vincent", "VE": "venezuela bolivarian republic of", "VG": "bvi|virgin islands british",
	"VI": "us virgin islands|virgin islands us", "VN": "viet nam",
}

// titles come before a country's name in its official one ("Kingdom of Saudi Arabia").
var titles = []string{"republic of ", "kingdom of ", "state of ", "sultanate of ", "federal republic of ", "islamic republic of ",
	"commonwealth of ", "union of ", "united republic of ", "federative republic of ", "socialist republic of "}

// Name returns a country's English name, or the code itself when unknown.
func Name(code string) string {
	if n, ok := names[code]; ok {
		return n
	}
	return code
}

// Codes are every country's code, in order.
func Codes() []string { return slices.Sorted(maps.Keys(names)) }

var byName = sync.OnceValue(func() map[string]string {
	out := map[string]string{}
	for code, name := range names {
		out[fold(name)] = code
	}
	for code, also := range alsoCalled {
		for name := range strings.SplitSeq(also, "|") {
			out[name] = code
		}
	}
	return out
})

// Named is the code of the country a text is the name of, however it is
// usually written ("Saudi Arabia", "KSA", "Türkiye", "Turkey", "Viet Nam",
// "Korea, Republic of"); "" when it is not a country's name.
func Named(text string) string {
	name := fold(text)
	if code := byName()[name]; code != "" {
		return code
	}
	for _, t := range titles {
		if rest, ok := strings.CutPrefix(name, t); ok && byName()[rest] != "" {
			return byName()[rest]
		}
	}
	return ""
}

// Code is Named, or the country of an ISO code: two letters in any case, or
// three in capitals ("SAU"). Letters that are no country's code give "".
func Code(text string) string {
	text = strings.TrimSpace(text)
	if code := strings.ToUpper(text); names[code] != "" {
		return code
	}
	if code := Named(text); code != "" {
		return code
	}
	if len(text) == 3 && text == strings.ToUpper(text) {
		if r, err := language.ParseRegion(text); err == nil && names[r.String()] != "" {
			return r.String()
		}
	}
	return ""
}

// fold is a name as the lists here have it: small letters without accents,
// full stops, apostrophes or "the", its words a space apart ("St. Kitts &
// Nevis", "Saint Kitts and Nevis": "st kitts and nevis").
func fold(text string) string { return strings.Join(foldedWords(text), " ") }

func foldedWords(text string) []string {
	plain := strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Mn, r) || strings.ContainsRune(".'’", r) {
			return -1
		}
		return r
	}, norm.NFD.String(strings.ReplaceAll(strings.ToLower(text), "&", " and ")))
	words := strings.FieldsFunc(plain, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
	out := words[:0]
	for _, w := range words {
		switch w {
		case "the":
		case "saint":
			out = append(out, "st")
		default:
			out = append(out, w)
		}
	}
	return out
}
