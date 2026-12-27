package app

// This file is the one place modules are wired together. To add a module
// (`task new:module -- name` does all of this for you):
//  1. add a field to Modules and construct it in NewModules;
//  2. embed its HTTP handlers in Server (if it has endpoints);
//  3. add its JobHandlers in JobHandlers (if it handles jobs).
// The compiler then checks that every endpoint in the contract has a handler,
// and the worker refuses to start if a job kind has none.

import (
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/mail"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiproviders"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiusage"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/auditlog"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/bin"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/careers"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/claims"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/folders"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/industries"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/intake"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/integrations"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/interviewprep"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/interviews"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/market"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/meaning"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notifications"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/offers"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/privacy"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/problems"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/rates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/reports"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/savedviews"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/scheduling"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/settings"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/shortlists"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/buildinfo"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/graphlimit"
	// scaffold:imports
)

// Modules holds every module, wired together.
type Modules struct {
	Identity      *identity.Module
	Candidates    *candidates.Module
	Documents     *documents.Module
	Companies     *companies.Module
	Contacts      *contacts.Module
	Jobs          *jobs.Module
	Pipeline      *pipeline.Module
	Notes         *notes.Module
	Careers       *careers.Module
	Interviews    *interviews.Module
	Emails        *emails.Module
	Placements    *placements.Module
	Reports       *reports.Module
	Offers        *offers.Module
	Integrations  *integrations.Module
	Leads         *leads.Module
	Cvformats     *cvformats.Module
	Assistant     *assistant.Module
	Matching      *matching.Module
	Meaning       *meaning.Module
	Privacy       *privacy.Module
	Settings      *settings.Module
	Intake        *intake.Module
	Market        *market.Module
	AIProviders   *aiproviders.Module
	AIUsage       *aiusage.Module
	Scheduling    *scheduling.Module
	Industries    *industries.Module
	Automations   *automations.Module
	Folders       *folders.Module
	Bin           *bin.Module
	Calendars     *calendars.Module
	Claims        *claims.Module
	InterviewPrep *interviewprep.Module
	Notifications *notifications.Module
	Shortlists    *shortlists.Module
	AuditLog      *auditlog.Module
	Dictations    *dictations.Module
	Rates         *rates.Module
	Problems      *problems.Module
	Companion     *companion.Module
	Today         *today.Module
	Jobadder      *jobadder.Module
	SavedViews    *savedviews.Module
	// scaffold:fields
}

