// What is inside Bola's ball, one small program for the graphics chip per
// look (GLSL). p: the place on the ball, -1 to 1; z: how far it bulges there,
// 1 in the middle; T: seconds; A: how lively, 0 to 1; S: 1 for a ball of icon
// size, whose light is drawn broader so it still reads; DETAIL: how fine.
// The light inside pulses, as if the ball breathed: it surges from the middle
// outwards and sinks back (pulse(): 1 at its height, 0 at rest).
import type { DrawnLook } from "./looks";

/** Noise and colours the balls and their trails share. */
export const SHARED = `precision highp float;
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float clouds(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < DETAIL; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; }
  return s;
}
vec3 thread(int k) {
  if (k == 0) return vec3(.12, .86, 1.); if (k == 1) return vec3(1., .22, .68); if (k == 2) return vec3(.30, .40, 1.);
  if (k == 3) return vec3(.66, .32, 1.); if (k == 4) return vec3(1., .52, .34); return vec3(.20, 1., .78);
}
`;

/** Up quickly, down slowly, every 2.4 seconds (faster while Bola thinks, as its whole clock is). */
const PULSE = `
float pulse(vec2 p) { float t = T * 2.6 - length(p) * 1.9; return .5 + .5 * sin(t + .5 * sin(t)); }
`;

/** Silk light: sheets folded through each other, woven of fine threads, white where they cross. */
const SILK = `
vec3 inside(vec2 p, float z) {
  vec2 q = p * (1.10 - .26 * z) * mix(1., .80, S);
  vec3 c = mix(vec3(.03, .02, .15), vec3(.08, .045, .32), z); c = mix(c, vec3(.17, .06, .46), S * .8);
  c += vec3(.02, .18, .42) * exp(-dot(q - vec2(.30, -.35), q - vec2(.30, -.35)) * 3.) + vec3(.42, .03, .34) * exp(-dot(q + vec2(.35, -.30), q + vec2(.35, -.30)) * 3.);
  float sum = 0., beat = pulse(p);
  for (int k = 0; k < 6; k++) {
    float f = float(k);
    vec2 u = turn(f * 1.047 + .35 + T * (.13 + .03 * f) * (mod(f, 2.) < .5 ? 1. : -1.)) * q;
    float w = (.24 + .26 * beat + .40 * A) * sin(u.x * 1.9 + T * .8 + f * 1.7) + .12 * sin(u.x * 4.1 - T * .55 + f * 2.3);
    float env = max(0., 1. - u.x * u.x * .80), d = u.y - w * env * .9;
    float sheet = d > 0. ? exp(-d * mix(2.6, 2.2, S)) : exp(d * mix(20., 11., S));
#if DETAIL > 4
    sheet *= 1. + (.5 * sin(d * 150. / (1. + d * 2.2) + sin(u.x * 5. + f) * 2.5 + f * 2.)) * .34 * exp(-max(d, 0.) * 2.);
#endif
    float crest = exp(-abs(d) * mix(46., 20., S)) * (.42 + .75 * beat);
    vec3 col = mix(thread(k), thread(int(mod(f + 2., 6.))), .30 + .30 * sin(u.x * 1.6 + f));
    float i = clamp(sheet * (.60 + .20 * sin(u.x * 3. + f + T * .4)) * (.55 + .65 * beat) * env * env, 0., 1.);
    c = mix(c, col * 1.12, i * mix(.62, .80, S)) + col * i * mix(.16, .05, S) + mix(col, vec3(1.), mix(.45, .18, S)) * crest * env * env * .66;
    sum += i + crest * env * .6;
  }
  c += vec3(1., .97, 1.) * smoothstep(2.2, 4.6, sum) * mix(.48, .12, S);
  c += vec3(.70, .74, 1.) * exp(-dot(q, q) * 5.) * (.42 * beat * beat + .40 * A);
#if DETAIL > 4
  vec2 g = q * 26. + vec2(T * .5, -T * .3), id = floor(g); float h = hash(id + 9.), tw = sin(T * 2.2 + h * 60.);
  c += vec3(.9, .95, 1.) * smoothstep(.16, 0., length(fract(g) - .5 - (vec2(hash(id + 1.7), hash(id + 4.2)) - .5) * .6)) * step(.93, h) * tw * tw * .9;
#endif
  return c;
}`;

