// LinkedIn's older layout (until late 2026), as the companion's own tests draw it: headings h1 and h2, classes that say
// what a thing is (artdeco, entity-result, jobs-...), lists of li. Made-up pages; the meanings (m) are in pieces.mjs.
import {ORIGIN, co, person} from './models.mjs';
import {DEGREE, bar, button, chat, connectionWords, counted, dialog, dots, facts, icon, jobsLink, more, mutualWords, named, peopleLink, rangeWords, tabs} from './pieces.mjs';
import {h} from './tree.mjs';

const cls = c => c;
const div = (c, ...kids) => h('div', {class: c}, ...kids);
const shown = words => h('span', {'aria-hidden': 'true'}, words);

function sideBlock(block, withFacts) {
  return h('section', {class: 'artdeco-card', m: {part: block.head}}, h('h2', {class: 'text-heading-large', m: {head: true}}, block.head), h('ul', null,
    (block.companies || []).map(c => h('li', null, h('a', {href: co(c.slug)}, h('img', {alt: `${c.name} logo`, src: 'data:,'})), h('a', {href: co(c.slug)}, c.name), c.note ? h('span', null, c.note) : null, div('t-12', c.industry),
      counted('450 employees', [c.number]), counted(connectionWords, [c.number], {network: true}), withFacts ? facts('dl', [['Industry', c.industry], ['Headquarters', c.place]]) : null, button('Follow'))),
    (block.people || []).map(p => h('li', null, h('a', {href: person(p.slug)}, h('img', {alt: p.name, src: 'data:,'}), h('span', null, p.name)), h('span', null, `• ${p.degree}`), div('t-14', p.title), button('Connect')))));
}
const frame = (model, main, before = []) => h('body', null, bar(cls), before, div('scaffold-layout__row',
  h('main', {class: 'scaffold-layout__main', id: 'main', m: {core: true}}, main, (model.below || []).map(b => sideBlock(b, model.sideFacts))),
  h('aside', {class: 'scaffold-layout__aside', m: {side: true}}, model.side.map(b => sideBlock(b, model.sideFacts)))),
model.dialog ? dialog(model.dialog, !model.company) : null, chat(cls));

function companyTop(m, tab) {
  const c = m.company, url = co(c.slug);
  return h('section', {class: 'org-top-card artdeco-card'}, h('a', {href: url}, h('img', {alt: `${c.name} logo`, src: 'data:,'})),
    h('h1', {class: 'org-top-card-summary__title', m: {name: c.name}}, c.name), h('p', {class: 'org-top-card-summary__tagline'}, 'On time, every time'),
    div('org-top-card-summary-info-list', div('', c.industry), div('', c.place), div('', m.followers), div('', counted(m.employees, m.size))),
    m.here ? h('a', {class: 'org-top-card-secondary-content__connections', href: peopleLink(m.here, {http: m.httpHere, network: true}), m: {late: true}}, h('span', null, connectionWords)) : null,
    button('Follow'), button('Message'), h('nav', {'aria-label': 'Organization’s page navigation'}, h('ul', null, tabs(url, tab))));
}
const personCard = p => h('li', {class: 'org-people-profile-card'}, h('a', {href: person(p.slug)}, h('img', {alt: p.name, src: 'data:,'})), h('a', {href: person(p.slug)}, div('org-people-profile-card__profile-title', p.name)),
  h('span', null, `• ${p.degree || '2nd'}`), div('t-14', p.title), p.mutual?.length ? div('t-12', mutualWords([p.mutual].flat())) : null, button('Connect'));

const company_people = m => frame(m, [companyTop(m, 'People'),
  h('section', {class: 'artdeco-card org-people-highlights'}, h('h2', null, 'People highlights'), h('p', null, '2 connections'), h('p', null, `60 employees work in ${m.company.place.split(',')[0]}`)),
  div('artdeco-card org-people', h('h2', {m: {late: true}}, counted(`${m.count} associated members`, m.members)), h('input', {placeholder: 'Search employees by title, keyword or school'}),
    h('h3', null, 'Where they live'), h('ul', null, h('li', null, 'Shah Alam 120'), h('li', null, 'Klang 40')), h('h3', null, 'What they do'), h('ul', null, h('li', null, 'Operations 140'), h('li', null, 'Sales 60')),
    h('h2', null, 'People you may know'), h('ul', {m: {list: true}}, m.staff.map(personCard))),
  m.rival ? h('section', {class: 'artdeco-card'}, h('p', null, m.rival.name), h('p', null, m.rival.industry), counted(m.rival.words, [m.rival.number])) : null,
  m.openings ? h('section', {class: 'artdeco-card'}, h('h2', null, 'Recently posted jobs'), h('a', {href: jobsLink(m.openings)}, 'See all 12 jobs')) : null]);

