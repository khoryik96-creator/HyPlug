/**
 * The currencies offered wherever one is chosen, those used most here first,
 * then by code. The same ones HyPlug reads in a salary typed in words
 * (backend/internal/platform/currencies, whose test checks this list).
 */
export const CURRENCIES = [
  "MYR", "SGD", "USD", "IDR", "THB", "PHP", "VND", "INR", "CNY", "HKD", "AUD", "GBP", "EUR", "JPY", "CHF", "AED",
  "ARS", "BDT", "BHD", "BND", "BRL", "CAD", "CLP", "COP", "CZK", "DKK", "EGP", "FJD", "GHS", "HUF", "ILS", "ISK",
  "JOD", "KES", "KHR", "KRW", "KWD", "KZT", "LAK", "LKR", "MAD", "MMK", "MNT", "MOP", "MUR", "MVR", "MXN", "NGN",
  "NOK", "NPR", "NZD", "OMR", "PEN", "PGK", "PKR", "PLN", "QAR", "RON", "RUB", "SAR", "SEK", "TRY", "TWD", "UAH",
  "UZS", "XOF", "ZAR",
];

// What else money is written with, whichever country's: kept from the AI in an
// email (aiEmail/mask.ts). The server's list has the same ones (same test).
export const CURRENCY_SIGNS = ["$", "€", "£", "¥", "₩", "₹", "₱", "฿", "₫", "₺", "៛", "₭", "₪", "৳", "₸", "₮", "₴", "₽", "₦", "GH₵", "zł", "Kč"];
export const CURRENCY_SHORT = ["RM", "RMB", "NTD", "Rs", "Rp", "SFr", "Dhs", "Dh", "KSh"];
export const CURRENCY_NAMES = [
  "ringgit", "dollar", "euro", "pound", "sterling", "franc", "yen", "yuan", "renminbi", "rupee", "rupiah", "baht",
  "peso", "dong", "đồng", "dirham", "riyal", "rial", "dinar", "lira", "krona", "krone", "kroner", "kronor", "króna",
  "zloty", "złoty", "koruna", "crown", "forint", "leu", "lei", "hryvnia", "ruble", "rouble", "rand", "taka", "kyat",
  "kip", "riel", "pataca", "rufiyaa", "tenge", "som", "tugrik", "togrog", "naira", "shilling", "cedi", "shekel",
  "real", "reais", "sol", "kina", "won",
];