/** Northern lights: curtains over mountains, mirrored in a lake. */
const LIGHTS = `
vec3 curtains(vec2 q, float beat) {
  vec3 c = mix(vec3(.015, .06, .17), vec3(.10, .05, .31), smoothstep(-.5, 1., q.y));
#if DETAIL > 4
  for (int s = 0; s < 2; s++) {
    float far = float(s); vec2 g = q * mix(11., 23., far), id = floor(g); float h = hash(id + 2. + far * 31.);
    vec2 o = fract(g) - .5 - (vec2(hash(id + 3.1), hash(id + 7.7)) - .5) * .7; float tw = .55 + .45 * sin(T * 1.7 + h * 50.);
    c += vec3(.92, .95, 1.) * (1. - S) * smoothstep(mix(.085, .10, far), 0., length(o)) * step(mix(.80, .86, far), h) * tw * mix(1., .6, far) * smoothstep(-.35, .25, q.y);
  }
#endif
  for (int k = 0; k < 4; k++) {
    float f = float(k), x = q.x * (1.05 + f * .18) + f * 2.1;
    float b = -.44 + f * .19 + .19 * sin(x * 2.1 + T * .42 + f * 2.) + .07 * sin(x * 4.7 - T * .3 + f);
    float fold = clouds(vec2(x * 2.4 + T * .13, f * 9. + T * .08));
    float ray = .34 + .62 * noise(vec2(x * mix(15., 7., S) + fold * 7., T * .55 + f * 5.));
#if DETAIL > 4
    ray += .34 * (noise(vec2(x * 46. + fold * 16., T * .8 + f * 3.)) - .30) + .20 * (noise(vec2(x * 118. + fold * 30., T * 1.1 + f * 8.)) - .42);
#endif
    float up = q.y - b;
    float body = smoothstep(-.03, .045, up) * exp(-max(up, 0.) * (3.1 - f * .22 - 1.45 * beat - .9 * A)) * max(ray, 0.) * (.30 + 1.25 * fold) * (.52 + .56 * beat);
    vec3 col = mix(vec3(.12, 1., .58), vec3(.08, .78, 1.), smoothstep(.04, .42, up));
    col = mix(col, vec3(.55, .28, 1.), smoothstep(.28, .78, up)); col = mix(col, vec3(1., .28, .74), smoothstep(.66, 1.25, up));
    c += (1. - c * .8) * col * body * 1.22; c += vec3(.6, 1., .8) * exp(-abs(up - .02) * 46.) * ray * (.06 + .20 * beat);
  }
  return c;
}
float ridge(float x, float s) {
  float h = clouds(vec2(x * 1.7 + s, s * 3.));
#if DETAIL > 4
  h += .18 * noise(vec2(x * 9. + s, 1.));
#endif
  return h;
}
vec3 inside(vec2 p, float z) {
  vec2 q = p * (1.14 - .20 * z) * mix(1., .74, S), g = q; float lake = -.56, down = lake - q.y;
  if (down > 0.) { g.y = lake + down * 1.25; g.x += (noise(vec2(q.x * 5., down * 46. / (.25 + down * 2.) - T * .9)) - .5) * (.04 + .20 * down); }
  float beat = pulse(p);
  vec3 c = curtains(g, beat); c += (1. - c) * vec3(.08, .78, .52) * exp(-dot(q, q) * 3.) * .14 * beat;
  float r1 = lake + .02 + .34 * max(0., ridge(g.x, 1.3) - .22), r2 = lake + .005 + .26 * max(0., ridge(g.x * 1.3, 6.1) - .27);
  float e = mix(.012, .05, S) / (float(DETAIL) * .6);
  vec3 far = vec3(.03, .13, .23) + vec3(.02, .16, .17) * smoothstep(-.14, 0., g.y - r1);
  c = mix(c, far, smoothstep(e, -e, g.y - r1)); c += vec3(.25, .9, .75) * exp(-abs(g.y - r1) * 120.) * .22 * step(r2, g.y);
  c = mix(c, vec3(.008, .035, .085), smoothstep(e, -e, g.y - r2));
  if (down > 0.) {
    c = c * (.74 - .35 * down) + vec3(0., .03, .07); c += vec3(.5, 1., .9) * exp(-down * 60.) * .20;
    c += vec3(.55, 1., .92) * smoothstep(.72, .95, noise(vec2(q.x * 9., down * 70. / (.25 + down * 2.) - T * 1.3))) * .14 * exp(-down * 3.);
  }
  return c;
}`;

/** Liquid colour: ink turning slowly in water. */
const LIQUID = `
vec3 inside(vec2 p, float z) {
  float beat = pulse(p);
  vec2 q = turn(T * .11 + 1.1 * z) * p * (1.16 - .30 * z - .14 * beat) * mix(1., .66, S);
  vec2 w = vec2(clouds(q * 1.35 + T * .13), clouds(q * 1.35 + vec2(5.2, 1.3) - T * .11));
  vec2 v = vec2(clouds(q * 1.35 + (2.7 + 1.5 * A) * w + vec2(1.7, 9.2) + T * .09), clouds(q * 1.35 + (2.7 + 1.5 * A) * w + vec2(8.3, 2.8) - T * .07));
  float f = clouds(q * 1.35 + 2.9 * v);
  vec3 c = mix(vec3(.15, .05, .60), vec3(.44, .20, 1.), smoothstep(.22, .62, f));
  c = mix(c, vec3(1., .22, .64), smoothstep(.40, .70, v.x));
  c = mix(c, vec3(.10, .74, 1.), smoothstep(.46, .74, w.y) * .92);
  c = mix(c, vec3(1., .70, .34), smoothstep(.52, .76, v.y * .62 + f * .45) * .9);
  c += vec3(1., .92, 1.) * (1. - smoothstep(0., .040, abs(f - .5))) * .18;
  c *= (.78 + .62 * f + .16 * z) * (.64 + .42 * beat); c += (1. - c) * vec3(1., .70, .96) * exp(-dot(p, p) * 4.) * .17 * beat * beat;
  return c + vec3(1., .96, 1.) * smoothstep(.60, .86, f + .18 * noise(q * 3. + 3. * v)) * .09 * z;
}`;