// NewModules builds every module. A module may receive another module (or a
// small interface it satisfies) to call its public API, as Documents does
// with Candidates.
func NewModules(d Deps) *Modules {
	m := &Modules{}
	m.Identity = identity.New(d.Pool, d.Verifier, identityMailer{m}, d.Config.PublicURL)
	m.Identity.UseTwoStepKey(d.Config.AuthJWTSecret)
	m.Settings = settings.New(d.Pool)
	m.Settings.UseBackups(settings.BackupSetup{Dir: d.Config.BackupDir, OperatorTenant: d.Config.BackupTenant})
	m.Settings.UseServer(settings.ServerSetup{FilesDir: d.Config.FilesDir, Files: d.Files, MailMode: mail.DeliveryMode(d.Config.SMTP.Addr)})
	m.Settings.PaidAIOffByServer(d.Config.AI.PaidOff)
	m.Industries = industries.New(d.Pool)
	m.AIProviders = aiproviders.New(d.Pool, aiproviders.Settings{ServerOn: d.Config.AI.Enabled, KeysSecret: d.Config.AI.KeysSecret, PaidOff: d.Config.AI.PaidOff})
	// The AI use ledger and each company's monthly AI limit (the server's as default).
	m.AIUsage = aiusage.New(d.Pool, aiusage.Deps{Users: m.Identity},
		aiusage.Config{DefaultTokens: d.Config.AI.MonthlyTokens, TimeZone: d.Config.TimeZone})
	m.AIProviders.RecordUseWith(aiLedger{m.AIUsage}) // a key check uses the AI too
	m.Candidates = candidates.New(d.Pool, d.Config.DefaultPhoneArea, m.Identity, m.Settings)
	m.Documents = documents.New(d.Pool, d.Files, documentCandidates{m.Candidates}, d.Config.MaxUploadBytes)
	m.Candidates.SearchCVsWith(m.Documents) // advanced search looks in their CVs
	m.Companies = companies.New(d.Pool, d.Config.AllowPrivateNetworks, d.Files, d.Config.MaxUploadBytes, m.Identity)
	m.Contacts = contacts.New(d.Pool, m.Companies, m.Settings, d.MailServers, d.Mailboxes, d.Files, d.Config.MaxUploadBytes, m.Identity)
	m.Companies.UseFieldRules(m.Settings) // the agency's mandatory fields on the company form
	m.Contacts.UseFieldRules(m.Settings)  // and on the contact form
	m.Contacts.ConfigureApollo(d.Config.Apollo, nil)
	m.Contacts.CheckApolloUsersWith(m.Identity) // a paid lookup re-checks the recruiter's access
	m.Jobs = jobs.New(d.Pool, m.Companies, jobContacts{m.Contacts}, m.Identity, m.Settings, d.Files, d.Config.MaxUploadBytes)
	m.Jobs.UsePublicURL(d.Config.PublicURL)
	m.useAgencyTime(d.Config.TimeZone)
	m.Pipeline = pipeline.New(d.Pool, pipelineCandidates{m.Candidates}, pipelineJobs{m.Jobs}, m.Companies)
	m.Pipeline.NameUsersWith(m.Identity)
	m.Notes = notes.New(d.Pool, notes.Subjects{
		"candidate": m.Candidates.Exists, "job": m.Jobs.Exists, "company": m.Companies.Exists, "contact": m.Contacts.Exists,
	}, noteUsers{m.Identity})
	m.Notes.TouchWith(map[string]notes.Touch{"company": m.Companies.Touch, "contact": m.Contacts.Touch}) // stale records (00206)
	m.Notes.WhenDeleted(m.Candidates.ForgetCallOf)                                                       // a deleted screening note's call stops counting (1.127.0)
	m.Notes.KeepReferenceFilesWith(m.Documents)                                                          // a reference check from a file (1.158.0)
	// Before careers and emails, which record and check consent with it.
	m.Privacy = privacy.New(d.Pool, privacy.Deps{
		Candidates: privacyCandidates{m.Candidates}, Users: m.Identity, Tenants: m.Identity, Data: privacyData{m},
	}, d.Config.TimeZone)
	m.Careers = careers.New(d.Pool, careers.Deps{
		Tenants: m.Identity, Ads: careersAds{m.Jobs}, Candidates: careersCandidates{m.Candidates},
		CVs: m.Documents, Pipeline: m.Pipeline, Consent: m.Privacy,
	}, d.Config.MaxUploadBytes, d.Config.PublicURL)
	m.Emails = emails.New(d.Pool, emails.Deps{
		PhoneRegion: d.Config.DefaultPhoneArea,
		Candidates:  emailCandidates{m.Candidates, m.Industries, m.Settings}, Applications: emailApplications{m.Pipeline, m.Jobs, m.Contacts},
		Interviews: emailInterviews{m}, Tenants: m.Identity, Consent: m.Privacy, Users: m.Identity,
		Documents: emailDocuments{m.Documents}, Policy: m.Settings, Contacts: emailContacts{m.Contacts, m.Companies},
		Undeliverable: emailUndeliverable{m.Contacts}, Bounces: m.Contacts, InterviewReminders: calendarReminderMail{m}, Invoices: invoiceDelivery{m},
		SignIn: m.Identity, // the Microsoft app signs people in too: owners only, then
	}, d.Mail, d.Files)
	m.Identity.ReadInviteMailWith(inviteMail{m.Emails}) // the Team page says how each invitation went
	mode := mail.DeliveryMode(d.Config.SMTP.Addr)
	m.Emails.ConnectMailboxesWith(emails.ConnectionSettings{
		KeysSecret: d.Config.MailConnections.KeysSecret, PublicURL: d.Config.PublicURL, ServerMode: mode, AllowPrivate: d.Config.AllowPrivateNetworks,
		Microsoft: emails.OAuthApplication{ClientID: d.Config.MailConnections.MicrosoftClientID, ClientSecret: d.Config.MailConnections.MicrosoftClientSecret},
		Google:    emails.OAuthApplication{ClientID: d.Config.MailConnections.GoogleClientID, ClientSecret: d.Config.MailConnections.GoogleClientSecret},
	})
	// Signing in with Microsoft uses the same app registrations.
	m.Identity.UseMicrosoft(identity.MicrosoftSettings{Apps: identityMicrosoftApps{m.Emails}, Secret: d.Config.AuthJWTSecret})
	m.Interviews = interviews.New(d.Pool, interviewApplications{m.Pipeline}, m.Identity, interviewMailer{m.Identity, m.Emails},
		interviews.Settings{TimeZone: d.Config.TimeZone, PublicURL: d.Config.PublicURL})
	m.Placements = placements.New(d.Pool, placementApplications{m.Pipeline, m.Jobs, m.Companies}, m.Identity, placements.Invoicing{
		Terms: placementTerms{m.Companies}, Contacts: placementContacts{m.Contacts}, Mailer: placementMailer{m.Emails},
		Tenants: m.Identity, TimeZone: d.Config.TimeZone,
	})
	m.Pipeline.WhenUnplaced(m.Placements.BackOut) // pulled out of placed: the sheet stays, backed out
	m.Reports = reports.New(d.Pool, reports.Deps{
		Applications: reportApplications{m.Pipeline}, Sources: reportSources{m.Candidates}, Jobs: reportJobs{m.Jobs},
		Placements: reportPlacements{m.Placements}, Users: m.Identity,
		Activity: reportActivity{candidates: m.Candidates, notes: m.Notes, pipeline: m.Pipeline, emails: m.Emails,
			interviews: m.Interviews, placements: m.Placements, identity: m.Identity},
		CVEmails: reportCVEmails{emails: m.Emails, pipeline: m.Pipeline},
		Forecast: reportForecast{pipeline: m.Pipeline, placements: m.Placements, jobs: m.Jobs, companies: m.Companies},
		Records:  reportRecords{pipeline: m.Pipeline, candidates: m.Candidates, contacts: m.Contacts, companies: m.Companies, jobs: m.Jobs},
		Labels:   m.Settings,
	}, d.Config.TimeZone)
	m.Offers = offers.New(d.Pool, offerApplications{m.Pipeline}, m.Identity)
	m.Integrations = integrations.New(d.Pool, m.Identity, d.Config.AllowPrivateNetworks, d.Config.WebhookKeysSecret, d.Config.AuthJWTSecret)
	m.Leads = leads.New(d.Pool, leads.Deps{Companies: m.Companies, CVs: leadCVs{m.Documents}, Candidates: leadCandidates{m.Candidates, m.Privacy},
		AI: cvReadingAI{aiLedger{m.AIUsage}, m.AIProviders}}, d.Config.AllowPrivateNetworks) // suggested titles, in the AI allowance
	m.Leads.SearchWith(leads.SearchConfig{KeysSecret: d.Config.AI.KeysSecret, Client: leads.SearchClient{BaseURL: d.Config.LeadsSearchURL}, Zone: d.Config.TimeZone})
	m.Cvformats = cvformats.New(d.Pool, cvformats.Deps{
		Candidates: cvCandidates{m.Candidates}, Applications: cvApplications{m.Pipeline}, Documents: m.Documents,
		Tenants: m.Identity, Users: cvUsers{m.Identity}, SourceCVs: cvSources{m.Documents}, Files: cvFiles{m.Documents},
		AI: cvReadingAI{aiLedger{m.AIUsage}, m.AIProviders},
	}, d.Files, d.Config.MaxUploadBytes)
	m.Cvformats.UseOffice(d.Config.Office, d.Config.InternalBaseURL)
	m.Assistant = assistant.New(d.Pool, assistant.Deps{
		Candidates: assistantCandidates{m.Candidates}, CVs: m.Documents, Jobs: assistantJobs{m.Jobs},
		Applications: assistantApplications{m.Pipeline},
		Market:       assistantMarket{m},
		History:      assistantHistory{m},   // Catch me up (1.189.0)
		Desk:         assistantDesk{m},      // Bola reads HyPlug (1.215.0)
		Namer:        assistantNamer{m},     // and finds the names a lesson holds (1.244.0)
		Clients:      assistantClients{m},   // and what the agency did for each client (1.216.0)
		Finder:       assistantFinder{m},    // and finds candidates for a job (1.217.0)
		Reader:       assistantReader{m},    // and reads a candidate asked about (1.220.0)
		Screen:       assistantScreen{m},    // and the job, company or contact open on screen (1.224.0)
		JobsFor:      assistantJobsFor{m},   // and matches a candidate to open jobs (1.225.0)
		PitchTo:      assistantPitchTo{m},   // and says whom to pitch a candidate to (1.283.0)
		Reminders:    assistantReminders{m}, // puts the reminders it sets on the calendar (1.253.13)
		Zone:         d.Config.TimeZone,
		AI:           m.AIProviders,
		Agency:       m.Identity,
		Usage:        assistantUsage{aiLedger{m.AIUsage}},
	})
	// Search by meaning: candidates read by the AI worker's meaning model, ranked here.
	m.Meaning = meaning.New(d.Pool, meaning.Deps{Candidates: meaningCandidates{m.Candidates}, CVs: meaningCVs{m.Documents}})
	m.Candidates.SearchByMeaningWith(candidatesMeaning{m.Meaning})
	m.Matching = matching.New(d.Pool, matching.Deps{
		Applications: matchingApplications{m.Pipeline}, Candidates: matchingCandidates{m.Candidates}, CVs: matchingCVs{m.Documents},
		Jobs: matchingJobs{m.Jobs}, Consent: m.Privacy, AI: m.AIProviders, Meaning: matchingMeaning{m.Meaning},
		Usage: aiLedger{m.AIUsage}, Clients: matchingClients{m.Jobs, m.Pipeline}, Users: m.Identity, Zone: d.Config.TimeZone, Past: matchingPast{m},
	})
	m.Candidates.RankRolesWith(candidatesRoles{m.Matching}) // a search for a role ranks as possible candidates do (1.254.8)
	m.Matching.UseWatch(matchWatch{m})                      // Bola's alerts: new possible candidates (1.218.0)
	m.Leads.FindPeopleWith(leadPeople{m.Matching})          // a lead's candidates (1.171.0)
	m.Leads.UseJobs(leadJobs{m.Jobs})                       // the morning search (1.179.0); the job a lead became (1.188.0)
	m.Leads.PitchWith(leadPitches{m})                       // pitching candidates to companies that are hiring (1.283.0)
	m.Jobs.LinkLeadsWith(m.Leads)                           // a job made from a lead links it (1.188.0)
	m.Intake = intake.New(d.Pool, intake.Deps{
		Candidates: intakeCandidates{m.Candidates}, Documents: intakeDocuments{m.Documents}, Sources: m.Settings,
		Cost: intakeCost{cvReadingCost{m.AIUsage, m.AIProviders}},
	}, d.Config.MaxUploadBytes)
	// Imported CVs fill their candidates in; every CV read suggests a work authorization.
	// Last: search by meaning reads the candidate as the CV left them.
	m.Documents.WhenReadDone(m.Intake.ReadDone, notForDuplicate(m, workAuthFromCV{m.Documents, m.Candidates}.ReadDone),
		notForDuplicate(m, profileFromNewestCV{m}.ReadDone), m.Meaning.ReadDone)
	m.Documents.WhenCVBinned(m.Meaning.CVBinned)
	m.Market = market.New(d.Pool, market.Deps{
		Jobs: marketJobs{m.Jobs}, Candidates: marketCandidates{m.Candidates}, Insights: marketInsights{m.Assistant},
	})
	m.Scheduling = scheduling.New(d.Pool, scheduling.Deps{
		Candidates: schedulingCandidates{m.Candidates}, Applications: schedulingApplications{m.Pipeline},
		Users: schedulingUsers{m.Identity}, Interviews: m.Interviews, Mailer: schedulingMailer{m.Emails},
	}, scheduling.Config{
		PublicURL: d.Config.PublicURL, OrganizerEmail: d.Config.SMTP.From, DefaultTimeZone: d.Config.TimeZone,
		AllowPrivateNetworks: d.Config.AllowPrivateNetworks,
	})
	m.Industries.UseRecords(industryRecords{m}, m.Settings)
	m.Candidates.UseIndustries(m.Industries)
	m.Companies.UseIndustries(companyIndustries{m.Industries})
	m.Documents.UseIndustryRecognition(m.Industries.EnrichParsed)
	m.Documents.NameUsersWith(m.Identity)             // who corrected a CV reading (Settings › System)
	m.Candidates.RecordCVCorrectionsWith(m.Documents) // a person correcting what a CV read (1.183.0)
	m.Documents.UseIndustryLabels(m.Industries.Labels)
	m.Settings.UseIndustries(m.Industries)
	m.Automations = automations.New(d.Pool, automations.Deps{
		Applications: automationApplications{m.Pipeline, m.Jobs}, Interviews: automationInterviews{m.Interviews},
		Placements: automationPlacements{m.Placements}, Companies: m.Companies, Users: m.Identity, Records: recordNamer{m},
		Mailer: automationMailer{m.Emails}, TimeZone: d.Config.TimeZone,
	})
	m.Bin = bin.New(d.Pool, binDeps(m, d.Files.Delete))
	m.Documents.BinWith(m.Bin)
	records := folderRecords{m.Candidates, m.Contacts, m.Companies, m.Leads}
	m.Folders = folders.New(d.Pool, folderUsers{m.Identity}, records)
	m.Notes.ReachedBy(reached{records, m}) // the lists' Last contact (1.287.0)
	filterLists(m)                         // ... and what narrows them (1.288.0)
	m.Companies.UseDealings(dealings{m})   // and what they say beside a company
	m.Leads.ForgetInFoldersWith(m.Folders) // a deleted lead leaves its folders (1.182.1)
	// The lists show a folder's records.
	m.Candidates.UseFolders(m.Folders.ItemsOf(folders.Candidates))
	m.Contacts.UseFolders(m.Folders.ItemsOf(folders.Contacts))
	m.Companies.UseFolders(m.Folders.ItemsOf(folders.Companies))
	m.Leads.UseFolders(m.Folders.ItemsOf(folders.Leads))
	m.Calendars = calendars.New(d.Pool)
	m.Calendars.ConnectOutlookWith(calendars.Deps{
		Apps: calendarApps{m.Emails}, Sources: calendarSources{m.Interviews, m.Scheduling}, Users: calendarUsers{m.Identity},
		Recipients:   calendarRecipients{m.Pipeline, m.Candidates, m.Privacy},
		ReminderMail: calendarReminderMail{m}, Interviews: calendarInterviews{m.Interviews},
	}, calendars.Config{KeysSecret: d.Config.MailConnections.KeysSecret, PublicURL: d.Config.PublicURL, TimeZone: d.Config.TimeZone})
	// One mailbox's mail and calendar share its turns with Microsoft, at most
	// graphlimit.Share at once in this process (the API, or the worker).
	graph := graphlimit.New(graphlimit.Share)
	m.Emails.LimitGraphWith(graph)
	m.Calendars.LimitGraphWith(graph)
	// Outlook Mail's Accept / Tentative / Decline go through the calendar (1.247.0).
	m.Emails.AnswerInvitationsWith(m.Calendars)
	m.Identity.ConnectOutlookWith(outlookAtSignIn{m.Emails, m.Calendars}) // one Microsoft consent signs in and connects Outlook
	m.Interviews.UseCalendar(m.Calendars)
	m.Scheduling.UseCalendar(m.Calendars)
	m.Claims = claims.New(d.Pool, d.Files, claims.Deps{
		Users: m.Identity, Options: claimOptions{m.Settings}, Records: claimRecords{m.Candidates, m.Contacts, m.Companies},
	}, d.Config.MaxUploadBytes, d.Config.TimeZone)
	m.Claims.UseStorage(claimStorageApps{m.Emails}, claims.StorageConfig{
		KeysSecret: d.Config.MailConnections.KeysSecret, PublicURL: d.Config.PublicURL,
		Dropbox: claims.App{ClientID: d.Config.Dropbox.AppKey, ClientSecret: d.Config.Dropbox.AppSecret},
	})
	m.Settings.CountUsesWith(optionUses{m.Contacts, m.Companies, m.Claims, m.Candidates}) // records holding an option keep it
	m.Settings.RenameWith(optionRenames{m.Candidates, m.Identity})                        // a renamed word is renamed on candidates
	m.InterviewPrep = interviewprep.New(d.Pool, interviewprep.Deps{
		Jobs: interviewPrepJobs{m.Jobs}, Companies: interviewPrepCompanies{m.Companies},
		AI: cvReadingAI{aiLedger{m.AIUsage}, m.AIProviders}, // prep material, in the same monthly allowance
	}, d.Config.TimeZone)
	m.Notifications = notifications.New(d.Pool, notificationSources{m}, m.Identity, notificationMailer{m}, notifications.Settings{TimeZone: d.Config.TimeZone, PublicURL: d.Config.PublicURL})
	m.Shortlists = newShortlists(d, m)
	m.Cvformats.KnowSentWith(cvSent{m.Shortlists, m.Emails, m.Jobs, m.Contacts, m.Companies})
	m.Documents.WhenFormattedGoes(m.Cvformats.FormattedGoes)
	m.AuditLog = newAuditLog(d, m)
	recordSalaryViews(m)                                                                            // every module that shows a salary counts it there
	m.Dictations = dictations.New(d.Pool, d.Files, cvReadingAI{aiLedger{m.AIUsage}, m.AIProviders}) // sorting call notes, in the AI allowance
	m.Settings.UseSpeech(m.Dictations)                                                              // how fast calls are read (Settings › System)
	m.Notes.SummarizeWith(cvReadingAI{aiLedger{m.AIUsage}, m.AIProviders})                          // full calls summarised (1.203.0), in the same allowance
	m.Rates = rates.New(d.Pool, d.Config.FXRatesURL, d.Config.AllowPrivateNetworks)                 // the day's exchange rates to the ringgit
	m.Problems = problems.New(d.Pool, buildinfo.Version)                                            // errors people hit (Settings › System › Problems)
	m.Companion = companion.New(d.Pool)
	m.Companion.UseAI(cvReadingAI{aiLedger{m.AIUsage}, m.AIProviders})                        // suggested LinkedIn fixes (1.207.0), in the AI allowance
	m.Today = today.New(d.Pool, todaySources{m}, today.Settings{TimeZone: d.Config.TimeZone}) // the dashboard's Today list
	m.Leads.WhenFollowedUp(m.Today.FollowedUp)                                                // ... whose Archive keeps each follow-up sent (1.259.0)
	m.Leads.WhenPitched(m.Today.Pitched)                                                      // ... and each candidate pitched (1.283.0)
	m.Jobadder = jobadder.New(d.Pool, d.Files, jobadder.Deps{                                 // the JobAdder archive (1.196.0)
		Candidates: jobadderCandidates{m.Candidates}, Notes: m.Notes, Documents: jobadderDocuments{m.Documents, m.Bin},
		Clients: jobadderClients{m.Companies, m.Contacts, m.Settings}, Jobs: jobadderJobs{m.Jobs, m.Matching}, Placements: jobadderPlacements{m.Placements}, Applications: jobadderApplications{m.Pipeline},
		Bin: jobadderBin{m.Companies, m.Contacts, m.Jobs}, Users: m.Identity, Zone: d.Config.TimeZone,
		Reader: jobadderCVReader{m.Documents}, MaxCVBytes: d.Config.MaxUploadBytes, // the CV check (1.206.0)
		Cost:   cvReadingCost{m.AIUsage, m.AIProviders}, // the paid AI for some of its résumés, within a budget (1.254.15)
		Emails: jobadderEmails{m.Contacts},              // migrated contacts' health (1.226.0)
		// Send to HyPlug (1.250.0): MigratorX's export, kept apart from the (backed-up) file store.
		TransferDir: d.Config.JobadderTransferDir, MaxUploadBytes: d.Config.MaxUploadBytes, PublicURL: d.Config.PublicURL,
		FilesDir: d.Config.FilesDir, BackupDir: d.Config.BackupDir, BackupsKept: d.Config.BackupKeep, // the room Bring in all needs (1.262.0)
		CVsKept: documents.OwnCVLimit,
	})
	m.Placements.ShowArchiveWith(placementArchive{m.Jobadder}) // imported placements' people
	m.Jobadder.RecordSalaryViewsWith(m.AuditLog)               // an archive person's pay shown counts as a salary shown
	m.SavedViews = savedviews.New(d.Pool)
	// scaffold:constructors
	followRecords(m) // merged records, removals and the AI allowance (modules_follow.go)
	return m
}

