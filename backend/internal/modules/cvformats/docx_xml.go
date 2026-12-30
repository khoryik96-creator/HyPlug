package cvformats

// A part of a Word (.docx) file as elements that know where in it they stand,
// so that what is not changed stays exactly as it was written.

import (
	"encoding/xml"
	"errors"
	"io"
	"strings"
)

// element is an XML element of a part. A nil one has no children and no
// attributes, so a path down from one that is missing ends in nil.
type element struct {
	name            string // with its prefix, as written
	attrs           []xml.Attr
	start, end      int // where it stands, its tags included
	inner, innerEnd int // what stands between its tags
	parent          *element
	children        []*element
}

// drawingsOf returns a part's drawings (each with its older copy, for Word
// before 2010, where it has one), not those inside another; the rest of the
// part is only read over.
func drawingsOf(part string) ([]*element, error) {
	dec := xml.NewDecoder(strings.NewReader(part))
	var drawings []*element
	var at *element
	for {
		start := int(dec.InputOffset())
		token, err := dec.RawToken()
		if errors.Is(err, io.EOF) && at == nil {
			return drawings, nil
		}
		if err != nil {
			return nil, err
		}
		switch t := token.(type) {
		case xml.StartElement:
			e := &element{name: written(t.Name), attrs: t.Attr, start: start, inner: int(dec.InputOffset()), parent: at}
			switch {
			case at != nil:
				at.children = append(at.children, e)
			case e.name == "mc:AlternateContent" || e.name == "w:drawing":
				drawings = append(drawings, e)
			default:
				continue
			}
			at = e
		case xml.EndElement:
			if at == nil {
				continue
			}
			if written(t.Name) != at.name {
				return nil, errors.New("the part's elements do not close in order")
			}
			at.innerEnd, at.end = start, int(dec.InputOffset())
			at = at.parent
		}
	}
}

func written(n xml.Name) string {
	if n.Space == "" {
		return n.Local
	}
	return n.Space + ":" + n.Local
}

// child is the first child of that name, or nil.
func (e *element) child(name string) *element {
	if e == nil {
		return nil
	}
	for _, c := range e.children {
		if c.name == name {
			return c
		}
	}
	return nil
}

func (e *element) attr(name string) string {
	if e == nil {
		return ""
	}
	for _, a := range e.attrs {
		if written(a.Name) == name {
			return a.Value
		}
	}
	return ""
}

// each visits the elements below e, and those below one only if visit says so.
func (e *element) each(visit func(*element) bool) {
	if e == nil {
		return
	}
	for _, c := range e.children {
		if visit(c) {
			c.each(visit)
		}
	}
}

// declares adds the prefixes declared on e and on what it stands in, as e has
// them, to those there.
func (e *element) declares(prefixes map[string]string) {
	for ; e != nil; e = e.parent {
		for _, a := range e.attrs {
			if _, known := prefixes[a.Name.Local]; a.Name.Space == "xmlns" && !known {
				prefixes[a.Name.Local] = a.Value
			}
		}
	}
}
