"""Every country by its names, and what its people are called, for a CV's own
fields: "Nationality: Saudi", "Country of residence: Kuwait", the end of an
address. Never for a sentence: Jordan, Chad, Georgia or Kenya in one may be a
person, a town or a school (residence.py keeps its shorter lists for those).
Nothing here is guessed: a word that is no country's gives None."""

from __future__ import annotations

import re
import unicodedata

# The names HyPlug shows (backend/internal/platform/country/country.go; a test compares them).
NAMES = {
    "AD": "Andorra", "AE": "United Arab Emirates", "AF": "Afghanistan", "AG": "Antigua & Barbuda",
    "AI": "Anguilla", "AL": "Albania", "AM": "Armenia", "AO": "Angola", "AR": "Argentina",
    "AS": "American Samoa", "AT": "Austria", "AU": "Australia", "AW": "Aruba", "AX": "Åland Islands",
    "AZ": "Azerbaijan", "BA": "Bosnia & Herzegovina", "BB": "Barbados", "BD": "Bangladesh",
    "BE": "Belgium", "BF": "Burkina Faso", "BG": "Bulgaria", "BH": "Bahrain", "BI": "Burundi",
    "BJ": "Benin", "BL": "St. Barthélemy", "BM": "Bermuda", "BN": "Brunei", "BO": "Bolivia",
    "BQ": "Caribbean Netherlands", "BR": "Brazil", "BS": "Bahamas", "BT": "Bhutan", "BW": "Botswana",
    "BY": "Belarus", "BZ": "Belize", "CA": "Canada", "CC": "Cocos (Keeling) Islands",
    "CD": "Congo - Kinshasa", "CF": "Central African Republic", "CG": "Congo - Brazzaville",
    "CH": "Switzerland", "CI": "Côte d’Ivoire", "CK": "Cook Islands", "CL": "Chile", "CM": "Cameroon",
    "CN": "China", "CO": "Colombia", "CR": "Costa Rica", "CU": "Cuba", "CV": "Cape Verde",
    "CW": "Curaçao", "CX": "Christmas Island", "CY": "Cyprus", "CZ": "Czechia", "DE": "Germany",
    "DJ": "Djibouti", "DK": "Denmark", "DM": "Dominica", "DO": "Dominican Republic", "DZ": "Algeria",
    "EC": "Ecuador", "EE": "Estonia", "EG": "Egypt", "EH": "Western Sahara", "ER": "Eritrea",
    "ES": "Spain", "ET": "Ethiopia", "FI": "Finland", "FJ": "Fiji", "FK": "Falkland Islands",
    "FM": "Micronesia", "FO": "Faroe Islands", "FR": "France", "GA": "Gabon", "GB": "United Kingdom",
    "GD": "Grenada", "GE": "Georgia", "GF": "French Guiana", "GG": "Guernsey", "GH": "Ghana",
    "GI": "Gibraltar", "GL": "Greenland", "GM": "Gambia", "GN": "Guinea", "GP": "Guadeloupe",
    "GQ": "Equatorial Guinea", "GR": "Greece", "GS": "South Georgia & South Sandwich Islands",
    "GT": "Guatemala", "GU": "Guam", "GW": "Guinea-Bissau", "GY": "Guyana", "HK": "Hong Kong",
    "HN": "Honduras", "HR": "Croatia", "HT": "Haiti", "HU": "Hungary", "ID": "Indonesia", "IE": "Ireland",
    "IL": "Israel", "IM": "Isle of Man", "IN": "India", "IO": "British Indian Ocean Territory",
    "IQ": "Iraq", "IR": "Iran", "IS": "Iceland", "IT": "Italy", "JE": "Jersey", "JM": "Jamaica",
    "JO": "Jordan", "JP": "Japan", "KE": "Kenya", "KG": "Kyrgyzstan", "KH": "Cambodia", "KI": "Kiribati",
    "KM": "Comoros", "KN": "St. Kitts & Nevis", "KP": "North Korea", "KR": "South Korea", "KW": "Kuwait",
    "KY": "Cayman Islands", "KZ": "Kazakhstan", "LA": "Laos", "LB": "Lebanon", "LC": "St. Lucia",
    "LI": "Liechtenstein", "LK": "Sri Lanka", "LR": "Liberia", "LS": "Lesotho", "LT": "Lithuania",
    "LU": "Luxembourg", "LV": "Latvia", "LY": "Libya", "MA": "Morocco", "MC": "Monaco", "MD": "Moldova",
    "ME": "Montenegro", "MF": "St. Martin", "MG": "Madagascar", "MH": "Marshall Islands",
    "MK": "North Macedonia", "ML": "Mali", "MM": "Myanmar", "MN": "Mongolia", "MO": "Macao",
    "MP": "Northern Mariana Islands", "MQ": "Martinique", "MR": "Mauritania", "MS": "Montserrat",
    "MT": "Malta", "MU": "Mauritius", "MV": "Maldives", "MW": "Malawi", "MX": "Mexico", "MY": "Malaysia",
    "MZ": "Mozambique", "NA": "Namibia", "NC": "New Caledonia", "NE": "Niger", "NF": "Norfolk Island",
    "NG": "Nigeria", "NI": "Nicaragua", "NL": "Netherlands", "NO": "Norway", "NP": "Nepal", "NR": "Nauru",
    "NU": "Niue", "NZ": "New Zealand", "OM": "Oman", "PA": "Panama", "PE": "Peru",
    "PF": "French Polynesia", "PG": "Papua New Guinea", "PH": "Philippines", "PK": "Pakistan",
    "PL": "Poland", "PM": "St. Pierre & Miquelon", "PN": "Pitcairn Islands", "PR": "Puerto Rico",
    "PS": "Palestine", "PT": "Portugal", "PW": "Palau", "PY": "Paraguay", "QA": "Qatar", "RE": "Réunion",
    "RO": "Romania", "RS": "Serbia", "RU": "Russia", "RW": "Rwanda", "SA": "Saudi Arabia",
    "SB": "Solomon Islands", "SC": "Seychelles", "SD": "Sudan", "SE": "Sweden", "SG": "Singapore",
    "SH": "St. Helena", "SI": "Slovenia", "SJ": "Svalbard & Jan Mayen", "SK": "Slovakia",
    "SL": "Sierra Leone", "SM": "San Marino", "SN": "Senegal", "SO": "Somalia", "SR": "Suriname",
    "SS": "South Sudan", "ST": "São Tomé & Príncipe", "SV": "El Salvador", "SX": "Sint Maarten",
    "SY": "Syria", "SZ": "Eswatini", "TC": "Turks & Caicos Islands", "TD": "Chad",
    "TF": "French Southern Territories", "TG": "Togo", "TH": "Thailand", "TJ": "Tajikistan",
    "TK": "Tokelau", "TL": "Timor-Leste", "TM": "Turkmenistan", "TN": "Tunisia", "TO": "Tonga",
    "TR": "Türkiye", "TT": "Trinidad & Tobago", "TV": "Tuvalu", "TW": "Taiwan", "TZ": "Tanzania",
    "UA": "Ukraine", "UG": "Uganda", "US": "United States", "UY": "Uruguay", "UZ": "Uzbekistan",
    "VA": "Vatican City", "VC": "St. Vincent & Grenadines", "VE": "Venezuela",
    "VG": "British Virgin Islands", "VI": "U.S. Virgin Islands", "VN": "Vietnam", "VU": "Vanuatu",
    "WF": "Wallis & Futuna", "WS": "Samoa", "XK": "Kosovo", "YE": "Yemen", "YT": "Mayotte",
    "ZA": "South Africa", "ZM": "Zambia", "ZW": "Zimbabwe",
}  # fmt: skip

