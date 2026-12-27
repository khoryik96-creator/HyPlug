import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import type { Permission } from "../../api/client";
import { BolaBall } from "./BolaBall";
import { BolaChat, useBolaChat } from "./BolaChat";
import { type DropAsk, MANY_NOTE } from "./bolaDrop";
import { BolaNudgeBubble } from "./BolaNudges";
import { type BolaSide, saveSide, savedSide } from "./bolaSide";
import { ballSize, onSize, showSize } from "./bolaSize";
import { sideOf } from "./bolaThrow";
import { useBolaThrow } from "./useBolaThrow";
import { type DropTake, useBolaDrop, useRecordDragging } from "./useBolaDrop";
import { useBolaNudges } from "./useBolaNudges";
import { BolaDance } from "./dance/BolaDance";
import { BolaGuide } from "./guide/BolaGuide";
import type { Tour } from "./guide/guideTypes";
import { calm } from "./guide/overPage";
import { BolaFlyby } from "./look/BolaFlyby";
import { BolaTrail } from "./look/BolaTrail";
import { onFlyby, showLook, useShownLook } from "./look/looks";
import type { Trail } from "./look/trailSky";
import { useBolaLook, useBolaSize } from "./look/useOwnBola";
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
 * may use the AI assistant. A client's benefits pasted or typed into the
 * chat, or a file dropped on it (1.249.0), are read into the company's
 * Benefits form for the recruiter to review and save, once they say yes and
 * for which company (1.256.0). Asked how to do something (1.266.0), the ball
 * flies out over the page and shows it, step by step, the chat folded meanwhile.
 * Asked to dance (1.268.0), it does so in the middle of the page, as a disco ball.
 * The ball looks the way and is as large as each person chose in Settings
 * (1.279.0, 1.282.0, look/), and leaves that look's trail when it is thrown or flies.
 */
