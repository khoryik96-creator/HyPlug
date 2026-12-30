// Package jobaddertest writes synthetic MigratorX exports for tests: a
// manifest ZIP and object parts in the "hiringplug-source-extraction-v1"
// format, indexed the way MigratorX indexes a pilot extraction (a
// candidate's detail, their attachment listing and files, their notes and
// the notes' files), short references included. Made-up data only.
package jobaddertest

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Export is a synthetic extraction being put together.
type Export struct {
	Demo     bool
	Snapshot string
	// NoDigests writes the manifest as a MigratorX older than Send to
	// HyPlug did: its parts without their digest.
	NoDigests bool
	tasks     []map[string]any
	fetches   []map[string]any
	records   []map[string]any
	edges     []map[string]any
	objects   [][]byte
	ids       []string
	lists     map[owned][]string // a candidate's or company's attachment listing items
}

// owned is whose attachment listing: a candidate's or a company's.
type owned struct{ entity, param, id string }

// New starts an export.
func New() *Export {
	return &Export{Demo: true, Snapshot: "synthetic-snapshot-1", lists: map[owned][]string{}}
}

// object saves bytes as a new object (its blob id).
func (e *Export) object(data []byte) string {
	sum := sha256.Sum256(append([]byte(strconv.Itoa(len(e.objects))+":"), data...))
	id := hex.EncodeToString(sum[:])
	e.objects, e.ids = append(e.objects, data), append(e.ids, id)
	return id
}

// fetch records a request (route, path) answered with data.
func (e *Export) fetch(route, path string, data []byte, native bool, metadata map[string]string) string {
	blob := e.object(data)
	task := int64(len(e.tasks) + 1)
	e.tasks = append(e.tasks, map[string]any{"id": task, "extraction_id": 1, "route": route, "path": path, "status": "collected",
		"http": 200, "attempts": 1, "blob_id": blob, "rows": 1, "message": ""})
	flag := 0
	if native {
		flag = 1
	}
	e.fetches = append(e.fetches, map[string]any{"id": len(e.fetches) + 1, "task_id": task, "blob_id": blob, "native": flag,
		"metadata": metadata, "observed": time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC).Format(time.RFC3339Nano)})
	return blob
}

func (e *Export) record(entity, id, blob, pointer string) {
	e.records = append(e.records, map[string]any{"extraction_id": 1, "entity": entity, "source_id": id, "blob_id": blob, "pointer": pointer})
}

func (e *Export) edge(fromEntity, fromID, toEntity, toID, relation, blob, pointer string) {
	e.edges = append(e.edges, map[string]any{"extraction_id": 1, "from_entity": fromEntity, "from_id": fromID, "to_entity": toEntity,
		"to_id": toID, "relation": relation, "blob_id": blob, "pointer": pointer})
}

var jsonType = map[string]string{"contentType": "application/json"}

// Candidate adds a candidate's detail response (GET /candidates/{id}),
// body byte for byte.
func (e *Export) Candidate(id, body string) {
	blob := e.fetch("/candidates/{candidateId}", "/candidates/"+id, []byte(body), false, jsonType)
	e.record("candidates", id, blob, "")
}

// CandidateList adds a page of GET /candidates holding these candidates
// (id -> item JSON, in order).
func (e *Export) CandidateList(ids []string, items []string) {
	body := `{"items":[`
	for i, it := range items {
		if i > 0 {
			body += ","
		}
		body += it
	}
	body += fmt.Sprintf(`],"totalCount":%d}`, len(items))
	blob := e.fetch("/candidates", "/candidates?Limit=100&Offset=0", []byte(body), false, jsonType)
	for i, id := range ids {
		e.record("candidates", id, blob, "/items/"+strconv.Itoa(i))
	}
}

// Detail adds a record's detail response (part 2: GET /companies/{id},
// /contacts/{id}, /jobs/{id} or /placements/{id}), body byte for byte:
// entity "companies", route "/companies/{companyId}", path "/companies/5".
func (e *Export) Detail(entity, route, path, id, body string) {
	blob := e.fetch(route, path, []byte(body), false, jsonType)
	e.record(entity, id, blob, "")
}

