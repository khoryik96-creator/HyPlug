import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { Permission } from "../../api/client";
import { BolaBall } from "./BolaBall";
import { BolaChat, useBolaChat } from "./BolaChat";
import type { DropAsk } from "./bolaDrop";
import { BolaNudgeBubble } from "./BolaNudges";
import { type BolaSide, saveSide, savedSide } from "./bolaSide";
import { sideOf } from "./bolaThrow";
import { useBolaThrow } from "./useBolaThrow";
import { type DropTake, useBolaDrop, useRecordDragging } from "./useBolaDrop";
import { useBolaNudges } from "./useBolaNudges";
import "./bolaLook.css";

/**
 * Bola (1.213.0), the upgrade of Owl: a ball fixed in the top bar between the
 * search and Outlook; a double-click turns it into a chat docked at the bottom
 * left or bottom right (the side is switched in the chat and remembered), and
 * back. The chat folds down to a small bar at the bottom (1.214.0), as
 * LinkedIn's does, and opens up again from it. The ball can be dragged out
 * of the bar and thrown (1.221.0): it rests where it lands, the chat docks on
 * that side (standing in for the ball until it closes or folds down), and
 * dropped on the top bar it goes home. A record dragged onto the ball or the
 * open chat (1.225.0) opens the chat and asks about it. It nudges (1.233.0)
 * when something on the recruiter's Today list needs them: a dot on the ball,
 * a bubble under it, and the rows at the end of the chat. Only for those who
 * may use the AI assistant.
 */
export function Bola({ permissions }: { permissions: Permission[] }) {
  const allowed = permissions.includes("assistant:use");
  const [open, setOpen] = useState(false);
  const [min, setMin] = useState(false); // 1.214.0: the chat folded to a small bar at the bottom
  const [side, setSide] = useState<BolaSide>(savedSide);
  const ball = useRef<HTMLButtonElement>(null);
  const chat = useBolaChat(allowed && open);
  const { at, press, dragged, moving } = useBolaThrow((p) => {
    if (!p) return;
    const s = sideOf(p, { w: window.innerWidth, h: window.innerHeight }); // the chat opens on the ball's side
    setSide(s); saveSide(s);
  });
  const [drop, setDrop] = useState<DropAsk | null>(null); // 1.225.0: the record last dropped, or why it was refused
  const drops = useRef(0);
  const take: DropTake = {
    onRecord: (rec) => { setOpen(true); setMin(false); setDrop({ nonce: ++drops.current, rec }); },
    onRefused: (note) => { setOpen(true); setMin(false); setDrop({ nonce: ++drops.current, note }); },
  };
  const onBall = useBolaDrop(take);
  const dragging = useRecordDragging();
  const nudge = useBolaNudges(permissions, allowed);
  const reading = open && !min;
  const { markSeen, unseen } = nudge;
  useEffect(() => { if (reading && unseen > 0) markSeen(); }, [reading, unseen, markSeen]); // the chat open shows them
  // The bubble shows for unseen nudges it has not gone by itself for: a row leaving, the list's order or a throw does not bring it back.
  const [quiet, setQuiet] = useState<string[]>([]);
  const news = nudge.fresh.filter((k) => !quiet.includes(k));
  if (!allowed) return null;
  const thinking = chat.data?.some((a) => a.status === "queued") ?? false;
  const close = () => { setOpen(false); setMin(false); setDrop(null); requestAnimationFrame(() => { ball.current?.focus(); }); };
  return (
    <>
      {/* thrown, it floats above the page; resting while the chat is open, the chat stands in for it */}
      {!(at && open && !min && !moving) && ((b) => (at ? createPortal(b, document.body) : b))(
        <BolaBall open={open} thinking={thinking} nudging={nudge.unseen > 0 && !reading} ballRef={ball} at={at} dragged={dragged}
          drop={moving ? undefined : onBall.props} dropOver={onBall.over && !moving} dropReady={dragging && !moving}
          onPress={(e) => { press(e, e.currentTarget); }}
          onToggle={() => { if (open && !min) close(); else { setOpen(true); setMin(false); } }} />,
      )}
      {news.length > 0 && !open && !moving && (
        <BolaNudgeBubble key={news.join(" ")} nudges={nudge.nudges} ballRef={ball} ballAt={at}
          onShow={() => { setOpen(true); setMin(false); }} onDismiss={nudge.markSeen}
          onGone={() => { setQuiet((q) => [...q, ...news]); }} />
      )}
      {open && createPortal(
        <BolaChat side={side} permissions={permissions} minimised={min} onMinimise={setMin} onClose={close}
          onSide={(s) => { setSide(s); saveSide(s); }} dropped={drop} take={take} nudges={nudge.nudges} zone={nudge.zone} />,
        document.body,
      )}
    </>
  );
}
