package jobs

import (
	"strings"
	"unicode"
)

// isLetters reports a word that is letters a company goes by ("XLO", "3K",
// "QwZ"), not a word: at least two capitals, or a capital and a digit. Not
// those that job titles and places are full of (HR, KL).
func isLetters(w string) bool {
	capitals, digits := 0, 0
	for _, r := range w {
		switch {
		case unicode.IsUpper(r):
			capitals++
		case unicode.IsDigit(r):
			digits++
		}
	}
	up := strings.ToUpper(w)
	return capitals > 0 && capitals+digits > 1 && !jobLetters[up] && !placeLetters[up]
}

func wordSet(s string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(s) {
		out[w] = true
	}
	return out
}

var (
	// jobWords are words of job titles that a company may be named after too.
	jobWords = wordSet(`account accounts accounting admin advisory analytics architect asset assurance audit automation automotive
		aviation beauty brand branding business care chemical civil claims clinical cloud commerce commercial compliance
		construction consumer content contract corporate creative credit customer cyber data design development electrical
		electronics engineering enterprise estate events facilities fashion finance financial fintech fleet food foods fund game
		gaming health healthcare home hospitality hotel human industrial information infrastructure innovation insurance
		investment knowledge lead learning legal life logistics maintenance manufacturing marine market marketing mechanical
		media medical merchandising mobile motor network nursing office operations payment payments payroll people pharma
		pharmacy planning platform plant portfolio private process procurement product production professional program project
		property public quality recruitment regional research resource resources retail risk safety sales science security senior
		service shipping social software sourcing store strategic strategy supply support sustainability system talent tax
		technical telecom test testing trade trading training transport travel treasury venture warehouse wealth web workplace`)
	// jobLetters are letters in job titles and ads that a company's may be too.
	jobLetters = wordSet(`AE AI AM AML AP API AR ASM AVP AWS B2B B2C BA BD BDE BDM BDR BI BIM BU CAD CCO CDO CEO CFO CHRO CIO CISO CMO CNC
		COO CPA CRM CRO CS CSM CSO CSR CTO CX DBA EA EHS EPC ER ERP ESG EVP FMCG FX GIS GL GM GRC GST GTM HR HRBP HSE IC ICT IE IFRS
		IOS IOT IP ISO IT KAM KPI KYC MBA MD MEP MIS ML MNC NGO NSM ODM OEM OT PA PD PHP PIC PLC PM PMO PO PR PWM QA QC QS RF RM RPA
		RSM SA SAP SCM SDR SE SEM SEO SME SOC SOP SQL SRE SVP TA TL TPM UI UX VAT VIP VM VP`)
	// describing are words a client's description starts with when its "a" was left out.
	describing = wordSet(`leading established major large top global regional local international multinational listed public-listed
		private privately-held family-owned government-linked well-known well-established renowned reputable reputed prominent
		growing fast-growing fast-paced high-growth innovative award-winning world-class`)
	// shortened are words whose full stop ends no sentence.
	shortened = wordSet(`approx est no co inc ltd pte corp sdn bhd st dr incl`)
	// placeLetters are towns, states, regions and countries as people write them.
	placeLetters = wordSet(`KL PJ JB KK KB KT BP SP SJ USJ TTDI KLCC KLIA MY SG ID TH VN PH HK CN TW JP KR IN LK BD PK AU NZ UK US USA UAE
		EU KSA NS NY LA SF HCM HCMC BKK SEA APAC ASEAN EMEA GCC ANZ CBD`)
)
