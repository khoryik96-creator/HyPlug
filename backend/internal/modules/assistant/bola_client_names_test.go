package assistant

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// Most people type "northwinds benefits", without the apostrophe (1.300.0):
// it is Northwind they mean, unless a client is called so, or the words say
// that it is more than one of something.
func TestAClientsNameTypedWithAnSButNoApostrophe(t *testing.T) {
	t.Parallel()
	names := []string{"northwind trading", "bluewater logistics", "global contoh", "suria foods", "maju", "contoh digital", "benefit consulting", "abc"}
	for question, want := range map[string]string{
		"northwinds benefits":                             "northwind's benefits",
		"Tell me about Northwinds jobs and benefits":      "Tell me about Northwind's jobs and benefits",
		"NORTHWINDS rate?":                                "NORTHWIND'S rate?",
		"northwind tradings rate":                         "northwind trading's rate",
		"compare northwinds and bluewaters benefits":      "compare northwind's and bluewater's benefits",
		"what is the rate with northwinds":                "what is the rate with northwind's",
		"majus contacts":                                  "maju's contacts",
		"suria foods benefits":                            "suria foods benefits", // called so
		"surias benefits and suria foods rate":            "suria's benefits and suria foods rate",
		"northwind's benefits":                            "northwind's benefits",
		"northwind and bluewaters rate":                   "northwind and bluewater's rate",
		"does northwind pay for contoh digitals training": "does northwind pay for contoh digital's training",
		"does northwind like majus":                       "does northwind like majus", // beside a client named, only before what is asked for
		"northwinds are strong today":                     "northwinds are strong today",
		"globals benefits":                                "globals benefits", // a common word tells no client
		"what are the benefits":                           "what are the benefits",
		"abcs rate":                                       "abc's rate",
		"":                                                "",
	} {
		assert.Equal(t, want, withTheirS(question, names), question)
	}
	assert.Equal(t, "northwind job and benefit is as is", lessTheirS("northwinds jobs and benefits is as is"))
}

// The benefits come in short (1.300.0); who asks for every detail gets it.
func TestAskingForTheFullListOfBenefits(t *testing.T) {
	t.Parallel()
	const nw = " of Northwind Trading Sdn Bhd"
	for q, want := range map[string]string{
		"show me the full list of benefits at northwind":  "benefits in full" + nw,
		"northwind's benefits in detail":                  "benefits in full" + nw,
		"northwind detailed benefits":                     "benefits in full" + nw,
		"tell me everything about northwind's benefits":   "benefits in full" + nw,
		"all the details of northwind's benefits please":  "benefits in full" + nw,
		"can i get the benefits details of northwind":     "benefits" + nw, // how people ask for them at all
		"tell me about northwind's benefits":              "benefits" + nw,
		"does northwind's medical cover the whole family": "benefits (medical) in full" + nw,
	} {
		assert.Equal(t, want, clientAskIn(q), q)
	}
	for q, want := range map[string]bool{
		"show me the full list": true, "full list please": true, "more": true, "more details please": true, "tell me more": true, "can you show me everything?": true,
		"the rest": true, "show the extensive version": true, "no, i want the complete list": true, "show all": true, "all of it": true, "give me the longer version": true,
		"no more": false, "too much detail": false, "that's all thanks": false, "ok thanks": false, "more candidates like this": false, "full list of open jobs": false,
		"the short version please": false, "what else": false, "": false,
	} {
		assert.Equal(t, want, asksForMore(askWords(q)), q)
	}
}
