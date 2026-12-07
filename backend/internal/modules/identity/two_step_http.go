package identity

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/clientip"
)

// SignInTwoStep handles POST /v1/auth/two-step.
func (h *HTTP) SignInTwoStep(ctx context.Context, req api.SignInTwoStepRequestObject) (api.SignInTwoStepResponseObject, error) {
	s, err := h.m.SignInTwoStep(ctx, clientip.From(ctx), req.Body.Challenge, req.Body.Code, rememberOf(*req.Body))
	if err != nil {
		return nil, err
	}
	return api.SignInTwoStep200JSONResponse(sessionToAPI(s)), nil
}

func rememberOf(b api.TwoStepSignIn) Remember {
	var r Remember
	if b.RememberDays != nil {
		r.Days = int(*b.RememberDays)
	}
	if b.DeviceLabel != nil {
		r.Label = *b.DeviceLabel
	}
	return r
}

func sessionToAPI(s Session) api.Session {
	out := api.Session{Token: s.Token, ExpiresAt: s.ExpiresAt}
	if d := s.RememberedDevice; d != nil {
		out.RememberedDevice = &api.RememberedDeviceToken{Id: d.ID, Token: d.Token, ExpiresAt: d.ExpiresAt}
	}
	return out
}

// StartTwoStepAtSignIn handles POST /v1/auth/two-step/setup.
func (h *HTTP) StartTwoStepAtSignIn(ctx context.Context, req api.StartTwoStepAtSignInRequestObject) (api.StartTwoStepAtSignInResponseObject, error) {
	s, err := h.m.StartTwoStepAtSignIn(ctx, clientip.From(ctx), req.Body.Challenge)
	if err != nil {
		return nil, err
	}
	return api.StartTwoStepAtSignIn200JSONResponse{Secret: s.Secret, Uri: s.URI}, nil
}

// ConfirmTwoStepAtSignIn handles POST /v1/auth/two-step/setup/confirm.
func (h *HTTP) ConfirmTwoStepAtSignIn(ctx context.Context, req api.ConfirmTwoStepAtSignInRequestObject) (api.ConfirmTwoStepAtSignInResponseObject, error) {
	s, codes, err := h.m.ConfirmTwoStepAtSignIn(ctx, clientip.From(ctx), req.Body.Challenge, req.Body.Code, rememberOf(*req.Body))
	if err != nil {
		return nil, err
	}
	return api.ConfirmTwoStepAtSignIn200JSONResponse{Session: sessionToAPI(s), RecoveryCodes: codes}, nil
}

func statusToAPI(s TwoStepStatus) api.TwoStepStatus {
	out := api.TwoStepStatus{Enabled: s.Enabled, RecoveryCodesLeft: s.RecoveryCodesLeft, Required: s.Required,
		RequiredForAdmins: s.RequiredForAdmins, RequiredOfYou: s.RequiredOfYou, RememberMaxDays: s.RememberMaxDays, Devices: make([]api.RememberedDevice, len(s.Devices))}
	for i, d := range s.Devices {
		out.Devices[i] = api.RememberedDevice{Id: d.ID, Label: d.Label, CreatedAt: d.CreatedAt, ExpiresAt: d.ExpiresAt}
		out.Devices[i].LastUsedAt.SetNull()
		if d.LastUsedAt != nil {
			out.Devices[i].LastUsedAt.Set(*d.LastUsedAt)
		}
	}
	out.EnabledAt.SetNull()
	if s.EnabledAt != nil {
		out.EnabledAt.Set(*s.EnabledAt)
	}
	return out
}

