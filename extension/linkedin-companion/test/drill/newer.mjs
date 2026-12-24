// LinkedIn's newer layout (December 2026), as a private sample of one page and the companion's own tests show it: no
// h1; hashed classes; componentkey; the top card's name an h2, one section around the whole page; facts and cards as
// paragraphs; a person's card one link with the name a "link" span; a job's card a button that holds its number.
// Where no sample shows a page (the profile, a companies search, Recruiter), it is drawn in the same manner. Made-up.
import {ORIGIN, co, person} from './models.mjs';
import {bar, button, chat, connectionWords, counted, dialog, dots, facts, icon, jobsLink, more, mutualWords, named, rangeWords, tabs} from './pieces.mjs';
import {h, hash} from './tree.mjs';

const cls = c => `f2${hash(c).toString(36).slice(0, 4)} f2okfd`;
const div = (...kids) => h('div', {class: cls('div')}, ...kids);
const p = (...kids) => h('p', {class: cls('p')}, ...kids);
const key = text => `${hash(text).toString(16)}-4f53-ab18`;
const linkSpan = (words, m) => h('span', {role: 'link', tabindex: '0', m}, words);
const picture = alt => h('figure', {'aria-hidden': 'true'}, h('img', {alt: alt || '', src: 'data:,'}));
const items = (list, m = {}) => h('div', {role: 'list', m: {list: true, ...m}}, list);
const item = (kids, m) => div(h('div', {role: 'listitem', m}, kids), h('hr', {role: 'presentation'}));

function sideBlock(block, withFacts) {
  return h('section', {componentkey: key(block.head), m: {part: block.head}}, h('h2', {class: cls('h2'), m: {head: true}}, block.head), h('div', {role: 'list'},
    (block.companies || []).map(c => item([div(h('a', {href: co(c.slug)}, picture(), p(c.name))), c.note ? p(c.note) : null, p(c.industry), p(counted('450 employees', [c.number])), p(counted(connectionWords, [c.number], {network: true})),
      withFacts ? facts('rows', [['Industry', c.industry], ['Headquarters', c.place]]) : null, button('Follow')])),
    (block.people || []).map(x => item([h('a', {href: person(x.slug)}, picture(), p(h('span', null, x.name), h('span', null, `• ${x.degree}`)), p(x.title)), button('Connect')]))));
}
const frame = (model, main, before = []) => h('body', null, bar(cls), before, h('main', {id: 'workspace', class: cls('main')},
  h('section', {'aria-label': 'Primary content', class: cls('section'), m: {core: true}}, main, (model.below || []).map(b => sideBlock(b, model.sideFacts))),
  h('aside', {'aria-label': 'Secondary content', m: {side: true}}, model.side.map(b => sideBlock(b, model.sideFacts)))),
model.dialog ? dialog(model.dialog, !model.company) : null, chat(cls));

function companyTop(m, tab) {
  const c = m.company;
  return [h('div', {componentkey: `pages.topCard.${c.number}`}, div(div(picture()), div(named('h2', c.name, {class: cls('h2')}), h('a', {href: `${ORIGIN}/`}, icon('Verified page.'))),
    div(dots([p(c.industry), p(c.place), p(m.followers), p(counted(m.employees, m.size))], 'p')), div(p(h('span', null, m.here ? counted(connectionWords, m.here, {http: m.httpHere, network: true}) : null))),
    button('Follow', {'aria-label': `Follow ${c.name}`}), button('Message'))),
  h('nav', null, h('ul', null, tabs(co(c.slug), tab)))];
}
const lazy = (...kids) => h('div', {'data-testid': 'lazy-column', componentkey: key('lazy')}, ...kids);
const staff = x => item([h('a', {href: person(x.slug)}, picture(), p(linkSpan(x.name)), p(x.title)), x.mutual ? p(mutualWords([x.mutual])) : null, button('Connect', {'aria-label': `Invite ${x.name} to connect`})]);
const company_people = m => frame(m, [companyTop(m, 'People'), lazy(div(h('h2', null, 'People highlights'), p('22 connections')),
  div(h('h2', {m: {late: true}}, counted(`${m.count} associated members`, m.members)), h('input', {placeholder: 'Search associated members by keyword'}), div(p('Where they live'), p('Shah Alam 120')), div(p('What they do'), p('Operations 140')),
    h('h2', null, 'People you may know'), items(m.staff.map(staff))),
  m.rival ? div(p(m.rival.name), p(m.rival.industry), p(counted(m.rival.words, [m.rival.number]))) : null,
  m.openings ? div(h('h2', null, 'Recently posted jobs'), h('a', {href: jobsLink(m.openings)}, p('See all 12 jobs'))) : null)]);
