// Remembered browsers (two-step sign-in): those that skip the code at your
// sign-ins, under Your account; and, for owners, the longest a browser may be
// remembered at the company.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, ApiError, type Schemas, unwrap } from "../api/client";
import { deviceIds, dropDeviceTokens } from "../rememberedDevices";
import { ErrorMessage } from "./ErrorMessage";
import { shortWhen } from "./when";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Your account › Two-step sign-in › the browsers remembered for you, each to forget (or all). */
export function RememberedBrowsers({ devices, statusKey }: { devices: Schemas["RememberedDevice"][]; statusKey: readonly unknown[] }) {
  const cache = useQueryClient();
  const here = deviceIds();
  const forget = useMutation({
    mutationFn: async (id: string | null) => {
      if (!id) { unwrap(await api.DELETE("/v1/me/two-step/devices")); return; }
      try {
        unwrap(await api.DELETE("/v1/me/two-step/devices/{deviceId}", { params: { path: { deviceId: id } } }));
      } catch (err) {
        // Gone already (forgotten in another tab, by the company's limit, or a reset): forgotten all the same.
        if (!(err instanceof ApiError && err.code === "NOT_FOUND")) throw err;
      }
    },
    onSuccess: async (_, id) => {
      dropDeviceTokens(id ? [id] : devices.map((d) => d.id));
      await cache.invalidateQueries({ queryKey: statusKey });
    },
  });
  return (
    <div className="remembered-browsers">
      <h4>Remembered browsers</h4>
      <p className="muted small">Only your password is asked on these until the date shown.</p>
      <ul className="plain">
        {devices.map((d) => (
          <li key={d.id} className="row">
            <span>
              <strong>{d.label}</strong>{here.includes(d.id) && <> <span className="badge accepted">This browser</span></>}
              <span className="muted small"> remembered {shortWhen(d.createdAt)}, until {day(d.expiresAt)}{d.lastUsedAt ? `, last used ${shortWhen(d.lastUsedAt)}` : ""}</span>
            </span>
            <button type="button" className="link" disabled={forget.isPending} aria-label={`Forget ${d.label}`} onClick={() => { forget.mutate(d.id); }}>Forget</button>
          </li>
        ))}
      </ul>
      {devices.length > 1 && <button type="button" className="link danger" disabled={forget.isPending} onClick={() => { forget.mutate(null); }}>Forget all</button>}
      <ErrorMessage error={forget.error} />
    </div>
  );
}

type Limit = Schemas["TwoStepRemember"]["maxDays"];

/** Roles and access › the longest anyone may have a browser remembered after the code (owners). */
export function RememberLimit({ value, statusKey }: { value: number; statusKey: readonly unknown[] }) {
  const cache = useQueryClient();
  const set = useMutation({
    mutationFn: async (maxDays: Limit) => unwrap(await api.PUT("/v1/agency/two-step/remember", { body: { maxDays } })),
    onSuccess: async () => { await cache.invalidateQueries({ queryKey: statusKey }); },
  });
  return (
    <>
      <label className="field remember-limit">Remember a browser after the code for at most
        <select value={value} disabled={set.isPending} onChange={(e) => {
          const next = Number(e.target.value) as Limit;
          if (next !== 0 || window.confirm("Never remember browsers? Every browser remembered at your company is forgotten: the code is asked at each sign-in.")) set.mutate(next);
        }}>
          <option value={0}>Never: ask for the code every time</option>
          <option value={30}>30 days</option>
          <option value={60}>60 days</option>
          <option value={90}>90 days</option>
        </select>
      </label>
      <p className="muted small">Each person chooses at sign-in whether to remember their browser. A shorter limit also shortens those remembered already.</p>
      <ErrorMessage error={set.error} />
    </>
  );
}