// Each module's handler type is called HTTP; these aliases give the embedded
// fields distinct names.
type (
	identityHTTP      = identity.HTTP
	candidatesHTTP    = candidates.HTTP
	documentsHTTP     = documents.HTTP
	companiesHTTP     = companies.HTTP
	contactsHTTP      = contacts.HTTP
	jobsHTTP          = jobs.HTTP
	pipelineHTTP      = pipeline.HTTP
	notesHTTP         = notes.HTTP
	careersHTTP       = careers.HTTP
	interviewsHTTP    = interviews.HTTP
	emailsHTTP        = emails.HTTP
	placementsHTTP    = placements.HTTP
	reportsHTTP       = reports.HTTP
	offersHTTP        = offers.HTTP
	integrationsHTTP  = integrations.HTTP
	leadsHTTP         = leads.HTTP
	cvformatsHTTP     = cvformats.HTTP
	assistantHTTP     = assistant.HTTP
	matchingHTTP      = matching.HTTP
	meaningHTTP       = meaning.HTTP
	privacyHTTP       = privacy.HTTP
	settingsHTTP      = settings.HTTP
	intakeHTTP        = intake.HTTP
	marketHTTP        = market.HTTP
	aiprovidersHTTP   = aiproviders.HTTP
	aiusageHTTP       = aiusage.HTTP
	schedulingHTTP    = scheduling.HTTP
	industriesHTTP    = industries.HTTP
	automationsHTTP   = automations.HTTP
	foldersHTTP       = folders.HTTP
	binHTTP           = bin.HTTP
	calendarsHTTP     = calendars.HTTP
	claimsHTTP        = claims.HTTP
	interviewprepHTTP = interviewprep.HTTP
	notificationsHTTP = notifications.HTTP
	shortlistsHTTP    = shortlists.HTTP
	auditlogHTTP      = auditlog.HTTP
	dictationsHTTP    = dictations.HTTP
	ratesHTTP         = rates.HTTP
	problemsHTTP      = problems.HTTP
	companionHTTP     = companion.HTTP
	todayHTTP         = today.HTTP
	jobadderHTTP      = jobadder.HTTP
	savedviewsHTTP    = savedviews.HTTP
	// scaffold:aliases
)

