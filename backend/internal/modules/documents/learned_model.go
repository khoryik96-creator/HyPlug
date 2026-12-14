package documents

// The learned scorer kept for the whole server (cv_reader_model): numbers
// only. A fit is used when it was trained on enough corrections (the run's
// minimum, LearnMinCorrections unless hp cv-learn -min says otherwise) and,
// over the fields whose weights did at least as well as the fixed rules on
// the CVs held out, it read more of them right: then every CV reading
// brings those fields' weights (learned@version). Otherwise the newest fit
// is kept, not used, and readings use the rules alone.

import (
	"context"
	"encoding/json"
	"strconv"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// fieldFits are a fit's fields by name.
func fieldFits(f api.CvReaderFitByField) map[string]*api.CvReaderFieldFit {
	return map[string]*api.CvReaderFieldFit{"fullName": f.FullName, "email": f.Email, "phone": f.Phone, "location": f.Location,
		"nationality": f.Nationality, "residenceCountry": f.ResidenceCountry, "workPass": f.WorkPass}
}

// BeatsFixed reports whether the fields' weights in use read more of the
// held-out CVs right than the fixed rules (the ones not in use read by the rules).
func BeatsFixed(fields api.CvReaderFitByField) bool {
	gain, used := 0, false
	for _, f := range fieldFits(fields) {
		if f != nil && f.Use {
			gain += f.LearnedRight - f.FixedRight
			used = true
		}
	}
	return used && gain > 0
}

// saveLearned handles cv_reader.fitted: the weights kept for the whole server.
func (s *Service) saveLearned(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var result api.CvReaderFittedJob
	if err := job.Decode(&result); err != nil {
		return err
	}
	q := store.New(tx)
	if err := q.LockLearning(ctx); err != nil {
		return err
	}
	run, err := q.LockLearningRun(ctx, result.RunId)
	if database.IsNoRows(err) || (err == nil && run.FinishedAt != nil) {
		logx.From(ctx).Info("a training fit came back after its run ended; dropped", "run", result.RunId)
		return nil
	}
	if err != nil {
		return err
	}
	fields, err := json.Marshal(result.Fields) // numbers and true/false only (the table refuses text)
	if err != nil {
		return err
	}
	active := int(run.Corrections) >= int(run.MinCorrections) && BeatsFixed(result.Fields)
	version, err := q.SaveLearnedModel(ctx, store.SaveLearnedModelParams{RunID: run.ID, Features: result.Features, Fields: fields,
		Examples: run.Examples, Corrections: run.Corrections, MinCorrections: run.MinCorrections, Active: active})
	if err != nil {
		return err
	}
	if err := q.FinishLearningRun(ctx, store.FinishLearningRunParams{ID: run.ID, Version: &version}); err != nil {
		return err
	}
	if err := q.ForgetLearningBatches(ctx, run.ID); err != nil {
		return err
	}
	logx.From(ctx).Info("the CV reader learned from corrections", "version", version, "active", active,
		"examples", run.Examples, "corrections", run.Corrections)
	if err := q.ForgetOldModels(ctx); err != nil {
		return err
	}
	// In the audit log of the company whose queue the fit came back in: numbers only.
	return audit.Record(ctx, tx, audit.Entry{Action: "document.cv_reader_learned", EntityType: "cv_reader_model", EntityID: learnedName(int(version)),
		Changes: map[string]any{"run": run.ID, "active": active, "examples": run.Examples, "corrections": run.Corrections}})
}

// readFits reads a learned scorer's fields (false: unreadable, the rules alone).
func readFits(raw []byte) (api.CvReaderFitByField, bool) {
	var fits api.CvReaderFitByField
	return fits, json.Unmarshal(raw, &fits) == nil
}

// learnedForReading is the learned scorer a CV reading brings (tx's): the
// newest, when it is in use, with the fields it reads better (ok false: the
// rules alone).
func learnedForReading(ctx context.Context, q *store.Queries) (model api.CvReaderModel, ok bool, err error) {
	row, err := q.NewestLearnedModel(ctx)
	if database.IsNoRows(err) {
		return model, false, nil
	}
	if err != nil || !row.Active {
		return model, false, err
	}
	fits, readable := readFits(row.Fields)
	if !readable {
		logx.From(ctx).Warn("the learned scorer could not be read: CVs are read by the rules alone", "version", row.Version)
		return model, false, nil
	}
	weights := func(f *api.CvReaderFieldFit) *api.CvReaderWeights {
		if f == nil || !f.Use {
			return nil
		}
		if !weightsReadable(f) {
			logx.From(ctx).Warn("a field's learned weights could not be read: it is read by the rules alone", "version", row.Version)
			return nil
		}
		return &api.CvReaderWeights{Weights: f.Weights, Bias: f.Bias, SureFrom: f.SureFrom}
	}
	fields := api.CvReaderWeightsByField{
		FullName: weights(fits.FullName), Email: weights(fits.Email), Phone: weights(fits.Phone), Location: weights(fits.Location),
		Nationality: weights(fits.Nationality), ResidenceCountry: weights(fits.ResidenceCountry), WorkPass: weights(fits.WorkPass),
	}
	if fields == (api.CvReaderWeightsByField{}) {
		return model, false, nil
	}
	return api.CvReaderModel{Version: int(row.Version), Features: row.Features, Fields: fields}, true, nil
}

// maxLearnedWeights is how many weights a field may bring (the contract's CvReaderWeights).
const maxLearnedWeights = 64

// weightsReadable reports whether a field's weights are as the contract
// says (1 to 64 weights, a "sure" chance from 0 to 2): a reading's job that
// brings any other is refused by the job queue (and the AI worker), so no
// CV could be read.
func weightsReadable(f *api.CvReaderFieldFit) bool {
	return len(f.Weights) > 0 && len(f.Weights) <= maxLearnedWeights && f.SureFrom >= 0 && f.SureFrom <= 2
}

// learnStatus is the line beside "CV readings corrected": the newest
// learned scorer and this company's AI double-checks it saved.
func learnStatus(ctx context.Context, q *store.Queries) (api.CvReaderStatus, error) {
	out := api.CvReaderStatus{Minimum: LearnMinCorrections}
	out.Version.SetNull()
	out.TrainedAt.SetNull()
	saved, err := q.AIChecksSaved(ctx)
	if err != nil {
		return out, err
	}
	out.AiChecksSaved = int(saved)
	row, err := q.NewestLearnedModel(ctx)
	if database.IsNoRows(err) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.Version.Set(learnedName(int(row.Version)))
	out.TrainedAt.Set(row.TrainedAt)
	out.Active, out.Corrections, out.Minimum = row.Active, int(row.Corrections), int(row.MinCorrections)
	return out, nil
}

func learnedName(version int) string { return "learned@" + strconv.Itoa(version) }
