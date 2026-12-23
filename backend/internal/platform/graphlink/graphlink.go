// Package graphlink is how HyPlug follows the links Microsoft Graph hands
// back (@odata.nextLink, @odata.deltaLink) to the rest of a long answer.
//
// Microsoft says to use such a link whole, as it is, and never to take it
// apart: it may write the same place in other words than HyPlug asked for it
// (/me/calendars/ID as /users('ID')/calendars('ID'), in other capitals or
// escaped otherwise). So HyPlug never compares its path.
//
// What must hold is that the person's access token, which goes with the
// request, reaches nobody but Microsoft Graph (Safe). No more is needed to
// keep to the person's own data: the link comes from Graph over the same
// secure connection, in answer to that person's token, and Graph gives a
// token only what its owner may see, whatever the path says.
package graphlink

import (
	"net/url"
	"strings"
)

// Safe is whether the access token may go with link: it leads to the same
// scheme, host and port as root (Graph's own address, or any address on it),
// with no user information in it.
func Safe(root, link string) bool {
	base, err := url.Parse(root)
	if err != nil || base.Host == "" {
		return false
	}
	target, err := url.Parse(link)
	return err == nil && target.User == nil && origin(target) == origin(base)
}

func origin(u *url.URL) string {
	port := u.Port()
	switch {
	case port != "":
	case u.Scheme == "https":
		port = "443"
	case u.Scheme == "http":
		port = "80"
	}
	return u.Scheme + "://" + strings.ToLower(u.Hostname()) + ":" + port
}

// words are the parts of a Graph path that name no person and no thing.
var words = map[string]bool{"v1.0": true, "beta": true, "me": true, "users": true, "calendar": true, "calendars": true, "calendargroups": true, "calendarview": true, "events": true, "mailfolders": true, "childfolders": true, "messages": true, "messagerules": true, "delta": true, "delta()": true, "microsoft.graph.delta()": true}

// Shape is link for a log: its scheme, host and path with every id replaced,
// so a developer sees how Graph writes it and nothing of whose it is.
func Shape(link string) string {
	u, err := url.Parse(link)
	if err != nil {
		return "a link that cannot be read"
	}
	parts := strings.Split(u.EscapedPath(), "/")
	for i, part := range parts {
		name, _, keyed := strings.Cut(part, "(")
		switch {
		case part == "" || words[strings.ToLower(part)]:
		case keyed && words[strings.ToLower(name)]:
			parts[i] = name + "({id})"
		default:
			parts[i] = "{id}"
		}
	}
	return u.Scheme + "://" + u.Host + strings.Join(parts, "/")
}
