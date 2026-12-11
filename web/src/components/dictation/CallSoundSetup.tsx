// Record call › Call sound (1.166.0): which recording device carries the
// other side of a call on this computer (a call in the WhatsApp, Teams or
// Zoom app), so Record call records both sides with no share window; and
// how to turn one on, for Windows and for a Mac.
import { useEffect, useState } from "react";

import { CALL_SOUND_EVENT } from "./callSound";

import { type CallSound, isMac, saveCallSound, savedCallSound, soundInputs } from "./callSound";

const NONE = "";

function WindowsSteps() {
  return (
    <>
      <p className="muted">One setup for <b>earphones and speakers</b> alike (USB or Bluetooth earphones too): VB-Audio Cable. Stereo Mix
        hears only the computer&apos;s own speakers, never earphones.</p>
      <ol className="call-sound-steps">
        <li>Install the free <b>VB-Audio Cable</b> (vb-audio.com/Cable) and restart the computer.</li>
        <li>In <b>WhatsApp › Settings › Video &amp; voice</b>, set <b>Speakers</b> to <b>CABLE Input</b> (Teams and Zoom have the same setting).</li>
        <li>Open <b>Sound settings › More sound settings</b> › the <b>Recording</b> tab › <b>CABLE Output</b> › Properties › <b>Listen</b>: tick
          <b> Listen to this device</b> and pick <b>Default Playback Device</b>: you hear the call in your earphones when they are in,
          on the speakers when they are not, with nothing to change.</li>
        <li>Come back here, click <b>Find devices</b> and pick <b>CABLE Output</b>.</li>
      </ol>
      <p className="muted">Only ever on the computer&apos;s own speakers? Stereo Mix is enough: in the Recording tab, right-click, tick
        <b> Show Disabled Devices</b>, enable <b>Stereo Mix</b>, and pick it here.</p>
    </>
  );
}

function MacSteps() {
  return (
    <ol className="call-sound-steps">
      <li>Install the free <b>BlackHole 2ch</b> (existential.audio/blackhole).</li>
      <li>Open <b>Audio MIDI Setup</b>, click <b>+</b> › <b>Create Multi-Output Device</b>, tick <b>your earphones</b> (or speakers) and
        <b> BlackHole 2ch</b>; with AirPods or other Bluetooth earphones, tick <b>Drift Correction</b> beside BlackHole. Using both earphones and
        speakers? Make one Multi-Output Device for each, and choose the one you are using in Sound › Output.</li>
      <li>In <b>System Settings › Sound › Output</b>, choose that <b>Multi-Output Device</b> (you still hear the call in your earphones).</li>
      <li>Come back here, click <b>Find devices</b> and pick <b>BlackHole 2ch</b>.</li>
    </ol>
  );
}

/** The device chosen on this computer, shared by the link beside Record call and its panel. */
export function useCallSoundChoice(): [CallSound | null, (s: CallSound | null) => void] {
  const [chosen, setChosen] = useState<CallSound | null>(() => savedCallSound());
  // Chosen elsewhere on the page (beside another call box): known here too.
  useEffect(() => {
    const follow = () => { setChosen(savedCallSound()); };
    window.addEventListener(CALL_SOUND_EVENT, follow);
    return () => { window.removeEventListener(CALL_SOUND_EVENT, follow); };
  }, []);
  return [chosen, (s) => { saveCallSound(s); setChosen(s); }];
}

/** The Call sound link beside Record call: what is chosen, opening its panel. */
export function CallSoundLink({ chosen, open, onToggle }: { chosen: CallSound | null; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="link small record-call-sound" aria-expanded={open} onClick={onToggle}
      title={`The other side of a call in the WhatsApp, Teams or Zoom app, recorded with no share window${chosen?.label ? `: ${chosen.label}` : ""}`}>
      {/* "Stereo Mix (Realtek(R) Audio)" is shown as "Stereo Mix": the whole name is in the tip. */}
      Call sound: {chosen ? chosen.label.split(" (")[0] || "chosen" : "not set"}
    </button>
  );
}

/** The Call sound panel, under the Record call row. */
export function CallSoundPanel({ chosen, onChosen }: { chosen: CallSound | null; onChosen: (s: CallSound | null) => void }) {

  const [devices, setDevices] = useState<CallSound[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [other, setOther] = useState(false); // the other computer's steps shown
  const mac = isMac();

  const find = async () => {
    setProblem(null);
    try {
      // The devices' names come only once the microphone is allowed (asked once, as for Record call).
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const t of mic.getTracks()) t.stop();
      setDevices(await soundInputs());
    } catch {
      setProblem("Allow the microphone for HyPlug (the lock beside the address), then click Find devices again.");
    }
  };
  useEffect(() => { if (devices === null && chosen) void soundInputs().then(setDevices, () => undefined); }, [devices, chosen]);

  const pick = (id: string) => {
    const d = devices?.find((x) => x.id === id) ?? null;
    onChosen(id === NONE || !d ? null : d);
  };

  return (
        <div className="call-sound small" role="group" aria-label="Call sound">
          <p>
            For a call in the <b>WhatsApp, Teams or Zoom app</b>: pick the device that carries your computer&apos;s sound,
            and <b>Record call</b> records you and the other person at once, with no share window.
          </p>
          <div className="row">
            {devices && devices.length > 0 ? (
              <label className="field">The other person&apos;s sound
                <select value={chosen?.id ?? NONE} onChange={(e) => { pick(e.target.value); }}>
                  <option value={NONE}>None: ask with the share window each time</option>
                  {devices.map((d) => <option key={d.id} value={d.id}>{d.label || "A sound device"}</option>)}
                </select>
              </label>
            ) : devices ? <span className="muted">No sound device found: turn one on first (below).</span> : null}
            <button type="button" className="doc-btn" onClick={() => { void find(); }}>Find devices</button>
            {chosen && <button type="button" className="link" onClick={() => { pick(NONE); }}>Stop using it</button>}
          </div>
          {problem && <p className="warning" role="alert">{problem}</p>}
          <p className="muted">Pick a device that carries the computer&apos;s sound, never your microphone (it would be recorded twice).</p>
          <p><b>Turn one on ({mac ? "Mac" : "Windows"}):</b></p>
          {mac ? <MacSteps /> : <WindowsSteps />}
          <button type="button" className="link" aria-expanded={other} onClick={() => { setOther(!other); }}>
            {mac ? "On Windows instead" : "On a Mac instead"}
          </button>
          {other && (mac ? <WindowsSteps /> : <MacSteps />)}
        </div>
  );
}
