// What both of the drill's drawings share (1.27.0): LinkedIn's addresses as it writes them, its bar and chat list
// (with the reader's own name and others'), the side column's blocks, a dialog, a post, and the profile's More menu.
//
// Meanings a drawing gives an element (tree.mjs m), for the redesigns:
// - core: the page's own content (redrawn as skeleton, or in a web component); side: the side column; list: its kids
//   fill in one after another; late: drawn after the rest.
// - name: the element's only words are this name; title: a page's or card's name link; picture: a card's picture link.
// - card: {url, name}: one result. facts: the labels and values it lists (facts() draws them again another way).
// - part: a section named by its heading (Experience); its heading is marked head. words: a button's or tab's words.
import {BLUEWATER, CONTOH, ORIGIN, co, person} from './models.mjs';
import {h} from './tree.mjs';

const list = ids => encodeURIComponent(JSON.stringify(ids));
/** A people search at these companies, as a company's page links to it. */
export const peopleLink = (ids, {http = false, network = false} = {}) =>
  `${http ? 'http' : 'https'}://www.linkedin.com/search/results/people/?currentCompany=${list(ids)}${network ? `&network=${list(['F'])}` : ''}&origin=COMPANY_PAGE_CANNED_SEARCH`;
export const jobsLink = ids => `${ORIGIN}/jobs/search/?f_C=${ids.join('%2C')}&origin=COMPANY_PAGE_JOBS_CLUSTER_EXPANSION`;
/** Words that may link to people: a link when the page's link holds numbers, else words alone. */
export const counted = (words, ids, options) => (ids ? h('a', {href: peopleLink(ids, options), m: {late: true}}, words) : h('span', null, words));
export const named = (tag, name, attrs = {}) => h(tag, {...attrs, m: {...attrs.m, name}}, name);
export const button = (words, attrs = {}) => h('button', {type: 'button', ...attrs, m: {...attrs.m, words}}, words);
export const icon = label => h('svg', label ? {role: 'img', 'aria-label': label} : {'aria-hidden': 'true'});
export const TABS = ['Home', 'About', 'Posts', 'Jobs', 'People', 'Insights'];
export const tabs = (url, chosen) => TABS.map(t => h('li', null, h('a', {href: url + (t === 'Home' ? '' : `${t.toLowerCase()}/`), 'aria-current': t === chosen ? 'page' : null, m: {words: t}}, t)));

/** The site's own bar: its pages, and the reader (the recruiter signed in). */
export const bar = cls => h('header', {class: cls('global-nav')}, h('nav', {'aria-label': 'Primary Navigation'}, h('ul', null,
  [['Home', '/feed/'], ['My Network', '/mynetwork/'], ['Jobs', '/jobs/'], ['Messaging', '/messaging/'], ['Notifications', '/notifications/']].map(([t, to]) => h('li', null, h('a', {href: ORIGIN + to}, h('span', null, t)))),
  h('li', null, h('a', {href: person('bea-lim')}, h('img', {alt: 'Bea Lim', src: 'data:,'}), h('span', null, 'Me'))), h('li', null, button('More', {m: {press: 'bar'}})))));
/** The chat list at the foot of every page. */
export const chat = cls => h('div', {class: cls('msg-overlay-list-bubble'), role: 'complementary', 'aria-label': 'Messaging'}, h('div', null, h('span', null, 'Messaging')),
  h('div', null, h('a', {href: `${ORIGIN}/messaging/thread/2-x/`}, h('h3', null, 'Farah Aziz'), h('p', null, 'You: Thank you, see you on Monday'))));
/** A dialog left open, about another company or person. */
export const dialog = (about, isPerson) => h('div', {role: 'dialog', 'aria-label': 'Verified page'}, h('h1', null, about.name),
  h('a', {href: isPerson ? person(about.slug) : co(about.slug)}, isPerson ? 'See profile' : 'See page'), isPerson ? null : counted('450 employees', [about.number]), button('Dismiss'));