const company_about = m => frame(m, [companyTop(m, 'About'), lazy(div(div(h('h2', null, 'Overview')), div(m.overview ? div(p(m.overview)) : null, facts('rows', Object.entries(m.facts), `${m.count} associated members`, m.size))))]);

const result = r => { const url = `${ORIGIN}/${r.kind}/${r.slug}/`; return item([h('a', {href: url, m: {picture: true}}, picture()),
  div(p(h('a', {href: `${url}?trk=search`, m: {title: true}}, named('span', r.name))), p(r.line), p('1K followers'), r.works ? p(h('a', {href: person('dana-lim')}, r.works), ' works here') : null), button('Follow')], {card: {url, name: r.name}}); };
const noResult = m => div(h('h2', null, m.empty), p('Try shortening or rephrasing your search.'));
const company_search = m => frame(m, [lazy(m.empty ? noResult(m) : null, m.notice ? p(m.notice) : null, m.results.length ? h('div', {componentkey: 'SearchResults_Companies'}, items(m.results.map(result))) : null)]);

const label = (v, i) => h('label', {class: cls('label'), for: `f${i}`}, v, icon());
const filterBar = m => h('div', {componentkey: 'SearchResults_SearchResultsFilterBar'}, ['People', 'Malaysia', m.company.name].map(label), ['Actively hiring', '1st', '2nd', '3rd+', 'All filters', 'Reset'].map(v => h('button', {type: 'button'}, v)));
const pages = m => (m.pages > 1 ? div(h('button', {'data-testid': `pagination-controls-prev-button-${m.page === 1 ? 'hidden' : 'visible'}`, type: 'button', look: m.page === 1 ? 'invisible' : ''}, h('span', null, 'Previous')),
  h('ul', {'data-testid': 'pagination-controls-list'}, Array.from({length: m.pages}, (_, i) => h('li', null, h('button', {type: 'button', 'aria-label': `Page ${i + 1}`, 'aria-current': i + 1 === m.page ? 'true' : 'false'}, h('span', null, String(i + 1)))))),
  h('button', {'data-testid': `pagination-controls-next-button-${m.page === m.pages ? 'hidden' : 'visible'}`, type: 'button', look: m.page === m.pages ? 'invisible' : ''}, h('span', null, 'Next'))) : null);
// A person: one link around the card, the others in it "link" spans.
function personCard(x, url) {
  const act = x.act || 'Connect';
  const inside = [div(picture(), div(p(url ? linkSpan(named('span', x.name), {title: true}) : named('span', x.name), x.premium ? icon('Premium') : null, x.verified ? icon('Verified') : null, h('span', null, h('span', null, `• ${x.degree}`))),
    div(p(h('span', null, x.title))), x.place ? div(p(h('span', null, x.place))) : null), div(button(act, {'aria-label': act === 'Connect' ? `Invite ${x.name} to connect` : `${act} ${x.name}`}))),
  x.online ? h('span', {look: 'vh'}, 'Status is online') : null, x.promoted ? p('Promoted') : null,
  x.mutual.length ? div(h('ul', {role: 'presentation'}, h('li', null, picture())), p(h('span', null, linkSpan(x.mutual[0]), ' & ', linkSpan('12 other mutual connections')))) : null];
  return item(url ? h('a', {href: `${url}?miniProfileUrn=urn`, componentkey: key(x.slug)}, inside) : div(inside), {card: {url, name: x.name, wide: !!url}});
}
const people_search = m => frame(m, [lazy(m.empty ? noResult(m) : [h('a', {href: `${ORIGIN}/talent/upsell`}, p('Search with Recruiter')),
  h('div', {componentkey: 'SearchResults_FirstResult_people'}, items(m.people.map(x => personCard(x, x.slug ? person(x.slug) : '')))), pages(m)])], [h('header', null, filterBar(m))]);