# Their other names, as fold leaves them, "|" between: country.go's alsoCalled.
ALSO_CALLED = {
    "AE": "uae|emirates", "AG": "antigua", "AT": "osterreich", "AX": "aland", "BA": "bosnia",
    "BL": "st barthelemy|st barths|st barts", "BN": "brunei darussalam",
    "BO": "bolivia plurinational state of|plurinational state of bolivia",
    "BQ": "bonaire|bonaire sint eustatius and saba", "BR": "brasil", "BY": "byelorussia",
    "CC": "cocos islands|keeling islands",
    "CD": "dr congo|drc|congo drc|congo kinshasa|democratic republic of congo|congo democratic republic of|zaire",  # noqa: E501
    "CG": "congo|congo republic|congo brazzaville", "CH": "schweiz", "CI": "ivory coast|cote d ivoire",
    "CN": "peoples republic of china|prc|china prc|mainland china", "CV": "cabo verde",
    "CZ": "czechia|czech republic", "DE": "deutschland", "DK": "danmark", "DO": "dominican rep",
    "ES": "espana", "FK": "falklands|falkland islands malvinas",
    "FM": "federated states of micronesia|micronesia federated states of", "FO": "faeroe islands|faroes",
    "GB": "uk|great britain|britain|england|scotland|wales|northern ireland|united kingdom of great britain and northern ireland",  # noqa: E501
    "GS": "south georgia", "HK": "hong kong|hong kong sar|hong kong sar china|hong kong china|hongkong",
    "IE": "eire", "IR": "iran islamic republic of", "IT": "italia", "KG": "kyrgyz republic",
    "KN": "st kitts",
    "KP": "dprk|korea north|korea democratic peoples republic of|democratic peoples republic of korea",
    "KR": "korea|korea south|korea republic of", "LA": "lao|lao pdr|lao peoples democratic republic",
    "LY": "libyan arab jamahiriya", "MD": "moldova republic of", "MF": "st martin french part",
    "MK": "north macedonia|macedonia|fyrom|macedonia former yugoslav republic of",
    "MM": "myanmar|burma|myanmar burma",
    "MO": "macao|macau|macao sar|macau sar|macao sar china|macau sar china", "NL": "holland|nederland",
    "NO": "norge", "PH": "philippine", "PL": "polska", "PN": "pitcairn",
    "PS": "palestine|palestinian territories|palestinian territory|palestinian territory occupied|palestine state of",  # noqa: E501
    "RU": "russian federation", "SA": "ksa|saudi", "SE": "sverige",
    "SH": "st helena ascension and tristan da cunha", "SJ": "svalbard", "SK": "slovak republic",
    "ST": "sao tome", "SX": "st maarten|sint maarten dutch part", "SY": "syrian arab republic",
    "SZ": "eswatini|swaziland", "TL": "east timor", "TR": "turkiye|turkey", "TT": "trinidad",
    "TW": "taiwan roc|taiwan province of china|chinese taipei|republic of china",
    "TZ": "tanzania united republic of", "US": "usa|us|united states of america|america",
    "VA": "vatican|holy see", "VC": "st vincent", "VE": "venezuela bolivarian republic of",
    "VG": "bvi|virgin islands british", "VI": "us virgin islands|virgin islands us", "VN": "viet nam",
}  # fmt: skip