/** Pearl: soap-film colours over milk, strongest towards the rim. */
const PEARL = `
vec3 film(float ph) {
  vec3 f = .5 + .5 * cos(6.2831 * (ph + vec3(0., .33, .66)));
  vec3 c = vec3(1., .52, .84) * f.r * f.r + vec3(.36, .95, .86) * f.g * f.g + vec3(.42, .62, 1.) * f.b * f.b;
  return c / max(max(c.r, max(c.g, c.b)), .001);
}
vec3 inside(vec2 p, float z) {
  vec2 q = p * mix(1., .8, S);
  vec2 w = vec2(clouds(q * .9 - T * .05), clouds(q * .9 + vec2(3.1, 7.7) + T * .04));
  float n = clouds(q * .95 + vec2(T * .10, -T * .07) + 1.5 * w);
  float beat = pulse(p), ph = n * (1.55 + .8 * A) + (1. - z) * 1.05 + q.y * .30 - q.x * .15 + T * .05 - .30 * beat;
  vec3 c = mix(vec3(.975, .95, 1.), film(ph), mix(.50, .70, S) + .34 * (1. - z) * (1. - S * .6));
  c = mix(c, vec3(1., .86, .66), smoothstep(.45, .75, clouds(q * 1.1 + T * .06 + 4.)) * .45);
  c = mix(c, vec3(1.), smoothstep(.10, 0., abs(fract(ph * 2.) - .5) * .5) * .22 * (1. - S));
  c = mix(c, vec3(.44, .32, .90), smoothstep(-.02, -1., p.y - p.x * .25) * .50);
  c = mix(c, vec3(.50, .40, .92), smoothstep(.84, 1., length(p)) * .34);
  c *= .90 + .12 * beat;
  return mix(c, vec3(1.), smoothstep(.50, 1., z) * (.02 + .24 * n + .50 * beat * beat));
}`;

/** Each look: what is inside, the light at its rim, how strong that is, and how dark the ball's edge gets. */
const INSIDE: Record<DrawnLook, { code: string; rim: string; edge: string; deep: string }> = {
  silk: { code: SILK, rim: "vec3(.62, .70, 1.)", edge: "1.", deep: ".42" },
  lights: { code: LIGHTS, rim: "vec3(.42, .96, .92)", edge: "1.", deep: ".40" },
  liquid: { code: LIQUID, rim: "vec3(1., .74, 1.)", edge: "1.", deep: ".38" },
  pearl: { code: PEARL, rim: "vec3(1.)", edge: ".35", deep: ".06" },
};

export const BALL_VERTEX = `attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }`;

/** The whole ball: what is inside, in glass with a window at the upper left and a glow low on the right. */
export function ballShader(look: DrawnLook, detail: number): string {
  const { code, rim, edge, deep } = INSIDE[look];
  return `#define DETAIL ${String(detail)}
${SHARED}uniform vec2 R; uniform float T, A, S;
${PULSE}${code}
void main() {
  vec2 p = (gl_FragCoord.xy * 2. - R) / R.x * 1.012; float r = length(p), z = sqrt(max(0., 1. - r * r));
  vec3 c = inside(p, z), rim = ${rim};
  c *= 1. - ${deep} * smoothstep(.55, 1., r) * (.65 - .35 * p.y);
  c += rim * pow(1. - z, 3.) * (.42 + .38 * p.y) * ${edge};
  vec2 h = turn(-.66) * (p - vec2(-.40, .56)); float pane = smoothstep(1., .25, length(h * vec2(2.6, 6.4)));
  c = mix(c, vec3(1.), pane * mix(.56, .70, S) * (.45 + .55 * smoothstep(-.16, .16, h.y)));
  vec2 to = p / max(r, .001);
  c = mix(c, vec3(1.), smoothstep(.925, .962, r) * smoothstep(.990, .970, r) * smoothstep(.15, .95, dot(to, normalize(vec2(-.55, .83)))) * .72 * (1. - S));
  c += rim * smoothstep(.935, .965, r) * smoothstep(.988, .972, r) * smoothstep(.55, 1., dot(to, normalize(vec2(.62, -.78)))) * .55 * (1. - S);
  c += rim * exp(-dot(p - vec2(.40, -.66), p - vec2(.40, -.66)) * 13.) * .22;
  float a = smoothstep(1., 1. - 4. / R.x, r);
  gl_FragColor = vec4(clamp(c, 0., 1.) * a, a);
}`;
}
