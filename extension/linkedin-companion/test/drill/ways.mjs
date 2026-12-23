// The ways of reading a drill page (1.27.0), each asked as the worker asks it.
//
// - today: the companion as it is: the files the worker puts into a tab (readtab.js READER_FILES, then the reader), the
//   read called poll after poll as withTab does: a page still loading is read again; a value found by a generic recipe
//   is taken once 3 polls give the same; readchecks.js then says whether it is right (a doubted one of the companion's
//   own is kept). What the worker does to a value afterwards (companyreads.js, worker.js, jobsearch.js) is done here
//   too. live.mjs reads the same pages through the real worker, to hold this to it.
// - second: the second, independent way. SECOND says how it is asked; null until it is built.
// - both: what the companion does (secondway.js): today's way, the second where today's gives nothing, and an answer of
//   today's held against the second's (weigh).
//
// way(tab, page) → {value, doubted?, rescued?, by?} or {refused: why}, with polls and (profile_pdf) pressed.
import vm from 'node:vm';

import {bundle, read as source} from '../bundle.mjs';
import {NOW} from './models.mjs';
import {stage} from './stage.mjs';

/**
 * The second way, once built: files (put in after today's), poll(tab, page) → {loading} | {refused: why} | a value as
 * the read's finish() below takes it. A value is taken once SAME polls running give it.
 */
export const SECOND = {files: ['lasting.js', 'lastingcards.js', 'lastingcompany.js', 'lastingpeople.js', 'lastingwork.js', 'lastingjobs.js'],
  poll: async (tab, page) => { const v = await tab.run(function readLasting(read, args) { return globalThis.HyplugLasting.read(read, args); }, page.read, page.asked); return v?.value ?? v; }};
const SAME = 3;

const checks = vm.createContext({});
vm.runInContext(['linkedinwords.js', 'readchecks.js', 'secondway.js'].map(source).join('\n;\n'), checks);
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Each read: its reader's file, its call in the page, when a value answers (ready), what the worker makes of it (finish).
const call = (tab, func, ...args) => tab.run(func, ...args);
export const ASK = {
  company_people: {file: 'reader.js', poll: (tab, a) => call(tab, function readCompany(url) { try { return globalThis.SourcerReader.readHRCompany(url, '', true); } catch (e) { return {failed: true, why: e.message}; } }, a.url)},
  people_search: {file: 'reader.js', poll: (tab, a) => call(tab, function readPeople(company, country, keywords, pinned) {
    try { return globalThis.SourcerReader.readHRSearch(company, country, keywords, pinned); } catch (e) { return {failed: true, why: e.message}; } }, a.company, a.country, a.keywords, a.pinned),
  finish: v => ({people: v.people.slice(0, 40).map(p => ({url: p.url, name: clip(p.name, 200), title: clip(p.title, 500), location: clip(p.location, 240)})), hasNext: v.hasNext === true && !v.empty})},
  company_about: {file: 'company.js', poll: (tab, a) => call(tab, function readAbout(url) { try { return globalThis.HiringplugCompany.readAbout(url); } catch (e) { return {failed: true, why: e.message}; } }, a.url)},
  company_search: {file: 'company.js', poll: (tab, a) => call(tab, function readCompanies(name) { try { return globalThis.HiringplugCompany.readSearch(name); } catch (e) { return {failed: true, why: e.message}; } }, a.name),
    finish: v => ({companies: v.companies.slice(0, 5)})},
  profile: {file: 'reader.js', poll: (tab, a) => call(tab, function readProfile(url) { try { return globalThis.SourcerReader.readProfile(url); } catch (e) { return {failed: true, why: e.message}; } }, a.url)},
  // No role found: read up to 12 times more, then taken as none (worker.js profile).
  experience: {file: 'roles.js', polls: 14, poll: async (tab, a, n) => { const roles = await call(tab, function readRoles(url, left) { try { return globalThis.HiringplugRoles.readCurrentRoles(url, left); } catch { return []; } }, a.url, a.left); return roles.length || n >= 12 ? {roles} : {loading: true}; }},
  // Never worked there: said 3 times running (worker.js employment).
  employment: {file: 'reader.js', kind: 'experience', poll: (tab, a) => call(tab, function readJoined(url, company, id, names) { try { return globalThis.SourcerReader.readHRJoined(url, company, id, names); } catch (e) { return {failed: true, why: e.message}; } }, a.url, a.company_url, a.id, a.names),
    thrice: v => v.absent === true, answers: v => v.current !== null || v.absent === true},
  job_search: {file: 'reader.js', poll: (tab) => call(tab, function readJobs() { try { return globalThis.SourcerReader.readJobSearch(); } catch (e) { return {failed: true, why: e.message}; } })},
  // The ad's text may come after its title: waited for 8 polls; the card alone is given at the end, without a text.
  job_ad: {file: 'reader.js', polls: 10, poll: async (tab, a, n) => { const v = await call(tab, function readAd(url) { try { return globalThis.SourcerReader.readJobPick(url); } catch (e) { return {loading: true, why: e.message}; } }, a.url);
    return v.loading || (!v.from_card && (v.description || n >= 8)) ? v : v.from_card && n >= 9 ? {...v, description: ''} : {loading: true}; }},
  // No part of the companion asks for this one (CV Studio's reader has it).
  recruiter: {file: 'reader.js', poll: tab => call(tab, function readRecruiter() { try { const v = globalThis.SourcerReader.readSearch('recruiter'); return v.profiles.length || v.empty ? {people: v.profiles} : {loading: true}; } catch (e) { return {failed: true, why: e.message}; } })},
  profile_pdf: {file: 'pdf.js', polls: 14, poll: (tab, a) => call(tab, function pressPdf(url) { globalThis.__drill.clock += 1300; try { return globalThis.HiringplugPdf.saveToPdf(url); } catch (e) { return {failed: true, why: e.message}; } }, a.url)},
};
const REDRAWS = 2;
const pressed = tab => call(tab, function pressedSoFar() { return globalThis.__drill.pressed; });
const same = () => { let before = '', n = 0; return v => { const now = JSON.stringify(v); n = now === before ? n + 1 : 1; before = now; return n >= SAME; }; };

