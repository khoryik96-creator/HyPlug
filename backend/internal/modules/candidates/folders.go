package candidates

import (
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/folderfilter"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/listfilter"
)

// UseFolders sets where a folder's records come from (internal/app): a list
// in a folder shows only those.
func (m *Module) UseFolders(f folderfilter.Items) { m.service.folderItems = f }

// NarrowWith sets who the list's "on a job now" and "quiet for" filters
// find (internal/app, 1.288.0).
func (m *Module) NarrowWith(onJob listfilter.Holding, touched listfilter.InTouch) {
	m.service.onJob, m.service.touched = onJob, touched
}
