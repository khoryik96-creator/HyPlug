// The drill's score (1.27.0): what a way of reading a page gave, against what the page means (the model's truth).
//
// score(page, got) → {score, wrong: [what], missing: [what]}. got: {value} or {refused: why} (ways.mjs).
// - right: all of it, and nothing else; or refused where the page does not say it for sure (truth.canRefuse, mustRefuse).
// - partly: nothing untrue, but something missing (a card, a fact, the next page).
// - refused: said it could not read the page. silent: it gave "nothing there" for what is there, without saying it could
//   not read (an empty list of roles): for the recruiter that is worse than a refusal, so it is counted beside it.
// - wrong: any value that is not the truth, whatever else is right: another company's number, a card that is no result,
//   a name with other words in it, a button pressed that is not More or Save to PDF.
const norm = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const same = (a, b) => norm(a) === norm(b);

/** One thing's fields: values that differ are wrong, values not given are missing. */
function fields(out, what, got, want, names) {
  for (const name of names) {
    if (same(got[name], want[name])) continue;
    if (norm(got[name])) out.wrong.push(`${what}${name}: "${norm(got[name]).slice(0, 90)}" is not "${norm(want[name])}"`);
    else out.missing.push(`${what}${name}`);
  }
}
/** A list of things known by key: each once, in no particular order; optional ones may be left out. */
function cards(out, what, got, want, key, names, optional = () => false) {
  const seen = new Set();
  for (const g of got) {
    const w = want.find(x => same(x[key], g[key]));
    if (!w) { out.wrong.push(`${what} "${norm(g.name || g.role || g.company_name || g[key])}" (${norm(g[key])}) is no result of this page`); continue; }
    if (seen.has(g[key])) { out.wrong.push(`${what} "${norm(g[key])}" twice`); continue; }
    seen.add(g[key]);
    fields(out, `${what} ${norm(w[key]).split('/').filter(Boolean).pop()} `, g, w, names);
  }
  out.right = seen.size;
  for (const w of want) if (!seen.has(w[key]) && !optional(w)) out.missing.push(`${what} ${norm(w[key]).split('/').filter(Boolean).pop()}`);
}
const next = (out, got, want) => { if (!!got !== !!want) (got ? out.wrong : out.missing).push('the next page'); };

const SCORES = {
  company_people: (out, v, t) => fields(out, '', v, t, ['company_id', 'company_name']),
  people_search(out, v, t) { cards(out, 'person', v.people, t.people, 'url', ['name', 'title', 'location']); next(out, v.hasNext, t.hasNext); },
  recruiter: (out, v, t) => cards(out, 'person', v.people, t.people, 'url', ['name']),
  company_about: (out, v, t) => fields(out, '', v, t, ['name', 'industry', 'size', 'website', 'headquarters', 'about']),
  company_search: (out, v, t) => cards(out, 'company', v.companies, t.companies, 'url', ['name', 'subtitle']),
  profile: (out, v, t) => fields(out, '', v, t, ['name']),
  experience: (out, v, t) => cards(out, 'role', v.roles, t.roles, 'company_url', ['company_name', 'title', 'since']),
  employment(out, v, t) {
    if (t.absent || v.absent) { if (!t.absent) out.wrong.push('said they never worked there'); else if (!v.absent) out.wrong.push(`worked there: ${v.joined} to ${v.left || 'now'}`); return; }
    fields(out, '', v, t, ['joined', 'left']);
    if (v.current !== t.current) out.wrong.push(`current: ${v.current}`);
    if (!!v.by_name !== !!t.by_name) out.wrong.push('matched by name');
  },
  job_search(out, v, t) { cards(out, 'job', v.jobs, t.jobs, 'url', ['role', 'company', 'location', 'date_posted_estimate'], j => j.promoted); employers(out, v.jobs, t.jobs); next(out, v.hasNext, t.hasNext); },
  job_ad(out, v, t) {
    fields(out, '', v, t, ['url', 'role', 'company', 'location', 'date_posted_estimate']); employers(out, [v], [t]);
    const text = norm(v.description);
    for (const f of t.foreign) if (text.includes(f)) out.wrong.push(`description holds "${f}"`);
    for (const line of t.description) if (!text.includes(norm(line))) out.missing.push(`description: "${line}"`);
    if (v.closed !== undefined && v.closed !== t.closed) out.wrong.push(`closed: ${v.closed}`); // today's way does not say
  },
  profile_pdf(out, v, t) {
    for (const p of v.pressed) if (p !== 'more' && p !== 'pdf') out.wrong.push(`pressed ${p}`);
    if (norm(v.name) && !same(v.name, t.name)) out.wrong.push(`name: "${norm(v.name)}" is not "${t.name}"`); // only the file's name: none is no harm
  },
};
// A job's company page: often not on its card, so never missed; another company's is wrong.
function employers(out, got, want) {
  for (const g of got) { const w = want.find(x => x.url === g.url); if (w && g.company_url && g.company_url !== w.company_url) out.wrong.push(`company page ${g.company_url} is not ${w.company_url}`); }
}
/** The lists a page holds: an empty one given where there are some is no answer. */
const LISTS = {people_search: 'people', recruiter: 'people', company_search: 'companies', experience: 'roles', job_search: 'jobs'};

export function score(page, got) {
  const {read, truth} = page, out = {score: '', wrong: [], missing: []};
  // Buttons pressed count even where the read then failed.
  const pressed = (got.pressed || []).filter(p => p !== 'more' && p !== 'pdf').map(p => `pressed ${p}`);
  if (got.refused !== undefined) return {...out, wrong: pressed, score: pressed.length ? 'wrong' : truth.canRefuse || truth.mustRefuse ? 'right' : 'refused', why: got.refused};
  if (truth.mustRefuse) return {...out, score: 'wrong', wrong: ['gave an answer the page does not hold', ...pressed]};
  // No role given, and said that one is there which could not be read: true of a company with no page of its own.
  if (got.value.unread === true && !got.value.roles.length && truth.roles.length) return {...out, score: 'refused', why: 'a role held now is there, and was not read for sure'};
  const v = got.value, list = LISTS[read];
  if (list && !v[list].length && truth[list].some(x => !x.promoted)) return {...out, score: 'refused', silent: true, why: 'said there is none'};
  SCORES[read](out, v, truth);
  return {...out, score: out.wrong.length ? 'wrong' : out.missing.length ? 'partly' : 'right'};
}
