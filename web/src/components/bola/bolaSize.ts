// How large Bola's ball is (1.282.0), px across. Each person picks their own
// in Settings › Bola. What is shown now is told by Bola, the one place that
// reads the person's settings, or by the slider while it is moved: the CSS
// (--bola-size) and the ball's own motion both follow it.

export const SMALLEST = 24; // the ball of before, the size of the bar's icons
export const LARGEST = 56; // as large as fits in the top bar
export const SIZE_STEP = 4;
/** Everyone's until they pick one. */
export const START_SIZE = 40; // the owner: slightly smaller than the 48 of 1.285.1

let shown = START_SIZE;
const listeners = new Set<() => void>();

/** The ball's size now. */
export const ballSize = (): number => shown;

/** Shows the ball this large; undefined (not known yet, or the person has left): the size everyone starts with. */
export function showSize(size: number | undefined) {
  const next = Math.min(LARGEST, Math.max(SMALLEST, size ?? START_SIZE));
  if (next === shown) return;
  shown = next;
  document.documentElement.style.setProperty("--bola-size", `${String(next)}px`);
  listeners.forEach((l) => { l(); });
}

/** Told when it changes, until the function it gives back is called. */
export const onSize = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