// GetMyTwoStep handles GET /v1/me/two-step.
func (h *HTTP) GetMyTwoStep(ctx context.Context, _ api.GetMyTwoStepRequestObject) (api.GetMyTwoStepResponseObject, error) {
	s, err := h.m.MyTwoStep(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetMyTwoStep200JSONResponse(statusToAPI(s)), nil
}

// StartMyTwoStep handles POST /v1/me/two-step/setup.
func (h *HTTP) StartMyTwoStep(ctx context.Context, _ api.StartMyTwoStepRequestObject) (api.StartMyTwoStepResponseObject, error) {
	s, err := h.m.StartMyTwoStep(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.StartMyTwoStep200JSONResponse{Secret: s.Secret, Uri: s.URI}, nil
}

// ConfirmMyTwoStep handles POST /v1/me/two-step/confirm.
func (h *HTTP) ConfirmMyTwoStep(ctx context.Context, req api.ConfirmMyTwoStepRequestObject) (api.ConfirmMyTwoStepResponseObject, error) {
	codes, err := h.m.ConfirmMyTwoStep(ctx, authz.MustFromContext(ctx), req.Body.Code)
	if err != nil {
		return nil, err
	}
	return api.ConfirmMyTwoStep200JSONResponse{RecoveryCodes: codes}, nil
}

// NewRecoveryCodes handles POST /v1/me/two-step/recovery-codes.
func (h *HTTP) NewRecoveryCodes(ctx context.Context, req api.NewRecoveryCodesRequestObject) (api.NewRecoveryCodesResponseObject, error) {
	codes, err := h.m.NewRecoveryCodes(ctx, authz.MustFromContext(ctx), req.Body.Code)
	if err != nil {
		return nil, err
	}
	return api.NewRecoveryCodes200JSONResponse{RecoveryCodes: codes}, nil
}

// DisableMyTwoStep handles POST /v1/me/two-step/disable.
func (h *HTTP) DisableMyTwoStep(ctx context.Context, req api.DisableMyTwoStepRequestObject) (api.DisableMyTwoStepResponseObject, error) {
	s, err := h.m.DisableMyTwoStep(ctx, authz.MustFromContext(ctx), req.Body.Password, req.Body.Code)
	if err != nil {
		return nil, err
	}
	return api.DisableMyTwoStep200JSONResponse(statusToAPI(s)), nil
}

// ResetTwoStep handles DELETE /v1/team/{userId}/two-step.
func (h *HTTP) ResetTwoStep(ctx context.Context, req api.ResetTwoStepRequestObject) (api.ResetTwoStepResponseObject, error) {
	if err := h.m.ResetTwoStep(ctx, authz.MustFromContext(ctx), req.UserId); err != nil {
		return nil, err
	}
	return api.ResetTwoStep204Response{}, nil
}

// SetTwoStepRequired handles PUT /v1/agency/two-step.
func (h *HTTP) SetTwoStepRequired(ctx context.Context, req api.SetTwoStepRequiredRequestObject) (api.SetTwoStepRequiredResponseObject, error) {
	forAdmins, err := h.m.SetTwoStepRequired(ctx, authz.MustFromContext(ctx), req.Body.Required, req.Body.RequiredForAdmins)
	if err != nil {
		return nil, err
	}
	// As saved: requiredForAdmins left out kept what it was.
	return api.SetTwoStepRequired200JSONResponse{Required: req.Body.Required, RequiredForAdmins: &forAdmins}, nil
}

// ForgetMyDevices handles DELETE /v1/me/two-step/devices.
func (h *HTTP) ForgetMyDevices(ctx context.Context, _ api.ForgetMyDevicesRequestObject) (api.ForgetMyDevicesResponseObject, error) {
	if err := h.m.ForgetMyDevices(ctx, authz.MustFromContext(ctx)); err != nil {
		return nil, err
	}
	return api.ForgetMyDevices204Response{}, nil
}

// ForgetMyDevice handles DELETE /v1/me/two-step/devices/{deviceId}.
func (h *HTTP) ForgetMyDevice(ctx context.Context, req api.ForgetMyDeviceRequestObject) (api.ForgetMyDeviceResponseObject, error) {
	if err := h.m.ForgetMyDevice(ctx, authz.MustFromContext(ctx), req.DeviceId); err != nil {
		return nil, err
	}
	return api.ForgetMyDevice204Response{}, nil
}

// SetTwoStepRemember handles PUT /v1/agency/two-step/remember.
func (h *HTTP) SetTwoStepRemember(ctx context.Context, req api.SetTwoStepRememberRequestObject) (api.SetTwoStepRememberResponseObject, error) {
	if err := h.m.SetTwoStepRemember(ctx, authz.MustFromContext(ctx), int(req.Body.MaxDays)); err != nil {
		return nil, err
	}
	return api.SetTwoStepRemember200JSONResponse{MaxDays: req.Body.MaxDays}, nil
}