/** Puts files into the page and polls (n) until answer(value, n) gives an outcome, drawing the page's next step before each poll. */
async function polled(tab, page, files, polls, one) {
  await tab.run(stage, NOW);
  await tab.eval(files);
  let last = {};
  // A page drawn in steps shows each for one poll; one that answers nothing once it is whole is read a few times more.
  const most = Math.max(polls, 4) + page.steps.length - 1;
  for (let n = 0; n < most; n++) {
    if (n && n < page.steps.length) { await tab.draw(page.steps[n]); await tab.run(stage, NOW); }
    const got = await one(n, last);
    if (got.done) return {...got.done, polls: n + 1};
    last = got;
  }
  return {refused: last.why || 'nothing found', polls: most};
}

export async function today(tab, page, also = []) {
  const ask = ASK[page.read], settled = same();
  let redraws = 0, absent = 0;
  const got = await polled(tab, page, [...(also.length ? [bundle(...also)] : []), bundle(ask.file)].join('\n;\n'), ask.polls || 4, async n => {
    const v = await ask.poll(tab, page.asked, n);
    if (v?.blocked) return {done: {refused: v.blocked}};
    if (v?.failed) return redraws++ < REDRAWS ? {why: v.why} : {done: {refused: v.why}};
    const took = await tab.run(function takeFind() { return globalThis.HyplugFind.take(); });
    if (!v || v.loading) { absent = 0; return {why: v?.changed ? 'the page changed' : v?.conflict ? 'numbers disagree' : v?.company_ids ? 'a group of pages' : v?.why || v?.wait_stage || v?.wait || v?.wait_reason || v?.step || 'still loading'}; }
    if (ask.thrice?.(v) && ++absent < 3) return {why: 'not 3 times yet'};
    if (took.rescued && !settled(v)) return {why: 'not the same yet'};
    if (ask.answers && !ask.answers(v)) return {done: {refused: 'unclear'}};
    const why = checks.hyplugReadChecks.right(ask.kind || page.read, v);
    if (why && (took.rescued || took.served)) return {done: {refused: why}};
    return {done: {value: ask.finish ? ask.finish(v) : v, ...(why ? {doubted: why} : {}), ...(took.rescued ? {rescued: true} : {})}};
  });
  return page.read === 'profile_pdf' ? withPresses(tab, got) : got;
}
async function withPresses(tab, got) {
  const list = await pressed(tab);
  return got.value ? {...got, value: {...got.value, pressed: list}, pressed: list} : {...got, pressed: list};
}

export async function second(tab, page) {
  // Pressed, not read: today's steps, held to the profile's own top part as the second way knows it (pdf.js).
  if (page.read === 'profile_pdf') return today(tab, page, SECOND.files);
  const ask = ASK[page.read], settled = same();
  return polled(tab, page, bundle(...SECOND.files), SAME + 1, async n => {
    const v = await SECOND.poll(tab, page, n);
    if (v?.refused) return {why: v.refused};
    if (!v || v.loading || !settled(v)) return {why: v?.why || 'still loading'};
    return {done: {value: ask.finish ? ask.finish(v) : v, rescued: true, by: 'second'}};
  });
}

/**
 * What the worker does (secondway.js): today's answer held against the second way's, on the page as it was then and,
 * where they differ, on the page whole; where today's gives none, the second's. open(): a tab with the page as it was, whole.
 */
export async function both(tab, page, open) {
  if (page.read === 'profile_pdf') return today(tab, page, SECOND.files);
  const first = await today(tab, page), whole = page.steps.length > 1 ? {...page, steps: page.steps.slice(-1)} : page;
  if (first.value) { // one look at the page as today's reader answered on it: the same, or not sure, is today's answer
    await tab.eval(bundle(...SECOND.files));
    const glance = await SECOND.poll(tab, page);
    const agree = glance?.refused ? !first.doubted : !!glance && !glance.loading && checks.hyplugSecondWay.weigh(page.read, first.value, glance, page.asked).by === 'today';
    if (agree) return {...first, value: checks.hyplugSecondWay.weigh(page.read, first.value, null).value};
  }
  const again = await open(whole);
  try {
    const wrong = value => checks.hyplugSecondWay.wrong(ASK[page.read].kind || page.read, value, page.asked);
    if (!first.value) { const got = await second(again, whole); return got.value && !wrong(got.value) ? got : first; }
    // The page as it is by then, read once more by today's reader, as settle() does.
    let now = first;
    if (page.steps.length > 1) { const later = await open(whole); try { now = await today(later, whole); } finally { await later.close(); } }
    const mine = now.value ? now : first;
    const other = await second(again, whole), ask = ASK[page.read];
    if (!other.value) return other.partial ? {refused: other.refused} : {...mine, value: checks.hyplugSecondWay.weigh(page.read, mine.value, null).value};
    const {by, value} = checks.hyplugSecondWay.weigh(page.read, mine.value, other.value, page.asked);
    if (by === 'today') return mine;
    if (by === 'neither') return {refused: 'the two ways do not agree'};
    return wrong(value) ? mine : {value: ask.finish ? ask.finish(value) : value, rescued: true, by: 'second'};
  } finally { await again.close(); }
}
export const WAYS = {today: (tab, page) => today(tab, page), second, both};
