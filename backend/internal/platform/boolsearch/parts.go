package boolsearch

import "strings"

// Parts is what a boolean asks for, in the order written: a part for each
// thing that must appear, with its alternatives ("SAP FICO" AND (consultant
// OR analyst) is ["sap fico"], ["consultant", "analyst"]). Words side by side
// within an alternative are joined; what is left out with NOT is not there.
// For reading what a search is about (its job title), not for searching.
func (q Query) Parts() [][]string {
	if q.root == nil {
		return nil
	}
	var out [][]string
	var walk func(n node)
	walk = func(n node) {
		if a, ok := n.(andNode); ok {
			walk(a.l)
			walk(a.r)
			return
		}
		if alts := alternatives(n); len(alts) > 0 {
			out = append(out, alts)
		}
	}
	walk(q.root)
	return out
}

// alternatives is a part's: each branch of an OR as its words.
func alternatives(n node) []string {
	switch v := n.(type) {
	case termNode:
		return []string{v.t.Text()}
	case nearNode:
		return []string{v.l.t.Text() + " " + v.r.t.Text()}
	case orNode:
		return append(alternatives(v.l), alternatives(v.r)...)
	case andNode: // within an OR: data AND engineer
		l, r := alternatives(v.l), alternatives(v.r)
		if len(l) == 1 && len(r) == 1 {
			return []string{strings.TrimSpace(l[0] + " " + r[0])}
		}
		return append(l, r...)
	}
	return nil // left out with NOT
}