// Server combines every module's handlers into the single interface the
// contract defines. If an endpoint in contracts/ has no handler, or two
// modules implement the same one, this file does not compile.
type Server struct {
	*identityHTTP
	*candidatesHTTP
	*documentsHTTP
	*companiesHTTP
	*contactsHTTP
	*jobsHTTP
	*pipelineHTTP
	*notesHTTP
	*careersHTTP
	*interviewsHTTP
	*emailsHTTP
	*placementsHTTP
	*reportsHTTP
	*offersHTTP
	*integrationsHTTP
	*leadsHTTP
	*cvformatsHTTP
	*assistantHTTP
	*matchingHTTP
	*meaningHTTP
	*privacyHTTP
	*settingsHTTP
	*intakeHTTP
	*marketHTTP
	*aiprovidersHTTP
	*aiusageHTTP
	*schedulingHTTP
	*industriesHTTP
	*automationsHTTP
	*foldersHTTP
	*binHTTP
	*calendarsHTTP
	*claimsHTTP
	*interviewprepHTTP
	*notificationsHTTP
	*shortlistsHTTP
	*auditlogHTTP
	*dictationsHTTP
	*ratesHTTP
	*problemsHTTP
	*companionHTTP
	*todayHTTP
	*jobadderHTTP
	*savedviewsHTTP
	// scaffold:embeds
}

