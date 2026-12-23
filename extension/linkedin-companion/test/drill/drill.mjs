// The drill itself (1.27.0): reads the pages of a run one way and scores each. For run.mjs (a table) and for tests:
//
//   import {drill, tally} from './drill/drill.mjs';
//   const rows = await drill({reads: ['company_people'], way: 'both', size: 'small', seed: 1});
//   assert.deepEqual(rows.filter(r => r.score === 'wrong'), []);
//
// A row: {read, model, base, redesigns, score, wrong, missing, silent?, why?, rescued?, doubted?, polls}.
import {READS, page, pages} from './compose.mjs';
import {score} from './score.mjs';
import {jsdomTab} from './stage.mjs';
import {WAYS} from './ways.mjs';

/** One page read one way, and its row. open: how a tab is opened (JSDOM; run.mjs --chromium: a real browser). */
export async function one(p, way = 'today', open = async q => jsdomTab(q)) {
  const tab = await open(p);
  let got;
  try { got = await WAYS[way](tab, p, open); } finally { await tab.close(); }
  const s = score(p, got);
  return {read: p.read, model: p.model.id, base: p.base, redesigns: p.redesigns, score: s.score, wrong: s.wrong, missing: s.missing,
    ...(s.silent ? {silent: true} : {}), ...(s.why ? {why: s.why} : {}), ...(got.rescued ? {rescued: true} : {}), ...(got.doubted ? {doubted: got.doubted} : {}), polls: got.polls};
}

export async function drill({reads = Object.keys(READS), way = 'today', seed = 1, size = 'usual', open, only = () => true} = {}) {
  const rows = [];
  for (const read of reads) for (const p of pages(read, {seed, size})) if (only(p)) rows.push(await one(p, way, open));
  return rows;
}

/** One page again, from its row (to look at what went wrong): its page, and the row. */
export async function again({read, model, base, redesigns}, way = 'today') {
  const p = page(READS[read].find(m => m.id === model), base, redesigns);
  return {page: p, row: await one(p, way)};
}

export const SCORES = ['right', 'partly', 'refused', 'silent', 'wrong'];
export const scoreOf = row => (row.silent ? 'silent' : row.score);
/** How many of each score. */
export const tally = rows => Object.fromEntries(['pages', ...SCORES].map(s => [s, s === 'pages' ? rows.length : rows.filter(r => scoreOf(r) === s).length]));