// List adds a page of a listing (GET /jobs, or /companies/{id}/jobs)
// holding these records (ids and items, in order).
func (e *Export) List(entity, route, path string, ids []string, items []string) {
	body := `{"items":[` + strings.Join(items, ",") + fmt.Sprintf(`],"totalCount":%d}`, len(items))
	blob := e.fetch(route, path, []byte(body), false, jsonType)
	for i, id := range ids {
		e.record(entity, id, blob, "/items/"+strconv.Itoa(i))
	}
}

// Invoices adds a job's invoice listing (GET /jobs/{jobId}/invoices).
func (e *Export) Invoices(jobID string, items ...string) {
	e.fetch("/jobs/{jobId}/invoices", "/jobs/"+jobID+"/invoices", []byte(`{"items":[`+strings.Join(items, ",")+`]}`), false, jsonType)
}

// Invoice adds one of a job's invoices (GET /jobs/{jobId}/invoices/{invoiceId}).
func (e *Export) Invoice(jobID, invoiceID, body string) {
	e.fetch("/jobs/{jobId}/invoices/{invoiceId}", "/jobs/"+jobID+"/invoices/"+invoiceID, []byte(body), false, jsonType)
}

// Note adds a note's detail (GET /notes/{id}) about these candidates: a
// reference to each inside it, as JobAdder sends them, and the links.
func (e *Export) Note(id, body string, candidateIDs ...string) {
	blob := e.fetch("/notes/{noteId}", "/notes/"+id, []byte(body), false, jsonType)
	e.record("notes", id, blob, "")
	for i, c := range candidateIDs {
		ptr := "/candidates/" + strconv.Itoa(i)
		e.record("candidates", c, blob, ptr) // a short reference: never their profile
		e.edge("notes", id, "candidates", c, "candidates", blob, ptr)
	}
}

// CandidateFile adds one of a candidate's files: its item in their
// attachment listing (meta, JSON) and its bytes, downloaded natively.
func (e *Export) CandidateFile(candidateID, attachmentID, fileName, contentType string, data []byte, meta string) {
	e.file(owned{"candidates", "candidateId", candidateID}, attachmentID, fileName, contentType, data, meta)
}

// CompanyFile adds one of a company's files, as CandidateFile a candidate's.
func (e *Export) CompanyFile(companyID, attachmentID, fileName, contentType string, data []byte, meta string) {
	e.file(owned{"companies", "companyId", companyID}, attachmentID, fileName, contentType, data, meta)
}

// ContactFile adds one of a contact's files, as CandidateFile a candidate's;
// JobFile and PlacementFile one of a job's and a placement's.
func (e *Export) ContactFile(contactID, attachmentID, fileName, contentType string, data []byte, meta string) {
	e.file(owned{"contacts", "contactId", contactID}, attachmentID, fileName, contentType, data, meta)
}

// JobFile adds one of a job's files.
func (e *Export) JobFile(jobID, attachmentID, fileName, contentType string, data []byte, meta string) {
	e.file(owned{"jobs", "jobId", jobID}, attachmentID, fileName, contentType, data, meta)
}

// PlacementFile adds one of a placement's files.
func (e *Export) PlacementFile(placementID, attachmentID, fileName, contentType string, data []byte, meta string) {
	e.file(owned{"placements", "placementId", placementID}, attachmentID, fileName, contentType, data, meta)
}

func (e *Export) file(of owned, attachmentID, fileName, contentType string, data []byte, meta string) {
	e.lists[of] = append(e.lists[of], meta)
	e.fetch("/"+of.entity+"/{"+of.param+"}/attachments/{attach}", "/"+of.entity+"/"+of.id+"/attachments/"+attachmentID, data, true,
		map[string]string{"contentType": contentType, "contentDisposition": `attachment; filename="` + fileName + `"`})
}

// NoteFile adds a file attached to a note, downloaded natively.
func (e *Export) NoteFile(noteID, attachmentID, fileName, contentType string, data []byte) {
	e.fetch("/notes/{noteId}/attachments/{attachmentId}", "/notes/"+noteID+"/attachments/"+attachmentID, data, true,
		map[string]string{"contentType": contentType, "contentDisposition": `attachment; filename="` + fileName + `"`})
}