/** What LinkedIn keeps in a page without drawing it (a card to show on hover, a menu): another company, person and job, with a page's own words and links. */
export const unseen = model => { const c = model.company?.slug === CONTOH.slug ? BLUEWATER : CONTOH; return h('div', {look: 'none'}, h('h1', null, c.name), h('h2', null, c.name), h('a', {href: co(c.slug)}, h('p', null, c.name)), counted('99 employees', [c.number]),
  h('p', null, 'Industry'), h('p', null, c.industry), h('ul', null, h('li', null, h('a', {href: person('bea-lim-cards')}, h('span', null, 'Bea Lim')), h('p', null, 'Bea Lim'), h('p', null, 'HR Lead'), h('p', null, 'Ipoh, Perak, Malaysia'))),
  h('a', {href: `${ORIGIN}/jobs/view/4199999999/`}, 'Night Guard')); };

/** The first name in a sentence about connections. */
export const connectionWords = 'Dana Lim & 1 other connection work here';
export const mutualWords = m => (m.length === 1 ? `${m[0]} is a mutual connection` : `${m.slice(0, 2).join(', ')} and 12 other mutual connections`);
export const DEGREE = {'1st': '1st degree connection', '2nd': '2nd degree connection', '3rd+': '3rd+ degree connection'};

/** The profile's More, and the menu it opens (stage.mjs draws the menu when it is pressed). */
export const more = (label, item, noPdf) => [button('More', {'aria-label': label, 'aria-expanded': 'false', m: {press: 'more', words: label}}),
  h('div', {role: 'menu', m: {menu: 'more'}}, [['Send profile in a message', 'send'], ...(noPdf ? [] : [['Save to PDF', 'pdf']]), ['Report / Block', 'report'], ['About this profile', 'about']]
    .map(([words, press]) => item(words, press)))];

/** How a "· " between two facts is drawn: a mark of its own, not read aloud. */
export const dots = (kids, tag) => kids.flatMap((k, i) => (i ? [h(tag, {'aria-hidden': 'true'}, '·'), k] : [k]));
export const rangeWords = r => `${r.from} - ${r.to || 'Present'} · ${r.tenure}`;

/**
 * A company's facts ([label, value]...) drawn one of the ways LinkedIn did or might: 'dl' (its older list), 'rows' (its
 * newer paragraphs), 'table', 'deflist' (a dl with a div around each), 'line' ("Industry: Wholesale"). members: the
 * second line under Company size, linked to those people. A half drawn page has the first facts alone.
 */
export function facts(style, entries, members, ids) {
  const value = (label, v) => (label === 'Website' ? h('a', {href: `${ORIGIN}/redir/redirect?url=${encodeURIComponent(v)}`}, style === 'rows' ? h('p', null, v) : h('span', null, v)) : style === 'rows' ? h('p', null, v) : v);
  const row = ([label, v]) => {
    const second = label === 'Company size' && members ? counted(members, ids) : null;
    if (style === 'dl') return [h('dt', null, label), h('dd', null, value(label, v)), second && h('dd', null, second)];
    if (style === 'deflist') return h('div', null, h('dt', null, label), h('dd', null, value(label, v)), second && h('dd', null, second));
    if (style === 'table') return h('tr', null, h('th', {scope: 'row'}, label), h('td', null, h('div', null, value(label, v)), second && h('div', null, second)));
    if (style === 'line') return h('div', null, h('p', null, h('span', {look: 'bold'}, `${label}:`), h('span', null, value(label, v))), second && h('p', null, second));
    return h('div', null, h('div', null, h('p', null, label)), h('div', null, value(label, v)), second && h('div', null, h('p', null, second)));
  };
  const tag = style === 'dl' || style === 'deflist' ? 'dl' : 'div';
  const kids = entries.flatMap(row);
  return h(tag, {m: {facts: {entries, members, ids}, list: true}}, style === 'table' ? h('table', null, h('tbody', null, kids)) : kids);
}
