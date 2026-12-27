import { type PointerEvent as ReactPointerEvent, type RefObject, useRef } from "react";

import type { Vec } from "./bolaThrow";
import { BolaFace } from "./look/BolaFace";
import type { DropProps } from "./useBolaDrop";

/**
 * Bola's ball (1.213.0): it sits in the top bar between the search and Outlook.
 * A double-click (a double tap on a phone, Enter or Space from the keyboard)
 * turns it into the chat and back. It glows while Bola is thinking. It can be
 * dragged out and thrown (1.221.0): `at` is where it floats then (null: home
 * in the top bar), and a drag is never a double-click. A record can be dropped
 * on it (1.225.0): it grows while one is dragged (dropReady) and lights up
 * while one is above it (dropOver). A dot on it says something new needs the
 * recruiter (nudging, 1.233.0). What is inside it is the look the person
 * chose in Settings (BolaFace, 1.279.0).
 */
export function BolaBall({ open, thinking, nudging = false, onToggle, ballRef, at = null, onPress, onNear, dragged = () => false, drop, dropOver = false, dropReady = false, away = false }: {
  open: boolean; thinking: boolean; nudging?: boolean; onToggle: () => void; ballRef: RefObject<HTMLButtonElement | null>;
  at?: Vec | null; onPress?: (e: ReactPointerEvent<HTMLButtonElement>) => void; dragged?: (now: number) => boolean;
  /** The pointer came over it: its trail is made ready (1.279.0). */ onNear?: () => void;
  drop?: DropProps; dropOver?: boolean; dropReady?: boolean;
  /** Out showing how to do something (1.266.0): its place is kept, empty. */ away?: boolean;
}) {
  const lastTap = useRef(0);
  const tapToggled = useRef(-1e9); // when a double tap last toggled it
  const cls = ["bola-ball", open ? "open" : "", thinking ? "thinking" : "", at ? "floating" : "",
    dropReady ? "drop-ready" : "", dropOver ? "drop-over" : "", away ? "away" : ""].filter(Boolean).join(" ");
  const tip = open ? "Bola: double-click to make it a ball again" : "Bola: double-click to chat, drag to throw, or drop a candidate, CV or job on it";
  return (
    <button ref={ballRef} type="button" className={cls} aria-label="Bola" aria-expanded={open} aria-controls="bola-chat"
      data-tip={at ? `${tip}${open ? "" : " (drop it on the top bar to put it back)"}` : tip}
      style={at ? { left: at.x, top: at.y } : undefined} {...drop}
      onPointerDown={onPress} onPointerEnter={onNear}
      onDoubleClick={(e) => {
        // A phone browser may follow the double tap with its own dblclick: that one is already done.
        if (e.timeStamp - tapToggled.current < 600 || dragged(e.timeStamp)) return;
        onToggle();
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== "touch") return; // a mouse double-click is the dblclick event
        if (dragged(e.timeStamp)) { lastTap.current = 0; return; } // a throw is no tap
        const now = e.timeStamp;
        if (now - lastTap.current < 350) { lastTap.current = 0; tapToggled.current = now; e.preventDefault(); onToggle(); } else lastTap.current = now;
      }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) onToggle(); } }}>
      <BolaFace thinking={thinking} />
      {nudging && <span className="bola-nudge-dot" aria-hidden="true" />}
    </button>
  );
}

/** The orb alone (1.213.0): in the chat's header ("m") and beside each answer ("s"). */
export function BolaOrb({ size, thinking = false }: { size: "s" | "m"; thinking?: boolean }) {
  return <span className={`bola-orb ${size}${thinking ? " thinking" : ""}`} aria-hidden="true"><BolaFace thinking={thinking} /></span>;
}
