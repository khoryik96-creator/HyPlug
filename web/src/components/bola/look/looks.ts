// The looks of Bola's ball (1.279.0). Each person picks their own in
// Settings › Bola, kept with their own settings, so it changes nothing for
// anyone else. The ball, the little orbs in the chat and the trail Bola
// leaves behind all follow it.
import { useSyncExternalStore } from "react";

import type { Schemas } from "../../../api/client";

export type BolaLook = Schemas["BolaLook"];
/** The looks drawn by the graphics chip (ballShader.ts); classic is the ball of coloured CSS Bola had from the start. */
export type DrawnLook = Exclude<BolaLook, "classic">;

/** Everyone's until they pick one. */
export const START_LOOK: BolaLook = "lights";

export const LOOKS: readonly { id: BolaLook; name: string; what: string }[] = [
  { id: "lights", name: "Northern lights", what: "An aurora dances over a tiny dark horizon. Its trail: a curtain of light with stars." },
  { id: "silk", name: "Silk light", what: "Ribbons of light fold inside dark glass. Its trail: silk that twists and fades." },
  { id: "liquid", name: "Liquid colour", what: "Colours swirl like ink in water. Its trail: liquid colour that melts into drops." },
  { id: "pearl", name: "Pearl", what: "A soft pearl with rainbow light on its skin. Its trail: soap bubbles that float up and pop." },
  { id: "classic", name: "Classic", what: "The ball Bola had from the start. It sparkles when it shows you how to do something." },
];

// What is shown now, told by Bola (the one place that reads the person's settings) to every ball on the page.
let chosen: BolaLook | undefined;
let unable = false; // this browser could not draw them
const listeners = new Set<() => void>();
const tell = () => { listeners.forEach((l) => { l(); }); };
const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The person's look, undefined while it is not known yet (or they have left). */
export function showLook(look: BolaLook | undefined) {
  if (look === chosen) return;
  chosen = look;
  if (look) document.documentElement.dataset.bolaLook = look; else delete document.documentElement.dataset.bolaLook;
  tell();
}

/** This browser cannot draw the looks after all: every ball is the classic one, until it can again (false). */
export function cannotDraw(is = true) { if (is !== unable) { unable = is; tell(); } }

/** The look to show (only: that one, whatever the person chose); undefined: not known yet. */
export const useShownLook = (only?: BolaLook): BolaLook | undefined => useSyncExternalStore(listen, () => (unable ? "classic" : only ?? chosen));

// "Show me": the ball flies once round the page with its trail (BolaFlyby.tsx).
const watchers = new Set<() => void>();
export const askFlyby = () => { watchers.forEach((w) => { w(); }); };
export const onFlyby = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
