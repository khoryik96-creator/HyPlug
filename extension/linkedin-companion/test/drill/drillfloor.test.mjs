// What the companion reads of the drill's pages (1.27.0), on LinkedIn's layouts of today and redrawn: never a wrong
// answer beside today's own, and a share right that a change to a reader or to the second way (lasting*.js,
// secondway.js) may not lower.
// A redesign of the page that breaks it goes into redesigns.mjs; node test/drill/run.mjs shows every page of a read.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {BASES, FOUND, READS, page, pages} from './compose.mjs';
import {one, scoreOf} from './drill.mjs';
import {NAMES, applies} from './redesigns.mjs';

const label = p => `${p.read}/${p.model.id}/${p.base}/${p.redesigns.join('+')}`;
// Pages for the two tests below: each read, on LinkedIn's layouts of today, then redrawn: every redesign on a few of
// the reads, and two or three together.
const some = (read, i) => ['older', 'newer'].flatMap((base, j) => READS[read].slice(0, 2).map(m => page(m, base))
  .concat(NAMES.filter((n, k) => applies(n, read) && (i + 2 * k + j) % 7 === 0).map((n, k) => page(READS[read][k % READS[read].length], base, [n]))));
const read = Object.keys(READS).filter(r => r !== 'recruiter'); // nothing in the companion asks for that one

// Today's answer goes out as it is (secondway.js), so its own mistakes on a redrawn page stay today's: never one more.
const notWorse = async (p, row) => { if (row.score === 'wrong') assert.deepEqual(row.wrong, (await one(p)).wrong, `${label(p)}: ${row.wrong.join('; ')}`); };
// The floors, 0.95 but for two. company_search: today's reader finds the companies of some redrawn pages without the line
// under their name, or before the list is whole, and that goes out as it is, though the second way has it all.
const FLOOR = {job_search: 0.9, company_search: 0.9};

test('what the companion does on them: never a wrong answer of its own, and right but for what cannot be told', async () => {
  const count = {};
  let wrong = 0, all = 0;
  for (const [i, name] of read.entries()) for (const p of [...some(name, i), ...[11, 12, 13, 14, 15, 16].flatMap(seed => pages(name, {seed, size: 'small'}).filter(q => q.redesigns.length))]) {
    const row = await one(p, 'both');
    await notWorse(p, row);
    all++;
    if (row.score === 'wrong') wrong++;
    (count[name] ||= []).push([scoreOf(row), label(p), row.why || row.missing.join()]);
  }
  assert.ok(wrong / all <= 0.01, `${wrong} of ${all} wrong as today`);
  const rows = Object.values(count).flat();
  assert.ok(rows.filter(([s]) => s === 'right').length / rows.length >= 0.97, JSON.stringify(rows.filter(([s]) => s !== 'right')));
  for (const [name, rows] of Object.entries(count)) {
    const right = rows.filter(([s]) => s === 'right').length / rows.length;
    // A job search page turned or numbered by its keys alone: half of it is today's reader's or nothing.
    assert.ok(right >= (FLOOR[name] || 0.95), `${name}: ${JSON.stringify(rows.filter(([s]) => s !== 'right'))}`);
  }
});

test('the kinds of page two blind testers found: with a chat open or the page redrawn, right or refused, and nearly all right', async () => {
  let right = 0, all = 0;
  const lost = [];
  for (const [name, list] of Object.entries(FOUND)) for (const m of list) for (const base of Object.keys(BASES)) for (const redesigns of [[], ['classes gone'], ['headings plain', 'a chat open'], ['landmarks gone', 'a chat in the page']]) {
    const p = page(m, base, redesigns);
    for (const way of ['both', 'second']) {
      const row = await one(p, way);
      if (way === 'second') assert.notEqual(row.score, 'wrong', `${label(p)}: ${row.wrong.join('; ')}`); else await notWorse(p, row);
      all++;
      if (row.score === 'right') right++; else lost.push(`${way} ${label(p)}: ${row.score} ${row.why || row.wrong.join() || row.missing.join()}`);
    }
  }
  assert.ok(right / all >= 0.99, `${right} of ${all}: ${lost.join('\n')}`);
});

test('the second way alone, redrawn or not: never a wrong answer, and nearly all of them read', async () => {
  let right = 0, all = 0;
  const lost = [];
  for (const [i, name] of read.entries()) for (const p of some(name, i + 3)) {
    // A new kind of card there holds its job's number in a key of LinkedIn's only: this way needs a link.
    if (name === 'job_search' && p.base === 'newer' && !p.redesigns.includes('data gone')) continue;
    const row = await one(p, 'second');
    assert.notEqual(row.score, 'wrong', `${label(p)}: ${row.wrong.join('; ')}`);
    all++;
    if (row.score === 'right') right++; else lost.push(`${label(p)}: ${row.why || row.missing.join()}`);
  }
  assert.ok(right / all >= 0.99, `${right} of ${all}: ${lost.join('\n')}`);
});

test('a page LinkedIn draws as today, read right by today\'s reader, is read the same with the second way beside it', async () => {
  for (const name of read) for (const m of [...READS[name].slice(0, 3), ...(FOUND[name] || [])]) for (const base of Object.keys(BASES)) {
    const p = page(m, base), today = await one(p);
    if (today.score !== 'right') continue;
    const both = await one(p, 'both');
    assert.deepEqual([both.score, both.rescued, both.doubted], ['right', undefined, undefined], label(p));
  }
});