var _ api.StrictServerInterface = (*Server)(nil)

// Server returns the composed HTTP handlers.
func (m *Modules) Server() *Server {
	return &Server{
		identityHTTP:      m.Identity.HTTP,
		candidatesHTTP:    m.Candidates.HTTP,
		documentsHTTP:     m.Documents.HTTP,
		companiesHTTP:     m.Companies.HTTP,
		contactsHTTP:      m.Contacts.HTTP,
		jobsHTTP:          m.Jobs.HTTP,
		pipelineHTTP:      m.Pipeline.HTTP,
		notesHTTP:         m.Notes.HTTP,
		careersHTTP:       m.Careers.HTTP,
		interviewsHTTP:    m.Interviews.HTTP,
		emailsHTTP:        m.Emails.HTTP,
		placementsHTTP:    m.Placements.HTTP,
		reportsHTTP:       m.Reports.HTTP,
		offersHTTP:        m.Offers.HTTP,
		integrationsHTTP:  m.Integrations.HTTP,
		leadsHTTP:         m.Leads.HTTP,
		cvformatsHTTP:     m.Cvformats.HTTP,
		assistantHTTP:     m.Assistant.HTTP,
		matchingHTTP:      m.Matching.HTTP,
		meaningHTTP:       m.Meaning.HTTP,
		privacyHTTP:       m.Privacy.HTTP,
		settingsHTTP:      m.Settings.HTTP,
		intakeHTTP:        m.Intake.HTTP,
		marketHTTP:        m.Market.HTTP,
		aiprovidersHTTP:   m.AIProviders.HTTP,
		aiusageHTTP:       m.AIUsage.HTTP,
		schedulingHTTP:    m.Scheduling.HTTP,
		industriesHTTP:    m.Industries.HTTP,
		automationsHTTP:   m.Automations.HTTP,
		foldersHTTP:       m.Folders.HTTP,
		binHTTP:           m.Bin.HTTP,
		calendarsHTTP:     m.Calendars.HTTP,
		claimsHTTP:        m.Claims.HTTP,
		interviewprepHTTP: m.InterviewPrep.HTTP,
		notificationsHTTP: m.Notifications.HTTP,
		shortlistsHTTP:    m.Shortlists.HTTP,
		auditlogHTTP:      m.AuditLog.HTTP,
		dictationsHTTP:    m.Dictations.HTTP,
		ratesHTTP:         m.Rates.HTTP,
		problemsHTTP:      m.Problems.HTTP,
		companionHTTP:     m.Companion.HTTP,
		todayHTTP:         m.Today.HTTP,
		jobadderHTTP:      m.Jobadder.HTTP,
		savedviewsHTTP:    m.SavedViews.HTTP,
		// scaffold:server-fields
	}
}
