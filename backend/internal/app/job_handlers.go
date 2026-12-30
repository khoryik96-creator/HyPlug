package app

import (
	"maps"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// OutsideJobHandlers are the core jobs that wait minutes on another service,
// or have something to do once their work is committed, and so run with no
// queue transaction open (see jobqueue.OutsideHandlers).
func (m *Modules) OutsideJobHandlers() jobqueue.OutsideHandlers {
	all := jobqueue.OutsideHandlers{}
	for _, handlers := range []jobqueue.OutsideHandlers{m.Calendars.OutsideJobHandlers(), m.Integrations.OutsideJobHandlers(), m.Emails.OutsideJobHandlers(), m.Claims.OutsideJobHandlers(), m.Contacts.OutsideJobHandlers(), m.Rates.OutsideJobHandlers(), m.Leads.OutsideJobHandlers(), m.Notes.OutsideJobHandlers(), m.Jobadder.OutsideJobHandlers(), m.Matching.OutsideJobHandlers(), m.Documents.OutsideJobHandlers(), m.Assistant.OutsideJobHandlers()} {
		maps.Copy(all, handlers)
	}
	return all
}

// DeadJobHandlers merges the modules' handlers for jobs given up, or
// cancelled after a restore: what they were for shows they did not run.
func (m *Modules) DeadJobHandlers() jobqueue.Handlers {
	all := jobqueue.Handlers{}
	for _, handlers := range []jobqueue.Handlers{
		m.Emails.DeadJobHandlers(), m.Claims.DeadJobHandlers(), m.Documents.DeadJobHandlers(), m.Dictations.DeadJobHandlers(),
		m.Integrations.DeadJobHandlers(), m.Calendars.DeadJobHandlers(), m.Placements.DeadJobHandlers(),
		m.Automations.DeadJobHandlers(), m.Notifications.DeadJobHandlers(), m.Contacts.DeadJobHandlers(),
		m.Leads.DeadJobHandlers(), m.Matching.DeadJobHandlers(), m.Cvformats.DeadJobHandlers(), m.Notes.DeadJobHandlers(),
		m.Jobadder.DeadJobHandlers(), m.Companion.DeadJobHandlers(), m.Companies.DeadJobHandlers(), m.Assistant.DeadJobHandlers(),
	} {
		maps.Copy(all, handlers)
	}
	return all
}
