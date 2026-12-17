import { type RefObject, useRef } from "react";

/**
 * Bola's ball (1.213.0): it sits in the top bar between the search and Outlook.
 * A double-click (a double tap on a phone, Enter or Space from the keyboard)
 * turns it into the chat and back. It glows while Bola is thinking.
 */
export function BolaBall({ open, thinking, onToggle, ballRef }: {
  open: boolean; thinking: boolean; onToggle: () => void; ballRef: RefObject<HTMLButtonElement | null>;
}) {
  const lastTap = useRef(0);
  const cls = ["bola-ball", open ? "open" : "", thinking ? "thinking" : ""].filter(Boolean).join(" ");
  return (
    <button ref={ballRef} type="button" className={cls} aria-label="Bola" aria-expanded={open} aria-controls="bola-chat"
      data-tip={open ? "Bola: double-click to make it a ball again" : "Bola: double-click to chat"}
      onDoubleClick={onToggle}
      onPointerUp={(e) => {
        if (e.pointerType !== "touch") return; // a mouse double-click is the dblclick event
        const now = e.timeStamp;
        if (now - lastTap.current < 350) { lastTap.current = 0; e.preventDefault(); onToggle(); } else lastTap.current = now;
      }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}>
      <span className="bola-shine" aria-hidden="true" />
    </button>
  );
}