# What each country's people are called: the web's PEOPLES (web/src/components/countryNames.ts), which
# reads a spreadsheet's Nationality column. "Dominican" and "Congolese" are two countries' each: in none.
PEOPLES = {
    "AD": "andorran", "AE": "emirati|emirian", "AF": "afghan|afghani", "AG": "antiguan", "AL": "albanian",
    "AM": "armenian", "AO": "angolan", "AR": "argentine|argentinian|argentinean", "AT": "austrian",
    "AU": "australian", "AZ": "azerbaijani|azeri", "BA": "bosnian", "BB": "barbadian",
    "BD": "bangladeshi", "BE": "belgian", "BF": "burkinabe", "BG": "bulgarian", "BH": "bahraini",
    "BI": "burundian", "BJ": "beninese", "BM": "bermudian", "BN": "bruneian", "BO": "bolivian",
    "BR": "brazilian", "BS": "bahamian", "BT": "bhutanese", "BW": "botswanan|motswana",
    "BY": "belarusian|belarussian", "BZ": "belizean", "CA": "canadian", "CF": "central african",
    "CH": "swiss", "CI": "ivorian", "CL": "chilean", "CM": "cameroonian", "CN": "chinese",
    "CO": "colombian", "CR": "costa rican", "CU": "cuban", "CV": "cape verdean", "CY": "cypriot",
    "CZ": "czech", "DE": "german", "DJ": "djiboutian", "DK": "danish", "DZ": "algerian",
    "EC": "ecuadorian|ecuadorean", "EE": "estonian", "EG": "egyptian", "ER": "eritrean", "ES": "spanish",
    "ET": "ethiopian", "FI": "finnish", "FJ": "fijian", "FM": "micronesian", "FR": "french",
    "GA": "gabonese", "GB": "british|english|scottish|welsh", "GD": "grenadian", "GE": "georgian",
    "GH": "ghanaian|ghanian", "GI": "gibraltarian", "GM": "gambian", "GN": "guinean",
    "GQ": "equatorial guinean", "GR": "greek", "GT": "guatemalan", "GY": "guyanese",
    "HK": "hongkonger|hong konger|hong kongese", "HN": "honduran", "HR": "croatian|croat",
    "HT": "haitian", "HU": "hungarian", "ID": "indonesian", "IE": "irish", "IL": "israeli",
    "IN": "indian", "IQ": "iraqi", "IR": "iranian", "IS": "icelandic|icelander", "IT": "italian",
    "JM": "jamaican", "JO": "jordanian", "JP": "japanese", "KE": "kenyan", "KG": "kyrgyz|kyrgyzstani",
    "KH": "cambodian|khmer", "KM": "comorian", "KP": "north korean", "KR": "korean|south korean",
    "KW": "kuwaiti", "KY": "caymanian", "KZ": "kazakh|kazakhstani", "LA": "laotian", "LB": "lebanese",
    "LI": "liechtensteiner", "LK": "sri lankan|srilankan", "LR": "liberian", "LS": "basotho|mosotho",
    "LT": "lithuanian", "LU": "luxembourger|luxembourgish", "LV": "latvian", "LY": "libyan",
    "MA": "moroccan", "MC": "monegasque|monacan", "MD": "moldovan", "ME": "montenegrin", "MG": "malagasy",
    "MK": "macedonian", "ML": "malian", "MM": "burmese", "MN": "mongolian", "MO": "macanese",
    "MR": "mauritanian", "MT": "maltese", "MU": "mauritian", "MV": "maldivian", "MW": "malawian",
    "MX": "mexican", "MY": "malaysian", "MZ": "mozambican", "NA": "namibian", "NE": "nigerien",
    "NG": "nigerian", "NI": "nicaraguan", "NL": "dutch", "NO": "norwegian", "NP": "nepali|nepalese",
    "NR": "nauruan", "NZ": "new zealander|kiwi", "OM": "omani", "PA": "panamanian", "PE": "peruvian",
    "PG": "papua new guinean", "PH": "filipino|filipina", "PK": "pakistani", "PL": "polish",
    "PR": "puerto rican", "PS": "palestinian", "PT": "portuguese", "PW": "palauan", "PY": "paraguayan",
    "QA": "qatari", "RO": "romanian", "RS": "serbian|serb", "RU": "russian", "RW": "rwandan",
    "SA": "saudi|saudi arabian", "SB": "solomon islander", "SC": "seychellois", "SD": "sudanese",
    "SE": "swedish", "SG": "singaporean", "SI": "slovenian|slovene", "SK": "slovak|slovakian",
    "SL": "sierra leonean", "SM": "sammarinese", "SN": "senegalese", "SO": "somali|somalian",
    "SR": "surinamese", "SS": "south sudanese", "ST": "sao tomean", "SV": "salvadoran|salvadorean",
    "SY": "syrian", "SZ": "swazi", "TD": "chadian", "TG": "togolese", "TH": "thai",
    "TJ": "tajik|tajikistani", "TL": "timorese|east timorese", "TM": "turkmen", "TN": "tunisian",
    "TO": "tongan", "TR": "turkish", "TT": "trinidadian", "TV": "tuvaluan", "TW": "taiwanese",
    "TZ": "tanzanian", "UA": "ukrainian", "UG": "ugandan", "US": "american", "UY": "uruguayan",
    "UZ": "uzbek|uzbekistani", "VE": "venezuelan", "VN": "vietnamese", "VU": "ni vanuatu", "WS": "samoan",
    "XK": "kosovar|kosovan", "YE": "yemeni|yemenite", "ZA": "south african", "ZM": "zambian",
    "ZW": "zimbabwean",
}  # fmt: skip

