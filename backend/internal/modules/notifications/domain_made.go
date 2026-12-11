package notifications

// What a user made from files: profiles from the CVs they uploaded (any
// way), and jobs from job descriptions, for the moment they are ready.

import "time"

// NewProfile is a CV the user uploaded that became a profile (or was added
// to the candidate it belongs to, Added).
type NewProfile struct {
	ID, CandidateID, CandidateName, FileName string
	Added                                    bool
	At                                       time.Time // when it was read
}

// NewJob is a job the user made from a job description file.
type NewJob struct {
	ID, Title, FileName string
	At                  time.Time
}

// NewCompany is a company the user added from Leads (1.172.0).
type NewCompany struct {
	ID, Name string
	At       time.Time
}

func madeItems(in Inputs) []Item {
	var out []Item
	for _, p := range in.Profiles {
		it := Item{ID: KindProfileCreated + ":" + p.ID, Kind: KindProfileCreated, At: p.At, Href: "#/candidates/" + p.CandidateID,
			Title: "Profile created: " + p.CandidateName, Detail: "From " + p.FileName}
		if p.Added {
			it.Title = "CV added to " + p.CandidateName + "'s profile"
		}
		out = append(out, it)
	}
	for _, j := range in.Jobs {
		out = append(out, Item{ID: KindJobCreated + ":" + j.ID, Kind: KindJobCreated, At: j.At, Href: "#/jobs/" + j.ID,
			Title: "Job created: " + j.Title, Detail: "From " + j.FileName})
	}
	for _, c := range in.Companies {
		out = append(out, Item{ID: KindCompanyCreated + ":" + c.ID, Kind: KindCompanyCreated, At: c.At, Href: "#/companies/" + c.ID,
			Title: "Company added: " + c.Name, Detail: "From Leads"})
	}
	return out
}
