// The other side of a call from a sound device (1.166.0): a call in a desktop
// app (WhatsApp, Teams, Zoom) plays through the computer's speakers, and a
// recording device that carries what they play (Windows' Stereo Mix, VB-Audio
// Cable; BlackHole on a Mac) is recorded like a microphone. Chosen once on
// this computer (Record call › Call sound), it is offered beside Record call
// ("or with Stereo Mix"): chosen there, both sides are recorded with no share
// window. Record call itself always opens the share window: a device that
// carries nothing (Stereo Mix with earphones in) once recorded only the
// recruiter, without a word. With it gone, the share window opens instead.

const KEY = "hyplug.call.sound";

/** The device chosen on this computer: its id (as the browser gives it to HyPlug) and its name. */
export type CallSound = { id: string; label: string };

export function savedCallSound(): CallSound | null {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    if (v && typeof v === "object" && typeof (v as CallSound).id === "string" && typeof (v as CallSound).label === "string") return v as CallSound;
  } catch { /* only a convenience */ }
  return null;
}

/** Said on this page when the device chosen changes, so every call box knows (1.170.1). */
export const CALL_SOUND_EVENT = "hyplug:call-sound";

export function saveCallSound(s: CallSound | null) {
  try {
    if (s) window.localStorage.setItem(KEY, JSON.stringify(s));
    else window.localStorage.removeItem(KEY);
  } catch { /* only a convenience */ }
  window.dispatchEvent(new Event(CALL_SOUND_EVENT));
}

/** Names that are a computer's own sound (what it plays), not a microphone: offered first. */
export const LOOPBACK = /stereo mix|what u hear|wave out|loopback|vb-audio|cable output|voicemeeter|blackhole|soundflower|loopback audio/i;

/** The recording devices of this computer, those that carry its sound first; their names once the microphone is allowed. */
export async function soundInputs(): Promise<CallSound[]> {
  if (typeof (navigator.mediaDevices as MediaDevices | undefined)?.enumerateDevices !== "function") return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  const inputs = all.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications")
    .map((d) => ({ id: d.deviceId, label: d.label }));
  return [...inputs.filter((d) => LOOPBACK.test(d.label)), ...inputs.filter((d) => !LOOPBACK.test(d.label))];
}

/**
 * The chosen device's sound, for Record call: { stream } when it opened;
 * { missing } (its name) when it is chosen but not there now (unplugged,
 * turned off, or the browser no longer knows it), so the share window is
 * used and the recruiter told why; {} when none is chosen.
 */
export async function openCallSound(): Promise<{ stream?: MediaStream; missing?: string }> {
  const chosen = savedCallSound();
  if (!chosen) return {};
  // The id can change (the browser's data cleared): the same name still finds it.
  const now = await soundInputs().catch(() => [] as CallSound[]);
  const found = now.find((d) => d.id === chosen.id) ?? now.find((d) => d.label !== "" && d.label === chosen.label);
  if (!found) return { missing: chosen.label || "The call sound device" };
  if (found.id !== chosen.id) saveCallSound({ id: found.id, label: found.label });
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: { exact: found.id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    return { stream };
  } catch {
    return { missing: chosen.label || "The call sound device" };
  }
}

/** Said when the chosen device was not there and the share window opened instead. */
export const callSoundMissing = (name: string) =>
  `${name} was not found, so the share window opened instead. Check it under Call sound (beside Record call).`;

/** Which computer this is, for the setup steps shown first. */
export function isMac(): boolean {
  return /Mac/i.test(navigator.userAgent);
}