const recruiter = m => frame(m, [lazy(h('h2', null, '128 results'), items(m.people.map(x => { const url = `${ORIGIN}/talent/profile/${x.slug}`; return item([h('a', {href: url, m: {picture: true}}, picture()),
  div(p(h('a', {href: `${url}?trk=x`, m: {title: true}}, named('span', x.name)), h('span', null, `• ${x.degree}`)), p(x.title), p(x.place), x.mutual.length ? p(`${x.mutual[0]} is a mutual connection`) : null), button('Message')], {card: {url, name: x.name}}); })), pages(m))]);

const menuItem = (words, press) => h('div', {role: 'menuitem', componentkey: key(words), tabindex: '0', m: {press}}, icon(), p(h('span', null, words)));
const top = (m, tail) => h('section', {componentkey: 'com.linkedin.ProfileTopCard'}, div(picture(m.name)), div(p(h('span', {look: 'bold', m: {name: m.name}}, m.name)), m.pronouns ? p(m.pronouns) : null, icon('Verified'), p('· 2nd'), p(m.headline), p(h('span', null, m.place), ' · ', h('a', {href: `${person(m.slug)}/overlay/contact-info/`}, 'Contact info')),
  h('a', {href: `${ORIGIN}/search/results/people/?facetNetwork=%5B%22F%22%5D`}, p(mutualWords(m.mutual)))), m.alone ? null : [button('Connect'), button('Message')], tail);
function entry(e) {
  const link = (...kids) => (e.company.slug ? h('a', {href: co(e.company.slug)}, ...kids) : div(...kids));
  const logo = h('figure', null, h('img', {alt: e.logo ? `${e.company.name} logo` : '', src: 'data:,'}));
  const box = (...kids) => h('div', {componentkey: `entity-collection-item-${key(e.company.name + e.roles[0].title)}`}, ...kids);
  if (e.roles.length > 1) return box(link(logo), link(p(e.company.name), p(e.inAll || 'Full-time · 7 yrs 8 mos'), e.place ? p(e.place) : null), h('ul', {m: {list: true}}, e.roles.map(r => h('li', null, link(p(r.title), p(rangeWords(r)), p(r.place)), r.text ? p(r.text) : null))));
  const r = e.roles[0];
  return box(link(logo), link(p(r.title), p(`${e.company.name} · ${r.type}`), p(rangeWords(r)), p(r.place)), r.text ? p(r.text) : null);
}
const experience = m => frame(m, [h('section', {componentkey: 'com.linkedin.sdui.ExperienceDetailsSection', m: {part: 'Experience'}}, h('div', {componentkey: 'profileExperienceDetails_top_anchor'}), h('h2', {m: {head: true}}, 'Experience'), h('div', {m: {list: true}}, m.entries.map(entry)))]);
const post = m => h('div', {'data-urn': 'urn:li:activity:1', componentkey: key('post')}, h('a', {href: person(m.slug)}, p(m.name)), button('More', {'aria-label': 'More', m: {press: 'post', words: 'More'}}), p('We are hiring drivers this month. Thank you all!'));
const profile = m => frame(m, [top(m, m.read === 'profile_pdf' ? more('More', menuItem, m.noPdf) : button('More')), h('section', {m: {part: 'About'}}, h('h2', {m: {head: true}}, 'About'), h('p', {m: {late: true}}, m.about)), m.post ? post(m) : null,
  h('section', {m: {part: 'Experience'}}, h('h2', {m: {head: true}}, 'Experience'), m.entries.map(entry))]);