const company_about = m => frame(m, [companyTop(m, 'About'), h('section', {class: 'artdeco-card org-page-details-module__card-spacing'}, h('h2', null, 'Overview'),
  m.overview ? h('p', {class: 'break-words white-space-pre-wrap'}, m.overview) : null,
  facts('dl', Object.entries(m.facts), `${m.count} associated members`, m.size))]);

const search_company = r => h('li', {class: 'reusable-search__result-container', m: {card: {url: r.url, name: r.name}}}, div('entity-result',
  h('a', {href: r.url, m: {picture: true}}, h('img', {alt: '', src: 'data:,'})),
  h('span', {class: 'entity-result__title-text'}, h('a', {href: `${r.url}?trk=search_result`, m: {title: true}}, named('span', r.name))),
  div('entity-result__primary-subtitle', r.line), div('entity-result__secondary-subtitle', '1K followers'), r.works ? h('p', {class: 'entity-result__summary'}, h('a', {href: person('dana-lim')}, r.works), ' works here') : null, button('Follow')));
const resultURL = r => `${ORIGIN}/${r.kind}/${r.slug}/`;
const company_search = m => frame(m, [m.empty ? h('section', null, h('h2', null, m.empty), h('p', null, 'Try shortening or rephrasing your search.')) : null, m.notice ? h('p', null, m.notice) : null,
  m.results.length ? h('ul', {class: 'reusable-search__entity-result-list', m: {list: true}}, m.results.map(r => search_company({...r, url: resultURL(r)}))) : null]);

const filterBar = m => div('search-reusables__filters-bar', [['People', 1], ['Malaysia', 1], [m.company.name, 1], ['Actively hiring'], ['1st'], ['2nd'], ['3rd+'], ['All filters'], ['Reset']]
  .map(([v, on]) => h('button', {type: 'button', class: `artdeco-pill${on ? ' artdeco-pill--selected' : ''}`}, v, on ? h('span', {'aria-hidden': 'true'}, '▾') : null)));
const pagination = (m, next = 'artdeco-pagination__button--next') => (m.pages > 1 ? div('artdeco-pagination', button('Previous', {disabled: m.page === 1}), h('ul', null, Array.from({length: m.pages}, (_, i) =>
  h('li', {class: 'artdeco-pagination__indicator--number'}, h('button', {type: 'button', 'aria-label': `Page ${i + 1}`, 'aria-current': i + 1 === m.page ? 'true' : null}, String(i + 1))))),
m.page === m.pages ? null : button('Next', {class: next, 'aria-label': 'Next'})) : null);

const personResult = (p, url, name = named('span', p.name)) => h('li', {class: 'reusable-search__result-container', m: {card: {url, name: p.name}}}, div('entity-result', url ? h('a', {href: url, m: {picture: true}}, h('img', {alt: '', src: 'data:,'})) : icon(),
  p.online ? h('span', {look: 'vh'}, 'Status is online') : null,
  h('span', {class: 'entity-result__title-text'}, url ? h('a', {href: `${url}?miniProfileUrn=urn%3Ali%3Afs_miniProfile%3AACo`, m: {title: true}}, name) : name),
  h('span', {class: 'entity-result__badge'}, shown(`• ${p.degree}`), h('span', {look: 'vh'}, DEGREE[p.degree])),
  div('entity-result__primary-subtitle', p.title), p.place ? div('entity-result__secondary-subtitle', p.place) : null, p.promoted ? h('span', null, 'Promoted') : null,
  p.mutual.length ? div('entity-result__insights', p.mutual.map(n => h('a', {href: person(n.toLowerCase().replace(/ /g, '-'))}, n)), ' and 3 other mutual connections') : null, button(p.act || 'Connect')));
const people_search = m => frame(m, [m.empty ? h('section', null, h('h2', null, m.empty), h('p', null, 'Try shortening or rephrasing your search.')) : h('div', {class: 'search-results-container'}, h('h2', null, `About ${m.people.length + 20} results`),
  h('ul', {class: 'reusable-search__entity-result-list', m: {list: true}}, m.people.map(p => personResult(p, p.slug ? person(p.slug) : ''))), pagination(m))], [filterBar(m)]);

