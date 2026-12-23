// Package pdfcopy saves the PDF copy the Python worker makes of a Word file
// (a CV, a job description), the same way for every module: checked to be a
// PDF, stored under a key of its own for each job that made it (a job run
// again writes over its own file, never leaving one behind). A late or
// repeated result is dropped by deleting its file only when it is not the
// copy already live (Superseded): a job run twice at once made both.
package pdfcopy

import (
	"encoding/base64"
	"strings"

	"github.com/oapi-codegen/nullable"
)

// Status of a copy, as the contract spells it.
const (
	Ready  = "ready"
	Failed = "failed"
)

// Mark is in the key of every PDF compared with its Word file before it was
// saved (the worker's pdf_check): one without it is from before, and may
// leave part of the document out.
const Mark = "_pdf2_"

// Checked reports whether key is of a PDF compared with its Word file (Mark).
func Checked(key string) bool { return strings.Contains(key, Mark) }

// Putter stores a file under a key (blob.Store).
type Putter interface {
	Put(key string, data []byte) error
}

// Result is what a worker's answer comes to: the status to save, the key of
// the stored PDF (Ready only) and why it failed (Failed only).
type Result struct {
	Status string
	Key    *string
	Error  *string
}

// Save stores the worker's PDF for record id (made by job jobID): Ready with
// its key, or Failed with the reason.
func Save(files Putter, tenantID, id, jobID string, pdfBase64, workerError nullable.Nullable[string]) (Result, error) {
	return save(files, tenantID+"/"+id+Mark+jobID, pdfBase64, workerError)
}

// SaveUnchecked is Save for the answer of a worker that did not compare the
// PDF with its Word file (one from before it did): stored without the Mark,
// so it is made again later.
func SaveUnchecked(files Putter, tenantID, id, jobID string, pdfBase64, workerError nullable.Nullable[string]) (Result, error) {
	return save(files, tenantID+"/"+id+"_pdf_"+jobID, pdfBase64, workerError)
}

func save(files Putter, key string, pdfBase64, workerError nullable.Nullable[string]) (Result, error) {
	out := Result{Status: Failed}
	if msg, err := workerError.Get(); err == nil && msg != "" {
		out.Error = &msg
	}
	if !pdfBase64.IsSpecified() || pdfBase64.IsNull() {
		return out, nil // no PDF: the worker's failure is recorded, not an error here
	}
	pdf, ok := decodePDF(pdfBase64.MustGet())
	if !ok {
		msg := "the PDF could not be read"
		out.Error = &msg
		return out, nil
	}
	if err := files.Put(key, pdf); err != nil {
		return out, err
	}
	return Result{Status: Ready, Key: &key}, nil
}

// Superseded reports whether a result's file, dropped because its record no
// longer waits for it, may be deleted: not when it is the record's live copy
// (the same job run twice at once wrote it, and the first run saved it).
func Superseded(saved *string, live *string) bool {
	return saved != nil && (live == nil || *live != *saved)
}

// decodePDF reads the worker's base64 PDF; false when it is not a PDF.
func decodePDF(encoded string) ([]byte, bool) {
	pdf, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || !strings.HasPrefix(string(pdf), "%PDF-") {
		return nil, false
	}
	return pdf, true
}

// FileName is a download name for a file's PDF copy: "JD.docx" -> "JD.pdf".
func FileName(name string) string {
	if i := strings.LastIndex(name, "."); i > 0 {
		name = name[:i]
	}
	return name + ".pdf"
}
