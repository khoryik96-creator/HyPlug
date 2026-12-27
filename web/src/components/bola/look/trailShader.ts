// The trail each of Bola's looks leaves behind, in the ball's own colours
// (GLSL): a strip of light along the way the ball went, and the small things
// it sheds. u: how far along the way; v: across it, -1 to 1; a: its age, 0 new
// to 1 gone; seed: each small thing's own number.
import { SHARED } from "./ballShader";
import type { DrawnLook } from "./looks";

/** Silk ribbons that twist round each other and fade. */
const SILK = `
vec4 strip(float u, float v, float a) {
  float open = smoothstep(0., .40, a), al = 0.; vec3 c = vec3(0.);
  for (int k = 0; k < 5; k++) {
    float f = float(k);
    float y = mix(.12, .58, open) * sin(u * (.40 + .06 * f) - T * 1.5 + f * 1.26) + mix(.03, .17, open) * sin(u * .90 + T + f * 2.4);
    float twist = .5 + .5 * sin(u * .34 + f * 1.7 - T * .7), d = (v - y) * (mod(f, 2.) < .5 ? 1. : -1.);
    float sheet = d > 0. ? exp(-d * mix(2.4, 6.5, twist)) : exp(d * 26.);
    sheet *= 1. + .22 * sin(d * 60. + sin(u * .7 + f) * 2.) * exp(-max(d, 0.) * 2.);
    float crest = exp(-abs(d) * 26.), i = clamp(sheet * .66 + crest * .62, 0., 1.);
    vec3 col = mix(thread(k), thread(int(mod(f + 2., 6.))), .35 + .35 * sin(u * .22 + f * 2.));
    col = mix(col, vec3(1.), crest * crest * .34);
    c = c * (1. - i) + col * i; al = al + (1. - al) * i;
  }
  return vec4(c, al) * pow(1. - a, .95) * smoothstep(1., .62, abs(v));
}
vec4 bit(vec2 p, float r, float seed, float a) {
  float i = exp(-r * r * 5.) * (1. - a);
  return vec4(mix(thread(int(mod(seed * 6., 6.))), vec3(1.), exp(-r * r * 22.) * .8) * i, i);
}`;

/** A curtain of northern light that hangs over the way, with stars. */
const LIGHTS = `
vec4 strip(float u, float v, float a) {
  float fold = clouds(vec2(u * .30, T * .35)), ray = .34 + .95 * noise(vec2(u * 1.7 + fold * 5., T * 1.1));
  float top = mix(.20, 1., smoothstep(0., .26, a)) * (.52 + .80 * fold), h = clamp(v / top, 0., 1.);
  float i = smoothstep(-.06, .02, v) * pow(1. - h, 1.1) * ray * 1.45;
  vec3 col = mix(vec3(.05, .90, .56), vec3(.06, .70, .98), smoothstep(.06, .40, h));
  col = mix(col, vec3(.52, .26, 1.), smoothstep(.32, .68, h)); col = mix(col, vec3(1., .30, .74), smoothstep(.64, .98, h));
  float hem = exp(-abs(v - .012) * 30.);
  col = mix(col, vec3(.74, 1., .90), hem * .55); i = clamp(i + hem * .65, 0., 1.) * pow(1. - a, 1.15);
  return vec4(col * i, i);
}
vec4 bit(vec2 p, float r, float seed, float a) {
  float i = clamp(smoothstep(.05, 0., abs(p.x) * abs(p.y)) * (1. - r) * 1.5 + exp(-r * r * 20.), 0., 1.) * step(r, 1.);
  i *= (.45 + .55 * sin(T * 9. + seed * 40.)) * (1. - a);
  return vec4(mix(mix(vec3(.20, .95, .80), vec3(.55, .42, 1.), step(.5, fract(seed * 7.))), vec3(1.), .45 * exp(-r * r * 14.)) * i, i);
}`;