_TITLES = (
    "republic of ", "kingdom of ", "state of ", "sultanate of ", "federal republic of ",
    "islamic republic of ", "commonwealth of ", "union of ", "united republic of ",
    "federative republic of ", "socialist republic of ",
)  # fmt: skip


def plain(text: str) -> str:
    """Text without its accents: "Türkiye" is "Turkiye"."""
    return "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))


def fold(text: str) -> str:
    """Small letters without accents, full stops, apostrophes or "the":
    "St. Kitts & Nevis" is "st kitts and nevis"."""
    small = re.sub(r"[.'\u2019]", "", plain(text.lower().replace("&", " and ")))
    words = ("st" if w == "saint" else w for w in re.findall(r"[^\W_]+", small))
    return " ".join(w for w in words if w != "the")


def _by(lists: dict[str, str]) -> dict[str, str]:
    return {name: code for code, names in lists.items() for name in names.split("|")}


BY_NAME = {**_by(ALSO_CALLED), **{fold(name): code for code, name in NAMES.items()}}
_BY_PEOPLE = {**_by(PEOPLES), **BY_NAME}
_LONGEST = max(len(name.split()) for name in _BY_PEOPLE)


def country_named(text: str) -> str | None:
    """The code of the country a text is the name of ("Saudi Arabia", "KSA", "Republic of Korea")."""
    name = fold(text)
    for title in ("", *_TITLES):
        if name.startswith(title) and (code := BY_NAME.get(name[len(title) :])):
            return code
    return None


# A country's name and then a residence or a pass there: someone who lives there, not its citizen.
_LIVES_THERE = re.compile(r"(?:pr|permanent|resident|residence|residency|visa|permit|pass|holder)\b")


def nationality_named(text: str, whole: bool = False) -> str | None:
    """The code of the nationality a field starts with (or, whole, is), as a
    people or a country ("Saudi", "South African (Zulu)", "Kuwait"), not one
    its holder only lives in ("Kuwait resident", "Canada PR")."""
    words = fold(text).split()
    for n in range(min(_LONGEST, len(words)), 0, -1):
        said, rest = " ".join(words[:n]), " ".join(words[n:])
        if code := _BY_PEOPLE.get(said) or country_named(said):
            return None if _LIVES_THERE.match(rest) or (whole and rest) else code
    return None
