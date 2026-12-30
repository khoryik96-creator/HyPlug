// Paints Bola's ball in one of its looks. The browser allows few WebGL
// canvases, and HyPlug shows many balls (top bar, chat, beside answers), so
// one canvas out of sight draws them all, and each is copied to its own.
import { BALL_VERTEX, ballShader } from "./ballShader";
import { glOn, programsOf } from "./gl";
import { cannotDraw, type DrawnLook } from "./looks";

const MOST = 960; // dots across: the largest ball drawn, on the sharpest screen
const FINE_FROM = 150; // dots across: smaller ones have no room for the finest detail
const GONE_MS = 6000; // without the graphics chip for so long: the classic ball, until it is back

export type Mood = {
  /** Seconds on the ball's own clock. */ time: number;
  /** How lively, 0 to 1. */ voice: number;
  /** How wide it is on the page, px. */ px: number;
};
type Studio = { canvas: HTMLCanvasElement; gl: WebGLRenderingContext; program: ReturnType<typeof programsOf>; bound: WebGLProgram | null };
let studio: Studio | null | undefined;

function open(): Studio | null {
  const canvas = document.createElement("canvas");
  const gl = glOn(canvas);
  if (!gl) return null;
  const ready = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  };
  ready();
  const made: Studio = { canvas, gl, program: programsOf(gl), bound: null };
  // The computer took the graphics chip away (asleep, a driver updated): the balls keep their last picture until it is back.
  let gone = 0;
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gone = window.setTimeout(() => { cannotDraw(); }, GONE_MS); });
  canvas.addEventListener("webglcontextrestored", () => { clearTimeout(gone); made.program = programsOf(gl); made.bound = null; ready(); cannotDraw(false); });
  return made;
}

/** Whether this browser can draw the looks at all. */
export function canDraw(): boolean {
  if (studio === undefined) studio = open(); // tried once
  return studio !== null;
}

/** How much a ball of this width needs broader light to read: 1 for an icon, a little from the size everyone starts with (40), 0 for a large one. */
export const smallness = (px: number) => Math.min(1, Math.max(0, px < 40 ? 1 : 0.35 * (1 - (px - 48) / 72)));

/** Paints a ball over all of a canvas; false while its look is still being made ready. Throws when the browser cannot. */
export function paintBall(target: HTMLCanvasElement, look: DrawnLook, { time, voice, px }: Mood): boolean {
  if (!canDraw() || !studio) return false;
  const { gl, canvas } = studio, pen = target.getContext("2d");
  if (!pen || target.width === 0 || gl.isContextLost()) return false;
  // A small one is drawn larger and fitted, so its thin lines do not flicker.
  const side = Math.min(MOST, Math.round(target.width * (target.width < 110 ? 1.5 : 1)));
  const detail = side >= FINE_FROM ? 7 : 4;
  const program = studio.program(`${look} ${String(detail)}`, BALL_VERTEX, () => ballShader(look, detail));
  if (!program) return false;
  if (canvas.width < side) { canvas.width = side; canvas.height = side; }
  if (studio.bound !== program.id) {
    gl.useProgram(program.id); studio.bound = program.id;
    const a = gl.getAttribLocation(program.id, "a");
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  }
  gl.viewport(0, 0, side, side);
  gl.uniform2f(program.at("R"), side, side); gl.uniform1f(program.at("T"), time); gl.uniform1f(program.at("A"), voice); gl.uniform1f(program.at("S"), smallness(px));
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  pen.imageSmoothingQuality = "high";
  pen.clearRect(0, 0, target.width, target.height);
  pen.drawImage(canvas, 0, canvas.height - side, side, side, 0, 0, target.width, target.height);
  return true;
}