export function Bola({ permissions }: { permissions: Permission[] }) {
  const allowed = permissions.includes("assistant:use");
  const [open, setOpen] = useState(false);
  const [min, setMin] = useState(false); // 1.214.0: the chat folded to a small bar at the bottom
  const [side, setSide] = useState<BolaSide>(savedSide);
  const ball = useRef<HTMLButtonElement>(null);
  const client = useQueryClient();
  const chat = useBolaChat(allowed && open);
  const { look } = useBolaLook(allowed);
  useEffect(() => { showLook(look); }, [look]); // every ball on the page follows it
  const { size } = useBolaSize(allowed);
  useEffect(() => { showSize(size); }, [size]);
  const across = useSyncExternalStore(onSize, ballSize);
  useEffect(() => () => { showLook(undefined); showSize(undefined); }, []); // the next person to sign in here has their own
  const shownLook = useShownLook();
  const trail = useRef<Trail>(null);
  const { at, press, dragged, moving } = useBolaThrow((p) => {
    if (!p) return;
    const s = sideOf(p, { w: window.innerWidth, h: window.innerHeight }); // the chat opens on the ball's side
    setSide(s); saveSide(s);
  }, (middle, how, when) => { if (!calm()) trail.current?.to(middle, how, when); });
  // 1.225.0: the records dropped, asked in turn (1.241.0: at most 3 waiting), or why one was refused (last).
  const [queue, setQueue] = useState<DropAsk[]>([]);
  const drops = useRef(0);
  const [fileDrop, setFileDrop] = useState<{ nonce: number; file: File } | null>(null);
  const take: DropTake = {
    onRecord: (rec) => {
      setOpen(true); setMin(false);
      setQueue((q) => {
        const recs = q.filter((d) => "rec" in d);
        return recs.length >= 3 ? [...recs, { nonce: ++drops.current, note: MANY_NOTE }] : [...recs, { nonce: ++drops.current, rec }];
      });
    },
    onRefused: (note) => { setOpen(true); setMin(false); setQueue((q) => [...q.filter((d) => "rec" in d), { nonce: ++drops.current, note }]); },
    // 1.249.0: a file dropped on Bola, a client's benefits to read (1.256.0: from any page; Bola asks first).
    onFile: permissions.includes("companies:read") ? (file) => { setOpen(true); setMin(false); setFileDrop({ nonce: ++drops.current, file }); } : undefined,
  };
  const head = queue[0] ?? null;
  const last = queue.at(-1);
  const waitingNote = last && last !== head && "note" in last ? last.note : null; // shown at once, behind drops still to ask
  const onBall = useBolaDrop(take);
  const dragging = useRecordDragging();
  const nudge = useBolaNudges(permissions, allowed);
  const reading = open && !min;
  const { markSeen, unseen } = nudge;
  useEffect(() => { if (reading && unseen > 0) markSeen(); }, [reading, unseen, markSeen]); // the chat open shows them
  // The bubble shows for unseen nudges it has not gone by itself for: a row leaving, the list's order or a throw does not bring it back.
  const [quiet, setQuiet] = useState<string[]>([]);
  const news = nudge.fresh.filter((k) => !quiet.includes(k));
  // 1.266.0: a tutorial the ball flies through, or its dance (tour null), or once round the page to show its look
  // (1.279.0, asked for in Settings); each its own, so asking again starts over.
  const [show, setShow] = useState<{ tour: Tour | null | "flyby"; nonce: number } | null>(null);
  const shows = useRef(0);
  const flyOut = (tour: Tour | null) => { setMin(true); setShow({ tour, nonce: ++shows.current }); };
  useEffect(() => onFlyby(() => { setShow({ tour: "flyby", nonce: ++shows.current }); }), []);
  if (!allowed) return null;
  const thinking = chat.data?.some((a) => a.status === "queued") ?? false;
  const close = () => { setOpen(false); setMin(false); setQueue([]); setFileDrop(null); requestAnimationFrame(() => { ball.current?.focus(); }); };
  return (
    <>
      {/* thrown, it floats above the page; resting while the chat is open, the chat stands in for it */}
      {!(at && open && !min && !moving) && ((b) => (at ? createPortal(b, document.body) : b))(
        <BolaBall open={open} thinking={thinking} nudging={nudge.unseen > 0 && !reading} ballRef={ball} at={at} dragged={dragged} away={show !== null}
          drop={moving ? undefined : onBall.props} dropOver={onBall.over && !moving} dropReady={dragging && !moving}
          onNear={() => { trail.current?.warm(); }} onPress={(e) => { press(e, e.currentTarget); }}
          onToggle={() => { if (open && !min) close(); else { setOpen(true); setMin(false); } }} />,
      )}
      {shownLook && shownLook !== "classic" && createPortal(<BolaTrail look={shownLook} r={across / 2} trailRef={trail} />, document.body)}
      {news.length > 0 && !open && !moving && !show && (
        <BolaNudgeBubble key={news.join(" ")} nudges={nudge.nudges} ballRef={ball} ballAt={at}
          onShow={() => { setOpen(true); setMin(false); }} onDismiss={nudge.markSeen}
          onGone={() => { setQuiet((q) => [...q, ...news]); }} />
      )}
      {open && createPortal(
        <BolaChat side={side} permissions={permissions} minimised={min} onMinimise={setMin} onClose={close}
          onSide={(s) => { setSide(s); saveSide(s); }} dropped={head} dropNote={waitingNote} onDropDone={() => { setQueue((q) => q.slice(1)); }} take={take} nudges={nudge.nudges} zone={nudge.zone} droppedFile={fileDrop}
          onFileDone={() => { setFileDrop(null); }} onShow={flyOut} onDance={() => { flyOut(null); }} />,
        document.body,
      )}
      {show && !show.tour && <BolaDance key={show.nonce} onEnd={(watched) => { setShow(null); if (watched) setMin(false); }} />}
      {show?.tour === "flyby" && <BolaFlyby key={show.nonce} onEnd={() => { setShow(null); }} />}
      {show?.tour && show.tour !== "flyby" && <BolaGuide key={show.nonce} tour={show.tour} onEnd={() => { setShow(null); }}
        loading={() => client.isFetching({ predicate: (q) => q.state.data === undefined }) > 0} />}
    </>
  );
}