/** A tongue of liquid colour that thins and breaks into drops. */
const LIQUID = `
vec4 strip(float u, float v, float a) {
  vec2 q = vec2(u * .50, v * 1.05) * 1.3;
  vec2 g = vec2(clouds(q + T * .18), clouds(q + vec2(5.2, 1.3) - T * .15));
  vec2 k = vec2(clouds(q + 3. * g + vec2(1.7, 9.2)), clouds(q + 3. * g + vec2(8.3, 2.8)));
  float f = clouds(q + 2.8 * k);
  vec3 c = mix(vec3(.20, .08, .70), vec3(.46, .22, 1.), smoothstep(.22, .62, f));
  c = mix(c, vec3(1., .24, .66), smoothstep(.36, .60, k.x)); c = mix(c, vec3(.12, .76, 1.), smoothstep(.48, .72, g.y) * .92);
  c = mix(c, vec3(1., .70, .36), smoothstep(.52, .72, k.y * .62 + f * .45) * .85); c *= .86 + .48 * f;
  vec2 slope = vec2(f - clouds(q + 2.8 * k + vec2(.05, 0.)), f - clouds(q + 2.8 * k + vec2(0., .05)));
  c += pow(max(0., dot(normalize(vec3(slope * 9., 1.)), normalize(vec3(-.4, .6, .8)))), 22.) * .34;
  float e = abs(v + (noise(vec2(u * .45, 3. + T * .2)) - .5) * 1.1 * smoothstep(.05, .8, a)) / mix(.72, .44, smoothstep(0., .85, a));
  float holes = .78 * noise(vec2(u * .40, v * .9 + T * .25)) + .22 * noise(vec2(u * 1.1 + 4., v * 2.2 - T * .2));
  float m = 1.06 * (1. - e * e) - a * (.30 + 2.3 * holes) - .16 * (1. - a) * holes, i = smoothstep(0., .05, m) * smoothstep(1., .70, a);
  c += smoothstep(.09, 0., abs(m - .11)) * .20;
  return vec4(clamp(c, 0., 1.) * i, i);
}
vec4 bit(vec2 p, float r, float seed, float a) {
  float i = smoothstep(1., .86, r);
  vec3 c = seed < .3 ? vec3(.44, .20, 1.) : seed < .55 ? vec3(1., .24, .66) : seed < .8 ? vec3(.10, .68, 1.) : vec3(1., .62, .30);
  c = mix(c, vec3(1.), smoothstep(.42, .10, length(p - vec2(-.32, -.36))) * .75) * (1. - .25 * smoothstep(-.2, 1., p.y));
  return vec4(c * i, i);
}`;

/** A film of soap, with bubbles that rise and pop. */
const PEARL = `
vec4 strip(float u, float v, float a) {
  float n = clouds(vec2(u * .35, v * .8 + T * .2));
  vec3 f = .5 + .5 * cos(6.2831 * (u * .05 + abs(v) * .8 + n * 1.1 + vec3(0., .33, .66)));
  vec3 c = vec3(1., .46, .82) * f.r * f.r + vec3(.28, .92, .84) * f.g * f.g + vec3(.40, .56, 1.) * f.b * f.b; c /= max(max(c.r, max(c.g, c.b)), .001);
  float e = abs(v) / mix(.80, .30, smoothstep(0., .8, a)), rim = exp(-abs(e - .92) * 13.);
  float i = (smoothstep(1., .90, e) * (.24 + .22 * n) + rim * .85) * pow(1. - a, 1.7);
  return vec4(mix(c, vec3(1.), rim * .30) * i, i);
}
vec4 bit(vec2 p, float r, float seed, float a) {
  vec3 f = .5 + .5 * cos(6.2831 * (r * .9 - p.y * .35 + seed * 3. + T * .2 + vec3(0., .33, .66)));
  vec3 c = vec3(1., .42, .80) * f.r + vec3(.24, .88, .84) * f.g + vec3(.42, .50, 1.) * f.b; c /= max(max(c.r, max(c.g, c.b)), .001);
  float skin = smoothstep(1., .95, r), rim = smoothstep(.50, 1., r);
  float s = smoothstep(.26, .08, length((p - vec2(-.40, -.44)) * vec2(1., 1.3))) * .95 + smoothstep(.13, .03, length(p - vec2(.42, .48))) * .6;
  float i = max(skin * (.13 + .80 * rim * rim), s * skin);
  return vec4(mix(c, vec3(1.), clamp(s, 0., 1.)) * i, i) * (1. - smoothstep(.80, 1., a));
}`;

const TRAILS: Record<DrawnLook, string> = { silk: SILK, lights: LIGHTS, liquid: LIQUID, pearl: PEARL };

/** at: where on the page, px; w: u, v, age and strength of the strip, or a small thing's own x, y, seed and age. */
export const TRAIL_VERTEX = `attribute vec2 at; attribute vec4 q; uniform vec2 R; varying vec4 w;
void main() { w = q; gl_Position = vec4(at.x / R.x * 2. - 1., 1. - at.y / R.y * 2., 0., 1.); }`;

export const trailShader = (look: DrawnLook) => `#define DETAIL 5
${SHARED}varying vec4 w; uniform float T, BITS;
${TRAILS[look]}
void main() {
  if (BITS > .5) gl_FragColor = bit(w.xy, length(w.xy), w.z, w.w);
  else gl_FragColor = strip(w.x, w.y, clamp(w.z, 0., 1.)) * w.w;
}`;
