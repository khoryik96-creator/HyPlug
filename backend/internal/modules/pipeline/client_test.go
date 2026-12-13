package pipeline

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestClientApprovedStep(t *testing.T) {
	step, ok := ClientApprovedStep(StandardSteps(), false)
	assert.True(t, ok)
	assert.Nil(t, step, "the standard interview stage")

	own := []Step{{Key: "s1", Stage: Applied}, {Key: "s2", Stage: Submitted}, {Key: "s3", Stage: Interview}, {Key: "s4", Stage: Interview}}
	step, ok = ClientApprovedStep(own, true)
	assert.True(t, ok)
	assert.Equal(t, "s3", *step, "the job's first interview stage")

	_, ok = ClientApprovedStep([]Step{{Key: "s1", Stage: Applied}, {Key: "s5", Stage: Offer}}, true)
	assert.False(t, ok, "no interview stage: it stays where it is")
}

// An answer taken back puts the candidate back at the job's own stage they
// left: the same one while the job has it, else the first of its kind.
func TestStepStill(t *testing.T) {
	own := []Step{{Key: "s1", Stage: Applied}, {Key: "s2", Stage: Submitted}, {Key: "s3", Stage: Submitted}, {Key: "s4", Stage: Interview}}
	assert.Equal(t, "s3", *StepStill(own, Submitted, "s3"), "still on the job")
	assert.Equal(t, "s2", *StepStill(own, Submitted, "gone"), "removed since: the first of its kind")
	assert.Nil(t, StepStill(own, Screening, "s9"), "none of its kind")
}
