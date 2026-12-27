package contacts

import (
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/folderfilter"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/listfilter"
)

// UseFolders sets where a folder's records come from (internal/app): a list
// in a folder shows only those.
func (m *Module) UseFolders(f folderfilter.Items) { m.service.folderItems = f }

// NarrowWith sets which companies have open jobs, and who the list's "quiet
// for" filter leaves out (internal/app, 1.288.0).
func (m *Module) NarrowWith(hiring listfilter.Holding, touched listfilter.InTouch) {
	m.service.hiring, m.service.touched = hiring, touched
}
