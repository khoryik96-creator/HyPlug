// Draws the trail Bola's ball leaves (1.279.0): over the page, while there is
// any left of it, then it rests. One canvas for the thrown ball, the
// tutorials and the dance, as only one of them is under way at a time.
import type { Vec } from "../bolaThrow";
import { glOn, type Program, programsOf } from "./gl";
import type { DrawnLook } from "./looks";
import { type Bit, bitNow, burst, LIFE, ring, SHED, shed, type Spot, strip } from "./trail";
import { TRAIL_VERTEX, trailShader } from "./trailShader";

const MOST_BITS = 260; // at once: a long flight on a slow computer stays smooth
const MOST_DOTS = 4_200_000; // drawn: a 4K screen's trail is a little softer, not slower
const RING_MS = 760;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const;

type Board = { canvas: HTMLCanvasElement; gl: WebGLRenderingContext; program: ReturnType<typeof programsOf>; bound: WebGLProgram | null };
let board: Board | null | undefined;
let turn: symbol | null = null; // whose trail is on it: the last one to move

function open(): Board | null {
  const canvas = document.createElement("canvas");
  const gl = glOn(canvas);
  if (!gl) return null;
  const it: Board = { canvas, gl, program: programsOf(gl), bound: null };
  const ready = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  ready();
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); });
  canvas.addEventListener("webglcontextrestored", () => { it.program = programsOf(gl); it.bound = null; ready(); });
  return it;
}

export type Trail = {
  /** The browser makes it ready, before the first move; whether it is (or never will be, on this one). */ warm: () => boolean;
  /** The ball is here now: moved on from where it was, bounced here, or starting from here. */ to: (at: Vec, how?: "start" | "bounce", when?: number) => void;
  /** It presses something here: a ring opens and n things fly out; from the edge of a larger ball (from: its radius), no ring. */
  press: (at: Vec, n: number, from?: number) => void;
  stop: () => void;
};

/** The trail of a ball of radius r, drawn in an element that covers the page. */
export function trailIn(place: HTMLElement, look: DrawnLook, r: number): Trail {
  const own = Symbol("trail");
  let host = place, ways: Spot[][] = [], bits: Bit[] = [], rings: (Vec & { t: number })[] = [], frame = 0;
  let moved = false, soon = false;

  const made = (): { b: Board; program: Program } | null => {
    if (board === undefined) board = open(); // tried once
    if (!board || board.gl.isContextLost()) return null;
    try {
      const program = board.program(look, TRAIL_VERTEX, () => trailShader(look));
      return program && { b: board, program };
    } catch { board = null; return null; } // not on this browser: the ball flies without one
  };
  const put = ({ gl }: Board, program: Program, data: number[], small: boolean) => {
    if (data.length < 18) return;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.uniform1f(program.at("BITS"), small ? 1 : 0);
    gl.drawArrays(small ? gl.TRIANGLES : gl.TRIANGLE_STRIP, 0, data.length / 6);
  };
  const draw = (now: number) => {
    if (turn !== own) { ways = []; bits = []; rings = []; }
    const life = LIFE[look];
    ways = ways.map((w) => w.slice(Math.max(0, w.findIndex((_, i) => now - (w[i + 1]?.t ?? Infinity) <= life))))
      .filter((w, i) => i === ways.length - 1 || now - (w.at(-1)?.t ?? 0) < life);
    bits = bits.filter((x) => now - x.t < x.life); rings = rings.filter((x) => now - x.t < RING_MS);
    const left = bits.length > 0 || rings.length > 0 || ways.some((w) => w.length > 1 && now - (w.at(-1)?.t ?? 0) < life);
    if (left && !frame) frame = requestAnimationFrame(next);
    const got = made();
    if (!left) { // rests, holding nothing
      if (got && turn === own) { got.b.canvas.remove(); got.b.canvas.width = got.b.canvas.height = 1; }
      if (host !== place) host.remove();
      return;
    }
    if (!got) return; // still being made ready: what was left meanwhile shows when it is
    const { b, program } = got, { gl, canvas } = b;
    if (canvas.parentNode !== host) host.append(canvas);
    const w = window.innerWidth, h = window.innerHeight, dots = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MOST_DOTS / (w * h)));
    const wide = Math.round(w * dots), high = Math.round(h * dots);
    if (canvas.width !== wide || canvas.height !== high) { canvas.width = wide; canvas.height = high; }
    if (b.bound !== program.id) {
      gl.useProgram(program.id); b.bound = program.id;
      const at = gl.getAttribLocation(program.id, "at"), q = gl.getAttribLocation(program.id, "q");
      gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(q); gl.vertexAttribPointer(q, 4, gl.FLOAT, false, 24, 8);
    }
    gl.viewport(0, 0, wide, high); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(program.at("R"), w, h); gl.uniform1f(program.at("T"), (now / 1000) % 7200);
    for (const way of ways) if (way.length > 1) put(b, program, strip(look, way, now, r), false);
    for (const x of rings) put(b, program, ring(look, x, (now - x.t) / RING_MS, r), false);
    put(b, program, bits.flatMap((x) => {
      const at = bitNow(look, x, now);
      return at ? CORNERS.flatMap(([i, j]) => [at[0] + i * at[2], at[1] + j * at[2], i, j, at[3], at[4]]) : [];
    }), true);
  };
  const next = (now: number) => {
    frame = 0;
    if (moved) { moved = false; frame = requestAnimationFrame(next); } else draw(now); // moving: drawn as it moves
  };
  /** Drawn as soon as whoever moves the ball is done with this step: a frame later it would be behind the ball. */
  const wake = () => {
    turn = own;
    if (soon) return;
    soon = true;
    queueMicrotask(() => { soon = false; moved = true; draw(performance.now()); });
  };

  return {
    warm: () => made() !== null || board === null,
    to: (at, how, when = performance.now()) => {
      const way = ways.at(-1), before = way?.at(-1);
      if (!way || !before || how === "start") { ways.push([{ ...at, t: when, s: (before?.s ?? 0) % 5000 }]); return; }
      const far = Math.hypot(at.x - before.x, at.y - before.y), ms = Math.max(1, when - before.t), gap = SHED[look].gap * r;
      if (far < 0.8 && how !== "bounce") return;
      const v = { x: (at.x - before.x) / ms, y: (at.y - before.y) / ms };
      for (let k = Math.ceil(before.s / gap); k * gap < before.s + far; k++) {
        const f = (k * gap - before.s) / far;
        bits.push(shed(look, { x: before.x + (at.x - before.x) * f, y: before.y + (at.y - before.y) * f }, v, r, before.t + ms * f));
      }
      bits = bits.slice(-MOST_BITS);
      way.push({ ...at, t: when, s: before.s + far, ...(how === "bounce" ? { corner: true } : {}) });
      wake();
    },
    press: (at, n, from) => {
      const now = performance.now();
      if (from === undefined) rings.push({ ...at, t: now });
      bits = [...bits, ...burst(look, at, n, r, now, from)].slice(-MOST_BITS);
      wake();
    },
    // What is left of it fades over the page by itself: the tutorial is over the moment the ball is home.
    stop: () => {
      if (!frame || board?.canvas.parentNode !== place) { cancelAnimationFrame(frame); return; }
      host = document.body.appendChild(Object.assign(document.createElement("span"), { className: "bola-trail", ariaHidden: "true" }));
      host.append(board.canvas);
    },
  };
}