const metadata = (j, m) => p(h('span', null, j.place), ' · ', h('span', null, j.ago), ' · ', h('span', null, m?.applicants || '40 applicants'));
const similar = m => h('section', {m: {part: 'Similar jobs'}}, h('h2', {m: {head: true}}, 'Similar jobs'), m.similar.map(j => h('a', {href: `${ORIGIN}/jobs/view/${j.id}/`}, p(j.title), p(j.company.name), p(j.place), p(j.ago))));
const verified = j => (j.verified ? [h('span', {role: 'img', 'aria-label': 'Verified job'}, icon()), h('span', {look: 'vh'}, '(Verified job)')] : null);
// A job in the list: a button that holds the ad's number, with no link (redesigns that drop keys give it one).
const jobCard = j => h('div', {role: 'button', tabindex: '0', componentkey: `job-card-component-ref-${j.id}`, m: {card: {url: `${ORIGIN}/jobs/view/${j.id}/`, name: j.title, keyed: true}}}, picture(), div(h('p', null, named('span', j.title), verified(j)), p(j.company.name), p(j.place),
  j.viewed ? p('Viewed') : null, j.promoted ? p('Promoted') : null, p(j.ago), p('Easy Apply')));
function adPanel(m, j, lines, beside) {
  const title = beside ? h('a', {href: `${ORIGIN}/jobs/view/${j.id}/`, m: {title: true}}, named('span', j.title), verified(j)) : named('span', j.title);
  return [div(div(picture(), p(j.company.slug ? h('a', {href: `${co(j.company.slug)}life/`}, j.company.name) : j.company.name)), div(p(title)), metadata(j, m), m.closed ? p('No longer accepting applications') : [button('Easy Apply'), button('Save')]),
    m.hirer ? h('section', {m: {part: 'Meet the hiring team'}}, h('h2', {m: {head: true}}, 'Meet the hiring team'), h('a', {href: person(m.hirer.slug)}, p(m.hirer.name)), p(m.hirer.title)) : null,
    lines ? h('div', {componentkey: `JobDetails_AboutTheJob_${j.id}`, m: {late: true}}, h('h2', null, 'About the job'), p(lines[0]), p(lines[1]), h('ul', null, lines.slice(2).map(l => h('li', null, l)))) : null,
    h('section', {m: {part: 'About the company'}}, h('h2', {m: {head: true}}, 'About the company'), j.company.slug ? h('a', {href: co(j.company.slug)}, p(j.company.name)) : p(j.company.name), p('49K followers'), button('Follow')), similar(m)];
}
const job_ad = m => h('body', null, bar(cls), h('main', {id: 'workspace', m: {core: true}}, lazy(adPanel(m, m.job, m.lines, m.beside)), div(p('Set alert for similar jobs'))), chat(cls));
const pageButtons = m => { const nav = pages(m); return nav ? nav.kids.filter(k => k.tag !== 'button' || k.look !== 'invisible') : null; };
const job_search = m => h('body', null, bar(cls), h('div', {componentkey: 'searchResultsHeaderComponent'}, h('p', null, 'manager in Malaysia')), h('main', {id: 'workspace', m: {core: true}}, 
  h('div', {componentkey: 'SearchResultsMainContent'}, p(m.jobs.length ? '1,204 results' : '0 results'), m.empty ? h('h2', null, m.empty) : h('div', {m: {list: true}}, m.jobs.map(jobCard)), pageButtons(m)),
  h('div', {componentkey: 'JobDetailsPane', m: {side: true}}, m.shown ? adPanel(m, m.shown, ['Lead a small team.', 'Work with us.', 'English and Malay'], true) : similar(m))), chat(cls));

export const newer = {company_people, company_about, company_search, people_search, recruiter, profile, profile_pdf: profile, experience, employment: experience, job_search, job_ad};
