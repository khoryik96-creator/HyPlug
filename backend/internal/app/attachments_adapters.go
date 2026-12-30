package app

import (
	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/attachments"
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
