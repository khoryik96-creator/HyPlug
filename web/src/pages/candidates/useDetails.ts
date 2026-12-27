import { useState } from "react";

// Kept on this device (a convenience only).
const KEY = "hiringplug.candidates.cvDetails";

/** Whether what is known of someone is shown beside their CV, and how to flip it. */
export function useDetails(): [boolean, () => void] {
  const [on, setOn] = useState(() => { try { return window.localStorage.getItem(KEY) !== "off"; } catch { return true; } });
  return [on, () => {
    setOn(!on);
    try { window.localStorage.setItem(KEY, on ? "off" : "on"); } catch { /* only a convenience */ }
  }];
}
