// The graphics chip (WebGL) for Bola's looks. Making a program ready can take
// a second on some computers, so it is never waited for: the page goes on, and
// it is asked for again at the next frame.
const COMPLETION_STATUS_KHR = 0x91b1;
const LIKELY_READY_MS = 1200; // for a browser that cannot say: asked earlier, it would hold up the page

export type Program = {
  id: WebGLProgram;
  /** Where a value the program takes goes. */ at: (name: string) => WebGLUniformLocation | null;
};
type Making = { id: WebGLProgram; began: number; ready?: Program };

/** WebGL on a canvas, null when this browser has none. */
export function glOn(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
  if (typeof WebGLRenderingContext === "undefined") return null;
  return canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
}

/** The programs of one canvas, each made once: null while one is being made ready. Throws when the browser cannot. */
export function programsOf(gl: WebGLRenderingContext) {
  const all = new Map<string, Making>();
  const beside = gl.getExtension("KHR_parallel_shader_compile") !== null;
  const start = (vertex: string, fragment: string): Making => {
    const id = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(kind);
      if (!shader) continue; // the graphics chip was lost: nothing is drawn until it is back
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(id, shader);
    }
    gl.linkProgram(id);
    return { id, began: performance.now() };
  };
  return (name: string, vertex: string, fragment: () => string): Program | null => {
    const one = all.get(name);
    if (!one) { all.set(name, start(vertex, fragment())); return null; }
    if (one.ready) return one.ready;
    const { id } = one;
    if (gl.isContextLost() || !(beside ? gl.getProgramParameter(id, COMPLETION_STATUS_KHR) : performance.now() - one.began > LIKELY_READY_MS)) return null;
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(`Bola's look ${name}: ${gl.getProgramInfoLog(id) ?? ""}`);
    const places = new Map<string, WebGLUniformLocation | null>();
    one.ready = { id, at: (n) => { if (!places.has(n)) places.set(n, gl.getUniformLocation(id, n)); return places.get(n) ?? null; } };
    return one.ready;
  };
}
