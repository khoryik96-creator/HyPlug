import { useEffect, useRef } from "react";

import { ErrorMessage } from "../../ErrorMessage";
import { calm } from "../guide/overPage";
import { BolaFace } from "./BolaFace";
import { BolaSizePicker } from "./BolaSizePicker";
import { askFlyby, type BolaLook, LOOKS, useShownLook } from "./looks";
import { canDraw } from "./painter";
import { useBolaLook } from "./useOwnBola";
import "../bolaLook.css";
import "./picker.css";

/**
 * Settings › Bola: how Bola's ball and its trail look (1.279.0). For the
 * person signed in alone: saved as soon as one is picked, with their own
 * settings, and nobody else's Bola changes. The ball then flies once round the
 * page to show its trail (not with reduced motion asked for).
 */
export function BolaLookPicker() {
  const { look, choose, saved, error } = useBolaLook();
  const picked = useRef(false);
  useEffect(() => { if (picked.current && look) { picked.current = false; askFlyby(); } }, [look]);
  const now = LOOKS.find((l) => l.id === look);
  const able = useShownLook("lights") === "lights" && canDraw();
  const pick = (id: BolaLook) => { picked.current = true; choose(id); };
  return (
    <section className="panel bola-looks" aria-labelledby="bola-looks-title">
      <div className="bola-looks-stage"><span className="bola-orb" aria-hidden="true">{look && <BolaFace look={look} />}</span></div>
      <div className="bola-looks-side">
        <h3 id="bola-looks-title">How Bola looks</h3>
        <p className="muted">Pick the ball you like. Its trail changes with it, when you throw the ball or it shows you how to do something.
          This is only for you: nobody else&apos;s Bola changes.</p>
        <div className="bola-looks-list" role="radiogroup" aria-labelledby="bola-looks-title">
          {LOOKS.map((l) => (
            <label key={l.id} className={`bola-looks-one${l.id === look ? " on" : ""}`}>
              <input type="radio" name="bola-look" checked={l.id === look} onChange={() => { pick(l.id); }} />
              <span className="bola-orb" aria-hidden="true"><BolaFace look={l.id} /></span>
              <span>{l.name}</span>
            </label>
          ))}
        </div>
        <p className="bola-looks-what" role="status">{now?.what}{saved && !error && " Saved."}</p>
        <ErrorMessage error={error} />
        {!able && <p className="muted">This browser cannot draw the moving looks, so here Bola stays the Classic ball. Your choice shows wherever it can.</p>}
        <BolaSizePicker />
        {!calm() && <button type="button" className="secondary small" onClick={askFlyby}>Fly round the page</button>}
      </div>
    </section>
  );
}
