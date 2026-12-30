package jobs

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestATitleWithoutTheClient(t *testing.T) {
	maju := Client{Name: "Maju Foods Sdn Bhd", Website: "https://www.majufoods.com.my"}
	for title, want := range map[string]string{
		"Finance Manager":                          "Finance Manager",
		"Finance Manager (Maju Foods)":             "Finance Manager",
		"Finance Manager [MAJU FOODS SDN BHD]":     "Finance Manager",
		"Finance Manager (at Maju Foods)":          "Finance Manager",
		"Finance Manager (Client: Maju)":           "Finance Manager",
		"Finance Manager - Maju Foods":             "Finance Manager",
		"Finance Manager – Maju Foods Sdn. Bhd.":   "Finance Manager",
		"Finance Manager @ Maju Foods":             "Finance Manager",
		"Finance Manager at Maju Foods, Penang":    "Finance Manager, Penang",
		"Maju Foods - Finance Manager":             "Finance Manager",
		"Maju Foods: Finance Manager":              "Finance Manager",
		"Maju Finance Manager":                     "Finance Manager",
		"Finance Manager, Maju Foods, KL":          "Finance Manager, KL",
		"Finance Manager (Maju Foods - Penang)":    "Finance Manager (Penang)",
		"Finance Manager (Penang, Maju Foods)":     "Finance Manager (Penang)",
		"Head of Maju Foods Academy":               "Head of Academy",
		"Plant Manager for Maju Foods' North site": "Plant Manager for North site",
		"Maju's Finance Manager":                   "Finance Manager",
		"majufoods.com.my Finance Manager":         "Finance Manager",
		"Maju/Maju Foods Finance Manager":          "Finance Manager",
		"Finance Manager (MF)":                     "Finance Manager",
		"MFSB Finance Manager":                     "Finance Manager",
		"Maju Foods Sdn Bhd":                       "",
		"(Maju)":                                   "",
		"Pengurus Kewangan, kita maju":             "Pengurus Kewangan, kita maju", // the Malay word
		"C++ / C# Developer (Contract)":            "C++ / C# Developer (Contract)",
		"Head of R&D, F&B":                         "Head of R&D, F&B",
	} {
		assert.Equal(t, want, titleWithoutClient(title, maju), "%q", title)
	}
}

func TestATitleWithoutTheLettersAClientIsKnownBy(t *testing.T) {
	for _, c := range []struct{ client, title, want string }{
		{"Tenaga Contoh Berhad", "TCB Project Manager", "Project Manager"},
		{"Tenaga Contoh Berhad", "Project Manager (TC)", "Project Manager"},
		{"Rimbun Langit Bank Berhad", "RLB - Credit Analyst", "Credit Analyst"},
		{"Rimbun Langit Bank Berhad", "Credit Analyst, RLBB", "Credit Analyst"},
		{"Lembaga Kopi & Gula Berhad", "LKG Brand Manager", "Brand Manager"},
		{"EQ", "EQ Tax Manager", "Tax Manager"},                   // two letters are its whole name
		{"Contoh Food Operations", "CFO", "CFO"},                  // letters every title may have
		{"Harmoni Runcit", "HR Manager", "HR Manager"},            // the same
		{"Contoh Berhad", "CB Designer", "Designer"},              // its name's and its ending's first letters
		{"Tenaga Contoh Berhad", "tcb lead", "tcb lead"},          // only as capitals
		{"contoh kecil", "CK Engineer", "CK Engineer"},            // not a name in capitals: no letters to go by
		{"Kasih Logistik Berhad", "KLB Driver, KL", "Driver, KL"}, // a town's letters stay
		{"Contoh", "C Developer", "C Developer"},                  // one letter is nobody's name
		{"Contoh C++ Lab", "C++ Developer", "C++ Developer"},      // nor part of one
	} {
		assert.Equal(t, c.want, titleWithoutClient(c.title, Client{Name: c.client}), "%s for %s", c.title, c.client)
	}
}

// A client named after what it does leaves the job's own words alone.
func TestATitleKeepsItsWordsWhenTheClientIsNamedAfterThem(t *testing.T) {
	sales := Client{Name: "Sales Contoh Sdn Bhd", Website: "https://sales.com.my"}
	assert.Equal(t, "Sales Manager", titleWithoutClient("Sales Manager", sales))
	assert.Equal(t, "Sales Manager", titleWithoutClient("Sales Manager (Sales Contoh)", sales), "its whole name goes all the same")
	assert.Equal(t, "Finance Manager", titleWithoutClient("Finance Manager", Client{Name: "Finance Berhad"}))
}

func TestTheLettersOfAClientGiveItAway(t *testing.T) {
	bank := Client{Name: "Rimbun Langit Bank Berhad"}
	for text, gives := range map[string]bool{
		"RLB, a leading bank": true, "a bank (RLBB)": true, "Rimbun Langit": true,
		"a leading Malaysian bank": false, "rlb": false, "a bank in KL": false,
	} {
		assert.Equal(t, gives, givesAway(text, bank), "%q", text)
	}
	assert.False(t, givesAway("a food maker", Client{}), "no client known")
}

func TestAPlaceWithoutTheClientOrItsAddress(t *testing.T) {
	maju := Client{Name: "Maju Foods Berhad"}
	for location, want := range map[string]string{
		"Kuala Lumpur":                    "Kuala Lumpur",
		"Bangsar South, Kuala Lumpur":     "Bangsar South, Kuala Lumpur",
		"Cyberjaya, Selangor, Malaysia":   "Cyberjaya, Selangor, Malaysia",
		"50450 Kuala Lumpur":              "Kuala Lumpur",
		"Singapore 068912":                "Singapore",
		"KL / Penang":                     "KL / Penang",
		"Menara Maju Foods, Kuala Lumpur": "Kuala Lumpur",
		"Maju Foods HQ, Shah Alam":        "Shah Alam",
		"MFB office, Penang":              "Penang", // the letters it is known by
		"MF - Shah Alam":                  "Malaysia",
		"Level 12, Menara Contoh, Jalan Ampang, 50450 Kuala Lumpur": "Kuala Lumpur",
		"Lot 5, Kilang Contoh; Bayan Lepas":                         "Bayan Lepas",
		"Kuala Lumpur (Hybrid)":                                     "Kuala Lumpur",
		"Hybrid - Penang":                                           "Penang",
		"KL office":                                                 "KL",
		"Head Office, Ipoh":                                         "Ipoh",
		"Remote":                                                    "Malaysia",
		"TBC":                                                       "Malaysia",
		"Jalan Contoh Kuala Lumpur":                                 "Malaysia",
		"Maju Foods":                                                "Malaysia",
		"":                                                          "Malaysia",
		"the river side of the old town behind the big market and the mosque": "Malaysia", // as long as a sentence
	} {
		assert.Equal(t, want, placeWithoutClient(location, "MY", maju), "%q", location)
	}
	assert.Equal(t, "KL / Penang", placeWithoutClient("KL / Penang", "MY", Client{Name: "Kasih Logistik Berhad"}), "letters that are a town's own")
	assert.Empty(t, placeWithoutClient("Menara Maju Foods", "", maju), "no country either: nothing is said")
	assert.Equal(t, "the Philippines", placeWithoutClient("", "PH", maju))
	assert.Equal(t, "the United Kingdom", placeWithoutClient("", "GB", maju))
	assert.Equal(t, "Singapore", placeWithoutClient("", "SG", maju))
}
