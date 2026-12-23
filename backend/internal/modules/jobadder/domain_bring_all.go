package jobadder

// The rules of Bring in all (bring_all.go): what an error on one person
// means for the run, how fast it goes, how much disk it takes, and the
// words for why it is paused. Pure functions.

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"net"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// trouble is what an error bringing one person in means for the run.
type trouble int

const (
	troubleRefused    trouble = iota // a rule of HyPlug: kept with why, not tried again in this run
	troubleGone                      // not in the archive any more (brought in, or removed, meanwhile)
	troubleAgain                     // two changes at once: tried again at once
	troublePerson                    // something about this one: the others go on
	troubleScanner                   // the virus scanner does not answer: the run waits
	troubleImport                    // an import writes people, notes and files: the run waits
	troubleDisk                      // nothing can be kept: the run pauses
	troubleDatabase                  // the database cannot write: the run pauses
	troubleConnection                // the database is away (restarting): the job is tried again
)

// troubleOf reads err.
func troubleOf(err error) trouble {
	if e, ok := apperr.As(err); ok {
		switch {
		case e.Code == api.ErrorCodeSERVICEUNAVAILABLE:
			return troubleScanner
		case e.Code == api.ErrorCodeJOBADDERTRANSFERBUSY:
			return troubleImport
		case e.Code == api.ErrorCodeJOBADDERALREADYBROUGHT, e.Code == api.ErrorCodeNOTFOUND:
			return troubleGone
		case e.Code == api.ErrorCodeCONFLICTSTALEVERSION:
			return troubleAgain
		case apperr.Status(e.Code) >= 500:
			return troublePerson
		}
		return troubleRefused
	}
	for _, full := range []error{syscall.ENOSPC, syscall.EDQUOT, syscall.EROFS, syscall.EIO} {
		if errors.Is(err, full) {
			return troubleDisk
		}
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return databaseTrouble(pg.Code)
	}
	var connect *pgconn.ConnectError
	var network *net.OpError
	if errors.As(err, &connect) || errors.As(err, &network) || errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) ||
		errors.Is(err, net.ErrClosed) || pgconn.SafeToRetry(err) {
		return troubleConnection
	}
	return troublePerson
}

// databaseTrouble reads a PostgreSQL error code.
func databaseTrouble(code string) trouble {
	switch {
	case slices.Contains([]string{"40001", "40P01", "55P03"}, code): // serialization, deadlock, lock not free
		return troubleAgain
	case code == "53100": // disk full
		return troubleDisk
	case code == "53300" || strings.HasPrefix(code, "08") || strings.HasPrefix(code, "57P"): // too many connections, connection lost, shutting down
		return troubleConnection
	case strings.HasPrefix(code, "53"), strings.HasPrefix(code, "58"), code == "XX001", code == "XX002", code == "25006": // out of memory, I/O, corrupted, read only
		return troubleDatabase
	}
	return troublePerson
}

// refusal is why someone was not brought in.
type refusal struct {
	Code, Message string
	CandidateID   *string // the candidate in the way
	Failed        bool    // something went wrong, no rule refused them: tried once more
}

// refusalOf is err as the refused list says it (no names: they are read
// from the archive).
func refusalOf(err error) refusal {
	if troubleOf(err) == troubleRefused {
		e, _ := apperr.As(err)
		r := refusal{Code: string(e.Code), Message: cutMessage(e.Message)}
		if id, ok := e.Details["existingCandidateId"].(string); ok {
			r.CandidateID = &id
		}
		return r
	}
	r := refusal{Code: string(api.ErrorCodeINTERNAL), Failed: true,
		Message: "Something went wrong with this one. Try Bring into HyPlug on their page in the archive."}
	if errors.Is(err, fs.ErrNotExist) {
		r.Message = "One of their files is missing on the server, so they stay in the archive."
	}
	return r
}

func cutMessage(s string) string {
	if r := []rune(s); len(r) > 500 {
		return string(r[:500])
	}
	return s
}

// paceEvery is how long a run counts people for before its pace is worked
// out again (long enough to even out a slow file).
const paceEvery = 2 * time.Minute

// pace is a run's count of people a minute: Since when it counts, From how
// many done, and Per, the last count's (nil: none yet).
type pace struct {
	Since *time.Time
	From  int
	Per   *int
}

