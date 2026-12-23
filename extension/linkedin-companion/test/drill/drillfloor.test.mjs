// What the companion reads of the drill's pages (1.27.0), on LinkedIn's layouts of today and redrawn: never a wrong
// answer, and a share right that a change to a reader or to the second way (lasting*.js, secondway.js) may not lower.
// A redesign of the page that breaks it goes into redesigns.mjs; node test/drill/run.mjs shows every page of a read.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {BASES, READS, page, pages} from './compose.mjs';
import {one, scoreOf} from './drill.mjs';
import {NAMES, applies} from './redesigns.mjs';

const label = p => `${p.read}/${p.model.id}/${p.base}/${p.redesigns.join('+')}`;
// Pages for the two tests below: each read, on LinkedIn's layouts of today, then redrawn: every redesign on a few of
// the reads, and two or three together.
const some = (read, i) => ['older', 'newer'].flatMap((base, j) => READS[read].slice(0, 2).map(m => page(m, base))
  .concat(NAMES.filter((n, k) => applies(n, read) && (i + 2 * k + j) % 7 === 0).map((n, k) => page(READS[read][k % READS[read].length], base, [n]))));
const read = Object.keys(READS).filter(r => r !== 'recruiter'); // nothing in the companion asks for that one

test('what the companion does on them: never a wrong answer, and right but for what cannot be told', async () => {
  const count = {};
  for (const [i, name] of read.entries()) for (const p of [...some(name, i), ...pages(name, {seed: 11, size: 'small'}).filter(q => q.redesigns.length)]) {
    const row = await one(p, 'both');
    assert.notEqual(row.score, 'wrong', `${label(p)}: ${row.wrong.join('; ')}`);
    (count[name] ||= []).push([scoreOf(row), label(p), row.why || row.missing.join()]);
  }
  for (const [name, rows] of Object.entries(count)) {
    const right = rows.filter(([s]) => s === 'right').length / rows.length;
    // A job search page turned or numbered by its keys alone: half of it is today's reader's or nothing.
    assert.ok(right >= (name === 'job_search' ? 0.8 : 0.95), `${name}: ${JSON.stringify(rows.filter(([s]) => s !== 'right'))}`);
  }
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
  assert.ok(right / all >= 0.95, `${right} of ${all}: ${lost.join('\n')}`);
});

test('a page LinkedIn draws as today, read right by today\'s reader, is read the same with the second way beside it', async () => {
  for (const name of read) for (const m of READS[name].slice(0, 3)) for (const base of Object.keys(BASES)) {
    const p = page(m, base), today = await one(p);
    if (today.score !== 'right') continue;
    const both = await one(p, 'both');
    assert.deepEqual([both.score, both.rescued], ['right', undefined], label(p));
  }
});
