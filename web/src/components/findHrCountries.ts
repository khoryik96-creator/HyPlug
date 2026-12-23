// The countries Find HR offers: every one HyPlug has LinkedIn's number for (the server's HRCountries).

/** First in the list until a person stars their own. */
export const FIND_HR_USUAL: readonly string[] = ["MY", "SG", "ID", "PH", "TH", "VN", "HK", "TW", "CN", "JP", "KR", "IN", "AU", "NZ", "AE", "GB", "US"];

/**
 * Not offered: small territories LinkedIn has no number for, or whose number is not sure (Anywhere finds their people).
 * All others are in HRCountries (backend/internal/modules/contacts/hr_scan_countries.go), checked by a test there.
 */
export const NO_LINKEDIN_NUMBER: readonly string[] = ["AX", "BL", "BQ", "CC", "CW", "EH", "FK", "GS", "IO", "MF", "PN", "SJ", "SX", "TF"];
