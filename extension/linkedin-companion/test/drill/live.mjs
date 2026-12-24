// The drill through the companion's real worker (1.27.0): a drill page as the page LinkedIn shows in the tab the worker
// opens (livetab.mjs), read by the worker's own polling, checks and counting (readtab.js). Slower than ways.mjs, which
// it is held against (drill.test.mjs); use it to see what a recruiter gets, and what HyPlug is told, once a way of
// reading is wired into the worker.
//
// throughWorker(page) → {value} or {refused: message}, with told: what the companion counted for HyPlug
// ({reads: {read: {worked, failed}}, ...}). Reads the worker can be asked in one message: ACTIONS.
import {op, plain} from '../browser.mjs';
import {liveBrowser} from '../livetab.mjs';
import {settle} from '../page.mjs';
import {NOW} from './models.mjs';
import {drawn, stage} from './stage.mjs';

export const ACTIONS = {
  company_people: {ask: a => ['companyId', {company_url: a.url}], value: r => ({company_id: r.company_id, company_name: r.company_name})},
  people_search: {ask: (a, p) => ['peoplePage', {company_id: a.pinned.company_id, company_name: a.company, geo_id: a.pinned.geo_id, country: a.country, query: 'hr', keywords: a.keywords, page: Number(new URL(p.url).searchParams.get('page')) || 1}], value: r => ({people: r.people, hasNext: r.has_next})},
  company_about: {ask: a => ['companyAbout', {company_url: a.url}], value: r => r},
  company_search: {ask: a => ['companySearch', {name: a.name}], value: r => r},
  employment: {ask: a => ['employment', {url: a.url, company_url: a.company_url, company_id: a.id, company_names: a.names}],
    value: r => ({joined: r.joined, left: r.left, current: r.current, ...(r.matched_by_name ? {by_name: true} : {})})},
  job_ad: {ask: a => ['jobAdRead', {url: a.url}], open: a => [{id: 50, url: `${a.url}/`}], value: r => r},
};

export async function throughWorker(page) {
  const action = ACTIONS[page.read];
  if (!action) throw Error(`The worker is not asked for ${page.read} in one message.`);
  const put = window => {
    window.performance.getEntriesByType = () => [{name: page.loaded || page.url}]; // as stage.mjs
    drawn(window, page.classes); window.eval(`(${stage.toString()})(${NOW})`);
  };
  const draw = (window, n) => {
    if (!n || n >= page.steps.length) return;
    const next = new window.DOMParser().parseFromString(page.steps[n], 'text/html');
    window.document.title = next.title;
    window.document.body.replaceChildren(...[...next.body.childNodes].map(k => window.document.adoptNode(k)));
    window.eval(`(${stage.toString()})(${NOW})`);
  };
  const b = liveBrowser({html: () => page.steps[0], ready: put, draw, ...(action.open ? {open: action.open(page.asked)} : {})});
  await settle(20);
  const [name, args] = action.ask(page.asked, page);
  const got = plain(await b.send({action: name, args: {operation_id: op, ...args}}));
  const told = plain(b.context.hyplugPageLocations.counts());
  // "Never worked there" is told as an error too: for the drill it is an answer (ways.mjs employment).
  if (page.read === 'employment' && /shows no role at this company/.test(got.error || '')) return {value: {absent: true}, told};
  return got.error === undefined ? {value: action.value(got.result), told} : {refused: got.error, told};
}