const recruiterCard = p => { const url = `${ORIGIN}/talent/profile/${p.slug}`; return h('li', {class: 'artdeco-list__item', m: {card: {url, name: p.name}}}, h('article', {'data-test-candidate-card': true},
  h('a', {href: url, m: {picture: true}}, h('img', {alt: '', src: 'data:,'})), h('a', {href: `${url}?trk=x`, 'data-test-candidate-name': true, m: {title: true}}, named('span', p.name)), h('span', null, `• ${p.degree}`),
  div('t-14', p.title), div('t-12', p.place), p.mutual.length ? div('t-12', `${p.mutual[0]} is a mutual connection`) : null, button('Message'))); };
const recruiter = m => frame(m, [h('h1', null, '128 results'), h('ol', {m: {list: true}}, m.people.map(recruiterCard)), pagination(m)]);

const top = (m, tail) => h('section', {class: 'artdeco-card pv-top-card'}, div('pv-top-card__photo', h('img', {alt: m.name, src: 'data:,'})), named('h1', m.name, {class: 'text-heading-xlarge'}), m.pronouns ? h('span', {class: 'text-body-small'}, m.pronouns) : null, h('span', null, shown('• 2nd'), h('span', {look: 'vh'}, DEGREE['2nd'])),
  div('text-body-medium', m.headline), div('text-body-small', h('span', null, m.place), h('a', {href: `${person(m.slug)}/overlay/contact-info/`}, 'Contact info')), h('a', {href: `${ORIGIN}/search/results/people/?facetNetwork=%5B%22F%22%5D`}, mutualWords(m.mutual)), m.alone ? null : [button('Connect'), button('Message')], tail);
const item = (words, press) => div('artdeco-dropdown__item', h('div', {role: 'button', 'aria-label': words, m: {press}}, icon(), h('span', null, words)));
const roleLine = r => [h('span', {class: 'pvs-entity__caption-wrapper'}, rangeWords(r)), h('span', {class: 't-14'}, shown(r.place))];
function entry(e) {
  const link = kids => (e.company.slug ? h('a', {class: 'optional-action-target-wrapper', href: co(e.company.slug)}, kids) : div('', kids));
  const logo = e.logo ? h('img', {alt: `${e.company.name} logo`, src: 'data:,'}) : icon();
  const li = kids => h('li', {class: 'pvs-list__paged-list-item artdeco-list__item'}, kids);
  if (e.roles.length > 1) {
    return li([link(logo), link([div('t-bold', shown(e.company.name)), h('span', {class: 't-14'}, shown(e.inAll || 'Full-time · 7 yrs 8 mos')), e.place ? h('span', {class: 't-14'}, shown(e.place)) : null]), h('ul', {m: {list: true}}, e.roles.map(r => h('li', null, link([div('t-bold', shown(r.title)), roleLine(r)]), r.text ? h('p', null, r.text) : null)))]);
  }
  const r = e.roles[0];
  return li([link(logo), div('', div('t-bold', shown(r.title)), h('span', {class: 't-14'}, shown(`${e.company.name} · ${r.type}`)), roleLine(r)), r.text ? h('p', null, r.text) : null]);
}
const experience = m => frame(m, [h('section', {class: 'artdeco-card', m: {part: 'Experience'}}, div('pv-profile-card__anchor', h('div', {id: 'experience'})), h('h2', {m: {head: true}}, 'Experience'), h('ul', {class: 'pvs-list', m: {list: true}}, m.entries.map(entry)))]);
const post = m => h('div', {class: 'feed-shared-update-v2', 'data-urn': 'urn:li:activity:1'}, h('a', {href: person(m.slug)}, m.name), button('More', {'aria-label': 'More', m: {press: 'post', words: 'More'}}), h('p', null, 'We are hiring drivers this month. Thank you all!'));
const profile = m => frame(m, [top(m, m.read === 'profile_pdf' ? more('More actions', item, m.noPdf) : button('More', {'aria-label': 'More actions'})),
  h('section', {class: 'artdeco-card', m: {part: 'About'}}, h('h2', {m: {head: true}}, 'About'), h('p', {m: {late: true}}, m.about)), m.post ? post(m) : null,
  h('section', {class: 'artdeco-card', m: {part: 'Experience'}}, h('h2', {m: {head: true}}, 'Experience'), h('ul', null, m.entries.map(entry)))]);

