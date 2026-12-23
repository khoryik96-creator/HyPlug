// The drill's runner (1.27.0): how often the companion reads LinkedIn's pages right as LinkedIn redraws them.
//
//   node test/drill/run.mjs [read...] [--way today|second|both] [--seed N] [--size small|usual|full] [--wrong N] [--rows file.json] [--chromium] [--threads N]
//   node test/drill/run.mjs --page "company_people/size/newer/data gone+headings plain" [--html file.html]   one page again
//
// Prints, for each read: right, partly right, refused, said there is none (silent) and wrong, on the pages as LinkedIn
// draws them today, on each redesign alone and on two or three together; then which redesigns break it (older/newer: a
// letter for the worst of its pages: . right, p partly, r refused, s silent, W wrong; = no worse than the same model
// drawn as today, so not the redesign's doing); then the wrong answers.
// --chromium: a real browser, with --size small unless given; at most a few pages a second.
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';

import {READS} from './compose.mjs';
import {SCORES, again, drill, scoreOf, tally} from './drill.mjs';
import {NAMES, applies} from './redesigns.mjs';
import {chromiumTab} from './stage.mjs';
import {SECOND} from './ways.mjs';

const name = r => `${r.read}/${r.model}/${r.base}/${r.redesigns.join('+') || 'as it is'}`;
const LETTER = {right: '.', partly: 'p', refused: 'r', silent: 's', wrong: 'W'};
const pad = (v, n) => String(v).padEnd(n), left = (v, n) => String(v).padStart(n);

/** Each read's pages in threads of their own, a read at a time. */
function inThreads(options, reads, threads) {
  const waiting = [...reads], rows = {};
  const work = () => { const read = waiting.shift(); return !read ? null : new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), {workerData: {...options, reads: [read]}});
    w.once('message', got => { rows[read] = got; resolve(); }); w.once('error', reject);
  }).then(work); };
  return Promise.all(Array.from({length: threads}, work)).then(() => reads.flatMap(r => rows[r]));
}

export function report(rows, {wrong = 12} = {}) {
  const out = [], reads = [...new Set(rows.map(r => r.read))];
  const head = `${pad('read', 16)}${pad('pages', 12)}${['pages', ...SCORES].map(s => left(s, 9)).join('')}`;
  out.push(head, '-'.repeat(head.length));
  const kinds = {'as today': r => !r.redesigns.length, 'one redesign': r => r.redesigns.length === 1, 'two, three': r => r.redesigns.length > 1};
  for (const read of reads) for (const [kind, is] of Object.entries(kinds)) {
    const t = tally(rows.filter(r => r.read === read && is(r)));
    if (t.pages) out.push(`${pad(kind === 'as today' ? read : '', 16)}${pad(kind, 12)}${['pages', ...SCORES].map(s => left(t[s] || '-', 9)).join('')}`);
  }
  // Nothing in the companion asks for a Recruiter search (its reader came with CV Studio's): counted apart.
  for (const [what, is] of [['all but recruiter', r => r.read !== 'recruiter'], ['all', () => true]]) {
    const t = tally(rows.filter(is));
    if (t.pages && (what === 'all' || t.pages < rows.length)) out.push(`${pad(what, 28)}${['pages', ...SCORES].map(s => left(t[s] || '-', 9)).join('')}`);
  }
  out.push('');
  const bad = r => SCORES.indexOf(scoreOf(r));
  const letters = (read, redesign) => ['older', 'newer'].map(base => {
    const all = rows.filter(r => r.read === read && r.base === base), plain = all.filter(r => !r.redesigns.length);
    const mine = all.filter(r => r.redesigns.join() === redesign);
    const worse = redesign ? mine.filter(r => bad(r) > Math.max(0, ...plain.filter(q => q.model === r.model).map(bad))) : mine;
    if (!mine.length) return ' ';
    return worse.length ? LETTER[SCORES[Math.max(...worse.map(bad))]] : mine.some(bad) ? '=' : '.';
  }).join('');
  if (rows.some(r => r.redesigns.length === 1)) {
    out.push(`${pad('the worst of its pages, older/newer', 38)}${reads.map(r => pad(r.replace('company_', 'c_').replace('people_', 'p_').replace('profile_', 'p_').slice(0, 9), 10)).join('')}`);
    for (const redesign of ['', ...NAMES]) out.push(`${pad(redesign || 'as today', 38)}${reads.map(r => pad(!redesign || applies(redesign, r) ? letters(r, redesign) : '', 10)).join('')}`);
    out.push('');
  }
  const wrongs = rows.filter(r => r.score === 'wrong');
  if (wrongs.length) out.push(`wrong: ${wrongs.length} of ${rows.length}${wrongs.length > wrong ? ` (${wrong} shown; --wrong 999 for all)` : ''}`);
  // The plainest first: a page as it is today, then one redesign, then more.
  for (const r of [...wrongs].sort((a, b) => a.redesigns.length - b.redesigns.length).slice(0, wrong)) out.push(`  ${name(r)}`, ...r.wrong.slice(0, 3).map(w => `      ${w}`));
  return out.join('\n');
}

async function main() {
  const {values: v, positionals} = parseArgs({allowPositionals: true, options: {way: {type: 'string', default: 'today'}, seed: {type: 'string', default: '1'}, size: {type: 'string'}, wrong: {type: 'string', default: '12'},
    rows: {type: 'string'}, chromium: {type: 'boolean'}, threads: {type: 'string', default: '3'}, page: {type: 'string'}, html: {type: 'string'}}});
  const reads = positionals.length ? positionals : Object.keys(READS), unknown = reads.filter(r => !READS[r]);
  if (unknown.length) throw Error(`No read ${unknown.join(', ')}. The reads: ${Object.keys(READS).join(', ')}.`);
  if (!['today', 'second', 'both'].includes(v.way)) throw Error('--way is today, second or both.');
  if (v.way !== 'today' && !SECOND) throw Error('The second way is not built yet: say how it is asked in SECOND (test/drill/ways.mjs).');
  if (v.page) {
    const [read, model, base, redesigns] = v.page.split('/');
    const {page, row} = await again({read, model, base, redesigns: !redesigns || redesigns === 'as it is' ? [] : redesigns.split('+')}, v.way);
    if (v.html) writeFileSync(v.html, page.steps[page.steps.length - 1]);
    console.log(JSON.stringify(row, null, 1));
    return;
  }
  const options = {way: v.way, seed: Number(v.seed), size: v.size || (v.chromium ? 'small' : 'usual')}, started = Date.now();
  let rows;
  if (v.chromium) {
    const {OFFLINE, launch} = await import('../livepage.mjs');
    const browser = await launch(OFFLINE);
    try { rows = await drill({...options, reads, open: p => chromiumTab(browser, p)}); } finally { await browser.close(); }
  } else rows = await inThreads(options, reads, Math.max(1, Math.min(Number(v.threads) || 1, reads.length)));
  if (v.rows) writeFileSync(v.rows, JSON.stringify(rows, null, 1));
  console.log(`${v.way}, seed ${v.seed}, ${options.size}${v.chromium ? ', Chromium' : ''}: ${rows.length} pages in ${Math.round((Date.now() - started) / 1000)} s\n\n${report(rows, {wrong: Number(v.wrong)})}`);
}

if (!isMainThread) parentPort.postMessage(await drill(workerData));
else if (process.argv[1] === fileURLToPath(import.meta.url)) await main().catch(e => { console.error(e.message); process.exitCode = 1; });
