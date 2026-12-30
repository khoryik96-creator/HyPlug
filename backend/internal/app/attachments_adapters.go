package app

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/attachments"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

// attachmentSubjects are the records files are kept with (1.301.0), and what
// seeing and adding them takes: what seeing and changing the record does. A
// placement's show pay, so they take what seeing its salary and fee does.
func attachmentSubjects(m *Modules) attachments.Subjects {
	return attachments.Subjects{
		"contact": {Exists: m.Contacts.Exists, See: []api.Permission{api.PermissionContactsRead}, Change: []api.Permission{api.PermissionContactsUpdate}},
		"job":     {Exists: m.Jobs.Exists, See: []api.Permission{api.PermissionJobsRead}, Change: []api.Permission{api.PermissionJobsUpdate}},
		"placement": {
			Exists: m.Placements.Exists,
			See:    []api.Permission{api.PermissionPlacementsRead, api.PermissionPlacementsFeesRead, api.PermissionCandidatesCompensationRead},
			Change: []api.Permission{api.PermissionPlacementsManage},
		},
	}
}

// jobadderAttachments keeps JobAdder's files with the records they are of.
type jobadderAttachments struct{ *attachments.Module }

func (j jobadderAttachments) AddFile(ctx context.Context, tx pgx.Tx, tenantID, subjectType, id string, f jobadder.RecordFile) (string, func(), error) {
	return j.AddImported(ctx, tx, tenantID, attachments.Imported{SubjectType: subjectType, SubjectID: id, FileName: f.Name, Data: f.Data,
		From: "jobadder", SourceType: f.Kind, AddedAt: f.AddedAt})
}