const jobCard = j => { const url = `${ORIGIN}/jobs/view/${j.id}/`; return h('li', {class: 'jobs-search-results__list-item', m: {card: {url, name: j.title}}}, div('job-card-container', h('img', {alt: '', src: 'data:,'}),
  h('a', {class: 'job-card-list__title--link', href: `${url}?refId=abc&trackingId=xyz%3D%3D`, m: {title: true}}, named('span', j.title), j.verified ? icon('Verified job') : null),
  div('artdeco-entity-lockup__subtitle', h('a', {href: co(j.company.slug)}, j.company.name)), h('ul', null, h('li', {class: 'job-card-container__metadata-item'}, j.place)),
  h('ul', null, j.viewed ? h('li', null, 'Viewed') : null, j.promoted ? h('li', null, 'Promoted') : null, h('li', null, h('time', null, j.ago)), h('li', null, 'Easy Apply')))); };
const similar = m => h('section', {m: {part: 'Similar jobs'}}, h('h2', {m: {head: true}}, 'Similar jobs'), h('ul', null, m.similar.map(j => h('li', null, h('a', {href: `${ORIGIN}/jobs/view/${j.id}/`}, j.title), div('', j.company.name), div('', j.place), h('time', null, j.ago)))));
function adPanel(m, j, lines) {
  return [h('div', {class: 'job-details-jobs-unified-top-card__container--two-pane'}, div('job-details-jobs-unified-top-card__company-name', j.company.slug ? h('a', {href: `${co(j.company.slug)}life`}, j.company.name) : h('span', null, j.company.name)),
    div('job-details-jobs-unified-top-card__job-title', h('h1', null, h('a', {href: `${ORIGIN}/jobs/view/${j.id}/?alternateChannel=search`, m: {title: true}}, named('span', j.title)))),
    div('job-details-jobs-unified-top-card__primary-description-container', dots([h('span', {class: 'tvm__text'}, j.place), h('span', {class: 'tvm__text'}, j.ago), h('span', {class: 'tvm__text'}, m.applicants || '40 applicants')], 'span')),
    m.closed ? h('p', null, 'No longer accepting applications') : [button('Easy Apply'), button('Save')]),
  m.hirer ? h('section', {m: {part: 'Meet the hiring team'}}, h('h2', {m: {head: true}}, 'Meet the hiring team'), h('a', {href: person(m.hirer.slug)}, m.hirer.name), h('p', null, m.hirer.title)) : null,
  lines ? h('div', {id: 'job-details', class: 'jobs-description__content', m: {late: true}}, h('h2', null, 'About the job'), h('p', null, lines[0]), h('p', null, lines[1]), h('ul', null, lines.slice(2).map(l => h('li', null, l)))) : null,
  h('section', {m: {part: 'About the company'}}, h('h2', {m: {head: true}}, 'About the company'), j.company.slug ? h('a', {href: co(j.company.slug)}, j.company.name) : h('p', null, j.company.name), h('p', null, '49K followers'), button('Follow')), similar(m)];
}
const job_ad = m => h('body', null, bar(cls), h('main', {id: 'main', m: {core: true}}, div('jobs-details', adPanel(m, m.job, m.lines)), div('job-alert', h('p', null, 'Set alert for similar jobs'))), chat(cls));
const job_search = m => h('body', null, bar(cls), h('main', {id: 'main', m: {core: true}}, div('scaffold-layout__list', h('header', null, h('h1', null, 'manager in Malaysia'), h('span', null, m.jobs.length ? '1,204 results' : '0 results')),
  m.empty ? h('h2', null, m.empty) : h('div', {class: 'jobs-search-results-list'}, h('ul', {m: {list: true}}, m.jobs.map(jobCard)), pagination(m).kids.length ? div('jobs-search-pagination', pagination(m, 'jobs-search-pagination__button--next').kids) : null)),
h('div', {class: 'jobs-search__job-details--container', m: {side: true}}, m.shown ? adPanel(m, m.shown, ['Lead a small team.', 'Work with us.', 'English and Malay']) : similar(m))), chat(cls));

export const older = {company_people, company_about, company_search, people_search, recruiter, profile, profile_pdf: profile, experience, employment: experience, job_search, job_ad};
