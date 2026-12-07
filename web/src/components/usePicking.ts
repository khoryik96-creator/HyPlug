// Choosing candidates on a job's board, as in a file list: a click (or
// Ctrl/Cmd-click) chooses or unchooses one; Shift-click chooses everyone from
// the last one clicked to this one, in the order shown (1.140.3).
import { useRef, useState } from "react";

import type { Application } from "../api/client";

/** Everyone from `from` (the last one clicked) to `to` in `shown`; from the top when `from` is not there. */
export function run(shown: Application[], from: string | null, to: Application): Application[] {
  const end = shown.findIndex((a) => a.id === to.id);
  if (end < 0) return [to];
  const found = from === null ? -1 : shown.findIndex((a) => a.id === from);
  const start = found < 0 ? 0 : found;
  return shown.slice(Math.min(start, end), Math.max(start, end) + 1);
}

export function usePicking() {
  const [picked, setPicked] = useState<string[]>([]);
  const last = useRef<string | null>(null); // the last one clicked: where a Shift-click's run starts
  const setSelected = (selected: Application[], on: boolean) => {
    const ids = new Set(selected.map((a) => a.id));
    setPicked((before) => on ? [...new Set([...before, ...ids])] : before.filter((id) => !ids.has(id)));
  };
  const pick = (a: Application, on: boolean) => {
    last.current = a.id;
    setPicked((cur) => (on ? [...cur, a.id] : cur.filter((id) => id !== a.id)));
  };
  /** Shift-click on a: everyone from the last one clicked to a, as `shown` orders them. */
  const pickRun = (a: Application, shown: Application[]) => {
    setSelected(run(shown, last.current, a), true);
    last.current = a.id;
  };
  return { picked, setPicked, setSelected, pick, pickRun };
}
