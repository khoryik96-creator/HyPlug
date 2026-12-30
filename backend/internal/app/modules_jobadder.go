package app

import (
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/attachments"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

// wireJobAdder wires the files kept with contacts, jobs and placements,
// and the JobAdder archive, whose import puts files there.
func wireJobAdder(m *Modules, d Deps) {
	m.Attachments = attachments.New(d.Pool, d.Files, d.Config.MaxUploadBytes, attachmentSubjects(m), m.Identity)
	m.Jobadder = jobadder.New(d.Pool, d.Files, jobadder.Deps{ // the JobAdder archive (1.196.0)
		Candidates: jobadderCandidates{m.Candidates}, Notes: m.Notes, Documents: jobadderDocuments{m.Documents, m.Bin},
		Clients: jobadderClients{m.Companies, m.Contacts, m.Settings}, Jobs: jobadderJobs{m.Jobs, m.Matching}, Placements: jobadderPlacements{m.Placements}, Applications: jobadderApplications{m.Pipeline}, Attachments: jobadderAttachments{m.Attachments},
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
}