// Write writes the manifest ZIP and the object parts (at most perPart
// objects each) into dir and returns their paths. Written again into
// another dir after more is added, the parts before the last stay the
// same and the last grows (as MigratorX's do).
func (e *Export) Write(t testing.TB, dir string, perPart int) (manifest string, parts []string) {
	t.Helper()
	for c, items := range e.lists { // each candidate's (and company's) attachment listing, a short reference to them in each item
		body := `{"items":[`
		for i, it := range items {
			if i > 0 {
				body += ","
			}
			body += it
		}
		body += `]}`
		blob := e.fetch("/"+c.entity+"/{"+c.param+"}/attachments", "/"+c.entity+"/"+c.id+"/attachments?Latest=false&Limit=100&Offset=0", []byte(body), false, jsonType)
		for i := range items {
			e.record(c.entity, c.id, blob, "/items/"+strconv.Itoa(i))
		}
	}
	e.lists = map[owned][]string{}
	var list []map[string]any
	for start := 0; start < len(e.objects); start += perPart {
		end := min(start+perPart, len(e.objects))
		path := filepath.Join(dir, fmt.Sprintf("jobadder-objects-%d-%d.zip", start+1, end))
		var objects []map[string]any
		var bytes int64
		digest := sha256.New()
		writeZip(t, path, func(z *zip.Writer) {
			for i := start; i < end; i++ {
				w, err := z.CreateHeader(&zip.FileHeader{Name: "objects/" + e.ids[i] + ".bin", Method: zip.Store})
				must(t, err)
				_, err = w.Write(e.objects[i])
				must(t, err)
				sum := sha256.Sum256(e.objects[i])
				objects = append(objects, map[string]any{"ordinal": i + 1, "id": e.ids[i], "sha256": hex.EncodeToString(sum[:]), "bytes": len(e.objects[i])})
				bytes += int64(len(e.objects[i]))
				_, _ = fmt.Fprintf(digest, "%d %s %s %d\n", i+1, e.ids[i], hex.EncodeToString(sum[:]), len(e.objects[i]))
			}
			writeJSON(t, z, "objects.json", objects)
		})
		parts = append(parts, path)
		entry := map[string]any{"first": start + 1, "last": end, "files": end - start, "bytes": bytes}
		if !e.NoDigests {
			entry["digest"] = hex.EncodeToString(digest.Sum(nil))
		}
		list = append(list, entry)
	}
	manifest = filepath.Join(dir, "jobadder-extraction-manifest.zip")
	writeZip(t, manifest, func(z *zip.Writer) {
		writeJSON(t, z, "manifest.json", map[string]any{"format": "hiringplug-source-extraction-v1", "demo": e.Demo, "snapshot": e.Snapshot,
			"createdAt": time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC), "parts": list,
			"report": map[string]any{"summary": map[string]any{"sourceFingerprint": "synthetic"}}})
		for name, rows := range map[string][]map[string]any{"tasks.jsonl": e.tasks, "fetches.jsonl": e.fetches, "records.jsonl": e.records,
			"relationships.jsonl": e.edges, "sources.jsonl": nil, "source-members.jsonl": nil, "source-rows.jsonl": nil} {
			w, err := z.Create(name)
			must(t, err)
			enc := json.NewEncoder(w)
			for _, r := range rows {
				must(t, enc.Encode(r))
			}
		}
	})
	return manifest, parts
}

func writeZip(t testing.TB, path string, fill func(*zip.Writer)) {
	f, err := os.Create(path) //nolint:gosec // a test's own temporary directory
	must(t, err)
	z := zip.NewWriter(f)
	fill(z)
	must(t, z.Close())
	must(t, f.Close())
}

func writeJSON(t testing.TB, z *zip.Writer, name string, v any) {
	w, err := z.Create(name)
	must(t, err)
	must(t, json.NewEncoder(w).Encode(v))
}

func must(t testing.TB, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