// roll is the pace when done people are done at now: the count goes on, or
// ends and starts again, half of the last one kept so that it moves evenly.
func (p pace) roll(done int, now time.Time) pace {
	if p.Since == nil || done < p.From {
		return pace{Since: &now, From: done, Per: p.Per}
	}
	took := now.Sub(*p.Since)
	if took < paceEvery {
		return p
	}
	per := int(math.Round(float64(done-p.From) / took.Minutes()))
	if p.Per != nil && *p.Per > 0 {
		per = (per + *p.Per + 1) / 2
	}
	return pace{Since: &now, From: done, Per: &per}
}

// perMinute is how many a minute, for a run under way: the last count's, or
// this one's so far once it says something (nil: not known yet).
func (p pace) perMinute(done int, now time.Time) *int {
	if p.Per != nil && *p.Per > 0 {
		return p.Per
	}
	if p.Since == nil || done <= p.From || now.Sub(*p.Since) < 10*time.Second {
		return nil
	}
	per := max(1, int(math.Round(float64(done-p.From)/now.Sub(*p.Since).Minutes())))
	return &per
}

// minutesFor is how long left people take at per a minute.
func minutesFor(left, per int) int {
	if left <= 0 || per <= 0 {
		return 0
	}
	return (left + per - 1) / per
}

// What someone brought in takes on the server, as measured (docs/jobadder-migration.md).
const (
	bytesPerPerson = 60 << 10 // the database: what search by meaning keeps of a two-page CV (two thirds of it), the candidate, notes, CV text, history
	bytesPerPDF    = 90 << 10 // the PDF copy of a Word file
	dumpPerPerson  = 6 << 10  // the database in each backup kept (compressed, without what is read again)
	perMinuteFirst = 600      // people a minute, before a run has a pace of its own (far more were measured, without a virus scanner)
	cvsPerMinute   = 220      // CVs the AI worker reads a minute, with their PDF copies
	keepFree       = 3 << 30  // what has to stay free on the disk for HyPlug and its database to work
)

// room is what a run takes on the disk and what it has.
type room struct {
	Need, Free, Keep int64 // Free: -1 not known
	Backup           int64 // what the nightly backups take more, once all that are kept have these people
	Backups          int   // how many are kept
	BackupHere       bool  // they are on the same disk
}

// roomFor: a file is kept once for all the backups that have it, the
// database in each of them.
func roomFor(people, wordFiles int, fileBytes, free, keep int64, backups int, backupHere bool) room {
	files, backups := fileBytes+int64(wordFiles)*bytesPerPDF, max(backups, 1)
	return room{Need: files + int64(people)*bytesPerPerson, Backup: files + int64(people)*dumpPerPerson*int64(backups), Backups: backups,
		Free: free, Keep: keep, BackupHere: backupHere}
}

// Enough: they fit, with what has to stay free (a disk the server cannot measure is not held against it).
func (r room) Enough() bool { return r.Free < 0 || r.Free-r.Need >= r.Keep }

// ForBackup: the nightly backups fit too.
func (r room) ForBackup() bool {
	return r.Free < 0 || !r.BackupHere || r.Free-r.Need-r.Backup >= r.Keep
}

func gigabytes(n int64) string { return fmt.Sprintf("%.1f GB", float64(max(n, 0))/(1<<30)) }

// pausedMessage says why a run is paused; by is who paused it, as who it ran as.
func pausedMessage(why, by, as string, keep int64) string {
	switch why {
	case "person":
		return "Paused by " + by + "."
	case "access":
		return as + " can no longer sign in, or may no longer bring people in. Press Go on to bring in the rest as yourself."
	case "failures":
		return fmt.Sprintf("%d people one after another could not be brought in, so it paused. See why in the list, then press Go on: the others are tried, and these once more at the end.", failuresInRow)
	case "disk":
		return "The server's disk is nearly full: less than " + gigabytes(keep) + " is free. Free some space, then press Go on."
	case "database":
		return "The database could not write. Press Go on once the server is well again (Settings > System)."
	case "scanner":
		return "The virus scanner did not answer for half an hour, and no file is kept unchecked. Press Go on once it is back."
	case "import":
		return "The last JobAdder import stopped before everyone's notes and résumés were in, so some people may be without theirs. Run the import again first, then press Go on."
	case "died":
		return "It stopped by itself several times. Press Go on to go on where it was."
	}
	return "Paused."
}

// failuresInRow is how many people may fail one after another before the
// run pauses: it is then not about them.
const failuresInRow = 10
