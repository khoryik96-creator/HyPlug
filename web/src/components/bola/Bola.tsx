import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { Permission } from "../../api/client";
import { BolaBall } from "./BolaBall";
import { BolaChat, useBolaChat } from "./BolaChat";
import { type BolaSide, saveSide, savedSide } from "./bolaSide";
import "./bolaLook.css";

/**
 * Bola (1.213.0), the upgrade of Owl: a ball fixed in the top bar between the
 * search and Outlook; a double-click turns it into a chat docked at the bottom
 * left or bottom right (the side is switched in the chat and remembered), and
 * back. The chat folds down to a small bar at the bottom (1.214.0), as
 * LinkedIn's does, and opens up again from it. Only for those who may use the
 * AI assistant.
 */
export function Bola({ permissions }: { permissions: Permission[] }) {
  const allowed = permissions.includes("assistant:use");
  const [open, setOpen] = useState(false);
  const [min, setMin] = useState(false); // 1.214.0: the chat folded to a small bar at the bottom
  const [side, setSide] = useState<BolaSide>(savedSide);
  const ball = useRef<HTMLButtonElement>(null);
  const chat = useBolaChat(allowed && open);
  if (!allowed) return null;
  const thinking = chat.data?.some((a) => a.status === "queued") ?? false;
  const close = () => { setOpen(false); setMin(false); requestAnimationFrame(() => { ball.current?.focus(); }); };
  return (
    <>
      <BolaBall open={open} thinking={thinking} ballRef={ball} onToggle={() => { if (open && !min) close(); else { setOpen(true); setMin(false); } }} />
      {open && createPortal(
        <BolaChat side={side} permissions={permissions} minimised={min} onMinimise={setMin} onClose={close} onSide={(s) => { setSide(s); saveSide(s); }} />,
        document.body,
      )}
    </>
  );
}
