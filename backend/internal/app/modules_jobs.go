package app

import (
	"fmt"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// JobHandlers merges every module's handlers for the core queue.
func (m *Modules) JobHandlers() (jobqueue.Handlers, error) {
	all := jobqueue.Handlers{}
	for _, handlers := range []jobqueue.Handlers{
		m.Documents.JobHandlers(),
		m.Jobadder.JobHandlers(),
		m.Dictations.JobHandlers(),
		m.Notes.JobHandlers(),
		m.Cvformats.JobHandlers(),
		m.Jobs.JobHandlers(),
		m.Emails.JobHandlers(),
		m.Interviews.JobHandlers(),
		m.Integrations.JobHandlers(),
		m.Leads.JobHandlers(),
		m.Companies.JobHandlers(),
		m.Placements.JobHandlers(),
		m.Automations.JobHandlers(),
		m.Contacts.JobHandlers(),
		m.Assistant.JobHandlers(),
		m.Matching.JobHandlers(),
		m.Meaning.JobHandlers(),
		m.AIProviders.JobHandlers(),
		m.Scheduling.JobHandlers(),
		m.Calendars.JobHandlers(),
		m.Bin.JobHandlers(),
		m.Claims.JobHandlers(),
		m.InterviewPrep.JobHandlers(),
		m.AIUsage.JobHandlers(),
		m.Notifications.JobHandlers(),
		m.Companion.JobHandlers(),
		// scaffold:job-handlers
	} {
		for kind, h := range handlers {
			if _, dup := all[kind]; dup {
				return nil, fmt.Errorf("two modules handle job kind %q", kind)
			}
			all[kind] = h
		}
	}
	return all, nil
}
