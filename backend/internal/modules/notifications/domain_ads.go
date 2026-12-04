package notifications

// Job ads (1.121.0): the AI's blind version of an ad is ready (or why not),
// for whoever asked for it; an ad is on the careers page, for whoever
// published it and the job's owner. Both for the moment they happen, in the
// bell only.

import "time"

// BlindAd is a blind rewrite the user asked for that finished: done, or
// failed with why.
type BlindAd struct {
	ID, AdID, JobID, Title, Error string
	Failed                        bool
	At                            time.Time
}

// PublishedAd is an ad that went on the careers page.
type PublishedAd struct {
	ID, JobID, Title string
	Blind            bool
	At               time.Time
}

func adItems(in Inputs) []Item {
	var out []Item
	for _, b := range in.BlindAds {
		it := Item{ID: KindBlindAd + ":" + b.ID, Kind: KindBlindAd, At: b.At, Href: "#/jobs/" + b.JobID + "?tab=ads&ad=" + b.AdID,
			Title: "Blind ad ready: " + b.Title, Detail: "Written by the AI without the client's name. Read it before sharing."}
		if b.Failed {
			it.Title = "Blind ad not written: " + b.Title
			it.Detail = b.Error
		}
		out = append(out, it)
	}
	for _, a := range in.PublishedAds {
		detail := "On your careers page, as written"
		if a.Blind {
			detail = "On your careers page, blind (the client not named)"
		}
		out = append(out, Item{ID: KindAdPublished + ":" + a.ID + ":" + a.At.UTC().Format(time.RFC3339), Kind: KindAdPublished, At: a.At,
			Href: "#/jobs/" + a.JobID + "?tab=ads&ad=" + a.ID, Title: "Ad published: " + a.Title, Detail: detail})
	}
	return out
}
