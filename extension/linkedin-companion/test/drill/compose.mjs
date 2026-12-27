// The drill's pages (1.27.0): a model (models.mjs, models2.mjs, models3.mjs) drawn as LinkedIn's older or newer page (older.mjs, newer.mjs), then
// redrawn by none, one, two or three redesigns (redesigns.mjs).
//
// - READS: every read and its models. page(model, base, redesigns): one page, ready for a browser (stage.mjs): {read,
//   model, base, redesigns, url, title, asked, truth, classes, steps: [html...]} (more than one step: the page is drawn
//   again, step by step, each before a poll of the read); elements: how many the whole page has.
// - pages(read, {seed, size}): the pages of a run, the same for the same seed. size 'small' (a test), 'usual' (a run
//   within a minute), 'full' (every model with every redesign). Each has the plain pages first (every model on both
//   bases), then each redesign alone, then two or three together.
import * as models from './models.mjs';
import * as more from './models2.mjs';
import * as found from './models3.mjs';
import {newer} from './newer.mjs';
import {older} from './older.mjs';
import {NAMES, REDESIGNS, applies, redraw} from './redesigns.mjs';
import {hash, lookClasses, page as document, random, walk} from './tree.mjs';

/** The kinds of page the blind testers found (models3.mjs). */
export const FOUND = {company_people: found.COMPANY_PEOPLE, people_search: found.PEOPLE_SEARCH, profile: found.PROFILE, profile_pdf: found.PROFILE_PDF, experience: found.EXPERIENCE, job_ad: found.JOB_AD};
export const READS = Object.fromEntries(Object.entries({company_people: models.COMPANY_PEOPLE, people_search: more.PEOPLE_SEARCH, company_about: models.COMPANY_ABOUT, company_search: models.COMPANY_SEARCH,
  profile: more.PROFILE, experience: more.EXPERIENCE, employment: more.EMPLOYMENT, job_search: more.JOB_SEARCH, job_ad: more.JOB_AD, profile_pdf: more.PROFILE_PDF, recruiter: more.RECRUITER}).map(([read, list]) => [read, [...list, ...(FOUND[read] || [])]]));
export const BASES = {older, newer};

export function page(model, base, redesigns = []) {
  const drawn = redraw({tree: BASES[base][model.read](model), title: model.title, model}, redesigns);
  const classes = lookClasses(hash(`${model.read} ${model.id} ${base} ${redesigns.join()}`) % 9973);
  const steps = [...(drawn.before || []), drawn.tree].map((tree, i) => document(tree, drawn.before && i === 0 ? 'LinkedIn' : drawn.title, classes));
  return {read: model.read, model, base, redesigns, url: model.url, ...(model.loaded ? {loaded: model.loaded} : {}), title: drawn.title, asked: model.asked, truth: model.truth, classes, steps, elements: [...walk(drawn.tree)].length};
}

/** Two or three redesigns that go together: one of a group at most, and never the steps with a title that says nothing. */
export function together(rng, read) {
  const n = 2 + rng.int(2), out = [];
  for (const name of rng.some(NAMES.filter(r => applies(r, read)), NAMES.length)) {
    if (out.length < n && !out.some(o => REDESIGNS[o].group === REDESIGNS[name].group)) out.push(name);
  }
  return out;
}

const SIZES = {small: {plain: 1, each: 0, both: 3}, usual: {plain: 99, each: 1, both: 12}, full: {plain: 99, each: 99, both: 60}};
export function pages(read, {seed = 1, size = 'usual'} = {}) {
  const rng = random(hash(`${seed} ${read}`)), list = READS[read], S = SIZES[size], out = [];
  for (const base of Object.keys(BASES)) {
    for (const model of S.plain > list.length ? list : rng.some(list, S.plain)) out.push(page(model, base));
    if (S.each) for (const name of NAMES.filter(n => applies(n, read))) for (const model of rng.some(list, S.each)) out.push(page(model, base, [name]));
  }
  for (let i = 0; i < S.both; i++) out.push(page(rng.pick(list), rng.pick(Object.keys(BASES)), together(rng, read)));
  return out;
}
