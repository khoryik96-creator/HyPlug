package app

// followRecords wires what follows a record merged, taken off a job or read
// by the AI, once every module is built (split from NewModules, which stays
// small enough for a newly generated module's lines).
func followRecords(m *Modules) {
	// A merged duplicate's CVs, jobs, notes, emails, consent, requests, salary views and JobAdder archive rows follow it.
	// An undo goes the other way round: JobAdder last, once each of the two has their own CVs again (follow.go).
	m.Candidates.MoveRecordsWith(m.Jobadder, m.Industries, m.Documents, m.Pipeline, m.Notes, m.Emails, m.Privacy, m.Scheduling, m.Cvformats, m.Intake, m.Folders, m.Claims, m.Shortlists, m.AuditLog, m.Automations, m.Leads)
	// A merged duplicate company's contacts, jobs, notes and the rest follow it;
	// a merged contact's emails, jobs, invoices, notes and files follow them. So do
	// the JobAdder records that are one, or wait to be put on one: before the
	// files, so that those an import is giving a duplicate just then come too.
	m.Companies.MoveRecordsWith(m.Contacts, m.Jobs, m.Notes, m.Folders, m.Leads, m.Automations, m.Industries, m.Jobadder)
	m.Contacts.MoveRecordsWith(m.Jobs, m.Notes, m.Folders, m.Emails, m.Placements, m.Automations, m.Jobadder, m.Attachments)
	useNoteReminders(m) // /date in a note: a task on the day (1.131.0)
	m.Placements.FollowPlacementsWith(placementCandidates{m.Candidates, m.Offers})
	m.Pipeline.KeepRecordsWith(m.Interviews.OnApplications, m.Offers.OnApplications, m.Placements.OnApplications, m.Shortlists.OnApplications)
	// Taken off a job: never with a booking link still to be used; emails,
	// booking links and tasks stay with the candidate, runs to come are
	// skipped, fit scores go.
	m.Pipeline.RefuseRemovalWith(m.Scheduling.OpenBookingsOn)
	m.Pipeline.ForgetWith(m.Emails.ForgetApplications, m.Scheduling.ForgetApplications, m.Automations.ForgetApplications, m.Matching.ForgetApplications)
	m.Candidates.WriteNotesWith(m.Notes)
	learnFromCalls(m) // the outcome model's calls: none in the Bin, none who withdrew consent (1.195.0)
	matchingHooks(m)
	// CVs read, blind ad rewrites and a new company's industry: one monthly allowance.
	reading := cvReadingAI{aiLedger{m.AIUsage}, m.AIProviders}
	m.Documents.UseAI(reading)
	m.Jobs.UseAI(reading)
	m.Companies.UseAI(reading)
	m.Companies.UseBenefitsTemplate(benefitsTemplate{m.Settings}) // Bola reads benefits into it (1.249.0)
}

// useIndustries gives what names industries the company's own list of them.
func useIndustries(m *Modules) {
	m.Industries.UseRecords(industryRecords{m}, m.Settings)
	m.Candidates.UseIndustries(m.Industries)
	m.Companies.UseIndustries(companyIndustries{m.Industries})
	m.Documents.UseIndustryRecognition(m.Industries.EnrichParsed)
	m.Documents.NameUsersWith(m.Identity)             // who corrected a CV reading (Settings › System)
	m.Candidates.RecordCVCorrectionsWith(m.Documents) // a person correcting what a CV read (1.183.0)
	m.Documents.UseIndustryLabels(m.Industries.Labels)
	m.Settings.UseIndustries(m.Industries)
}
