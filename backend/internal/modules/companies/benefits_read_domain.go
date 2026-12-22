package companies

// What Bola read of a client's benefits (1.249.0), cleaned before it is kept:
// only the agency's template items, each once, within the form's limits, and
// a value per grade only for the grades read; with what the reader's own
// check of its answer found for the recruiter to look at (1.254.1). Pure:
// unit tested.

import (
	"strings"
)

// The limits of what a reading keeps (as the Benefits form takes them).
const (
	readValueMax   = benefitValueMax
	readRemarksMax = benefitRemarksMax
	readGradeMax   = 60
	readGradesMax  = 12
	notPlacedMax   = 30 // as many as the AI worker keeps (1.254.1: 10 dropped facts quietly)
	notPlacedChars = 1000
	checksMax      = 20
	checkChars     = 500
	// ReadTextMax is the most pasted text Bola reads, in characters.
	ReadTextMax = 60000
)

// FoundBenefit is what the text says of one benefits item.
type FoundBenefit struct {
	Key     string       `json:"key"`
	Value   *string      `json:"value,omitempty"`
	Remarks *string      `json:"remarks,omitempty"`
	ByGrade []GradeValue `json:"byGrade,omitempty"`
}

// FoundStep is what the text says of one pre-offer step.
type FoundStep struct {
	Key     string  `json:"key"`
	Applies *bool   `json:"applies,omitempty"`
	Remarks *string `json:"remarks,omitempty"`
}

// BenefitsRead is what the AI read of a client's benefits.
type BenefitsRead struct {
	Grades    []string       `json:"grades"`
	Benefits  []FoundBenefit `json:"benefits"`
	PreOffer  []FoundStep    `json:"preOffer"`
	NotPlaced []string       `json:"notPlaced"`
	// CheckThese is what the worker's check of the AI's answer against the
	// text found: facts in the text that the reading leaves out or cut short.
	CheckThese []string `json:"checkThese"`
}

// Found is how many template items the reading has something for.
func (r BenefitsRead) Found() int { return len(r.Benefits) + len(r.PreOffer) }

// readText is s trimmed (on one line unless lines), nil when empty, cut to n characters.
func readText(s *string, n int, lines bool) *string {
	if s == nil {
		return nil
	}
	t := strings.TrimSpace(strings.ReplaceAll(*s, "\r\n", "\n"))
	if !lines {
		t = strings.Join(strings.Fields(t), " ")
	}
	if t == "" {
		return nil
	}
	t = strings.TrimSpace(clip(t, n))
	return &t
}

// CleanBenefitsRead keeps what the AI read that fits the template: items
// whose keys are in it (benefitKeys, stepKeys), each once and saying
// something; values per grade only for the grades read (spelt as read
// first); limits as the Benefits form's. Nothing is guessed or added.
func CleanBenefitsRead(in BenefitsRead, benefitKeys, stepKeys map[string]bool) BenefitsRead {
	out := BenefitsRead{Grades: []string{}, Benefits: []FoundBenefit{}, PreOffer: []FoundStep{}, NotPlaced: []string{}, CheckThese: []string{}}
	grades := map[string]string{} // lower case -> as read
	for _, g := range in.Grades {
		t := readText(&g, readGradeMax, false)
		if t == nil || grades[strings.ToLower(*t)] != "" || len(out.Grades) >= readGradesMax {
			continue
		}
		grades[strings.ToLower(*t)] = *t
		out.Grades = append(out.Grades, *t)
	}
	seen := map[string]bool{}
	for _, b := range in.Benefits {
		if !benefitKeys[b.Key] || seen[b.Key] {
			continue
		}
		x := FoundBenefit{Key: b.Key, Value: readText(b.Value, readValueMax, true), Remarks: readText(b.Remarks, readRemarksMax, true)}
		given := map[string]bool{}
		for _, gv := range b.ByGrade {
			name, known := grades[strings.ToLower(strings.Join(strings.Fields(gv.Grade), " "))]
			v := readText(&gv.Value, readValueMax, true)
			if !known || v == nil || given[name] {
				continue
			}
			given[name] = true
			x.ByGrade = append(x.ByGrade, GradeValue{Grade: name, Value: *v})
		}
		if len(x.ByGrade) > 0 {
			x.Value = nil // a value per grade stands for the value
		}
		if x.Value == nil && x.Remarks == nil && len(x.ByGrade) == 0 {
			continue // not found: left as it is
		}
		seen[b.Key] = true
		out.Benefits = append(out.Benefits, x)
	}
	seenStep := map[string]bool{}
	for _, s := range in.PreOffer {
		if !stepKeys[s.Key] || seenStep[s.Key] {
			continue
		}
		x := FoundStep{Key: s.Key, Applies: s.Applies, Remarks: readText(s.Remarks, stepRemarksMax, true)}
		if x.Applies == nil && x.Remarks == nil {
			continue
		}
		seenStep[s.Key] = true
		out.PreOffer = append(out.PreOffer, x)
	}
	out.NotPlaced = shortList(in.NotPlaced, notPlacedMax, notPlacedChars)
	out.CheckThese = shortList(in.CheckThese, checksMax, checkChars)
	return out
}

// shortList is the list's items on one line each, each once, at most n of c characters.
func shortList(in []string, n, c int) []string {
	out := []string{}
	said := map[string]bool{}
	for _, s := range in {
		t := readText(&s, c, false)
		if t == nil || said[strings.ToLower(*t)] || len(out) >= n {
			continue
		}
		said[strings.ToLower(*t)] = true
		out = append(out, *t)
	}
	return out
}
