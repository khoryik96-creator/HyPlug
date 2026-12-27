// The ways LinkedIn might redraw a page (1.27.0): each takes a drawn page ({tree, title, model}) and gives it back redrawn,
// with the same meaning for a person looking at it. group: only one of a group is used at a time (compose.mjs). They
// work on the meanings the drawings gave (pieces.mjs) and, for wrappers, tags and attributes, on every element.
import {ORIGIN} from './models.mjs';
import {facts, unseen} from './pieces.mjs';
import {HEADING, HOLDS, h, hash, isEl, map} from './tree.mjs';

const tree = change => page => ({...page, tree: map(page.tree, change)});
const attrs = change => tree(n => ({...n, a: Object.fromEntries(Object.entries(n.a).flatMap(([k, v]) => { const got = change(k, v, n); return got === null ? [] : [[k, got]]; }))}));
const hrefs = change => attrs((k, v, n) => (k === 'href' && n.tag === 'a' ? change(v, n) : v));
const wrapped = times => tree(n => { let kids = n.kids; if (HOLDS.has(n.tag) && kids.length) for (let i = 0; i < times; i++) kids = [h('div', null, kids)]; return {...n, kids}; });
const isName = n => typeof n.m.name === 'string';
const LANDMARKS = new Set(['aside', 'nav', 'main', 'section', 'header', 'footer', 'article']);
const LANDMARK_ROLES = new Set(['complementary', 'navigation', 'main', 'banner', 'region']);
const keyed = (k, n) => k === 'componentkey' && /^job-card-component-ref-/.test(n.a.componentkey || '');
// A card's own kids without its links: each a "link" span, as LinkedIn does inside a card that is one link.
const unlinked = keep => n => (n.tag === 'a' && !keep(n) ? {...n, tag: 'span', a: {role: 'link', tabindex: '0'}} : n);
const within = (card, change) => ({...card, kids: card.kids.map(k => (isEl(k) ? map(k, change) : k)).filter(Boolean)});
const plainSpan = n => ({...n, tag: 'span', a: {}});

/** What the reader's words of a labelled button or tab become when only its label says them. */
const labelled = n => ({...n, a: {...n.a, 'aria-label': n.a['aria-label'] || n.m.words}, kids: [h('svg', {'aria-hidden': 'true'})]});

export const REDESIGNS = {
  'classes hashed': {group: 'classes', does: attrs((k, v) => (k === 'class' ? v.split(' ').map(c => `_${hash(c).toString(36)}`).join(' ') : k === 'id' ? `e${hash(v).toString(36)}` : v))},
  'classes gone': {group: 'classes', does: attrs((k, v) => (k === 'class' || k === 'id' ? null : v))},
  'data gone': {group: 'data', // a job's card that only its key numbered is a link then: its click has to go somewhere
    does: tree(n => {
      const kept = Object.fromEntries(Object.entries(n.a).filter(([k]) => !/^(?:data-|componentkey$)/.test(k)));
      if (!keyed('componentkey', n)) return {...n, a: kept};
      return {...n, a: {}, m: {...n.m, card: {...n.m.card, keyed: false}}, kids: [h('a', {href: `${n.m.card.url}?trk=card`, m: {title: true}}, n.kids)]};
    })},
  'headings plain': {group: 'headings', does: tree(n => (HEADING.test(n.tag) ? {...n, tag: n.tag === 'h3' ? 'span' : 'div', look: n.look || (n.tag === 'h3' ? '' : 'bold')} : n))},
  'headings by role': {group: 'headings', does: tree(n => (HEADING.test(n.tag) ? {...n, tag: 'div', a: {...n.a, role: 'heading', 'aria-level': n.tag[1]}} : n))},
  'heading levels moved': {group: 'headings', does: tree(n => (HEADING.test(n.tag) ? {...n, tag: `h${Math.min(6, Number(n.tag[1]) + 1 + (n.tag === 'h1' ? 1 : 0))}`} : n))},
  'lists as divs': {group: 'lists', does: tree(n => {
    const {role, ...a} = n.a;
    if (['ul', 'ol', 'li'].includes(n.tag)) return {...n, tag: 'div', a};
    return role === 'list' || role === 'listitem' ? {...n, a} : n;
  })},
  'lists by the other name': {group: 'lists', does: tree(n => { // li by role, roles by li
    if (n.tag === 'ul' || n.tag === 'ol') return {...n, tag: 'div', a: {...n.a, role: 'list'}};
    if (n.tag === 'li') return {...n, tag: 'div', a: {...n.a, role: 'listitem'}};
    const {role, ...a} = n.a;
    if (role === 'list') return {...n, tag: 'ul', a, kids: n.kids.map(k => (isEl(k) && k.tag === 'li' ? k : h('li', null, k)))};
    return role === 'listitem' ? {...n, a} : n;
  })},
  'a wrapper more': {group: 'wrappers', does: wrapped(1)},
  'three wrappers more': {group: 'wrappers', does: wrapped(3)},
  'the whole card a link': {group: 'cards', does: tree(n => {
    if (!n.m.card?.url || n.m.card.wide || n.m.card.keyed) return n;
    return {...n, kids: [h('a', {href: `${n.m.card.url}?trk=card`}, within(n, unlinked(() => false)).kids)]};
  })},
  'only the picture a link': {group: 'cards', does: tree(n => {
    if (!n.m.card?.url || n.m.card.keyed) return n;
    const link = h('a', {href: `${n.m.card.url}?trk=picture`}, h('img', {alt: n.m.card.name, src: 'data:,'}));
    const rest = within(n, k => (k.m.picture ? null : k.m.title ? plainSpan(k) : k));
    return {...n, kids: [link, n.m.card.wide ? rest.kids.map(k => (isEl(k) && k.tag === 'a' ? {...k, tag: 'div', a: {}} : k)) : rest.kids].flat()};
  })},
  'names in parts': {group: 'names', does: tree(n => (isName(n) && n.m.name.includes(' ') ? {...n, kids: n.m.name.split(' ').map(w => h('span', null, w))} : n))},
  'names drawn twice': {group: 'names', does: tree(n => (isName(n) ? {...n, kids: [h('span', {'aria-hidden': 'true'}, n.m.name), h('span', {look: 'vh'}, n.m.name)]} : n))},
  'names with a hidden line': {group: 'names', // as LinkedIn drew its result cards for years: "View Dana Lim's profile" for screen readers
    does: page => ({...page, tree: map(page.tree, n => (n.m.card ? within(n, k => (isName(k) ? {...k, kids: [h('span', {'aria-hidden': 'true'}, k.m.name), h('span', {look: 'vh'}, `View ${k.m.name}’s ${/\/(?:in|talent)\//.test(n.m.card.url) ? 'profile' : 'page'}`)]} : k)) : n))})},
  'landmarks gone': {group: 'landmarks', does: tree(n => {
    const {role, ...a} = n.a;
    const plain = LANDMARK_ROLES.has(role) ? {...n, a} : n;
    return LANDMARKS.has(n.tag) ? {...plain, tag: 'div'} : plain;
  })},
  'side column first': {group: 'order', does: tree(n => { const side = n.kids.filter(k => isEl(k) && k.m.side); return side.length ? {...n, kids: [...side, ...n.kids.filter(k => !side.includes(k))]} : n; })},
  'facts in a table': {group: 'facts', reads: ['company_about'], does: tree(n => refact(n, 'table'))},
  'facts in a definition list': {group: 'facts', reads: ['company_about'], does: tree(n => refact(n, 'deflist'))},
  'facts on one line': {group: 'facts', reads: ['company_about'], does: tree(n => refact(n, 'line'))},
  'labels for screen readers only': {group: 'labels', does: page => ({...page, tree: map(page.tree, n => {
    if (n.m.words) return labelled(n);
    return n.m.part ? {...n, a: {...n.a, 'aria-label': n.m.part}, kids: n.kids.filter(k => !(isEl(k) && k.m.head))} : n;
  })})},
  'buttons as divs': {group: 'buttons', does: tree(n => (n.tag === 'button' ? {...n, tag: 'div', a: {...n.a, type: null, role: 'button', tabindex: '0'}} : n))},
  'links tracked': {group: 'links', does: page => ({...page, tree: map(hrefs((v, n) => {
    const u = new URL(v, ORIGIN);
    if (!/^\/(?:in|company|jobs\/view|talent\/profile)\//.test(u.pathname)) return v;
    u.searchParams.set('lipi', 'urn:li:page:d_flagship3;a1b2c3'); u.searchParams.set('trackingId', 'Zz9%2Fq=='); // an address with tracking, and a part of the page
    return u.href + (n.m.title ? '#main' : '');
  })(page).tree, n => ( // Connect as a link of its own, to LinkedIn's network pages, naming the person
    n.m.card && /\/in\//.test(n.m.card.url || '') && !n.m.card.wide ? {...n, kids: [...n.kids, h('div', null, h('a', {href: `${ORIGIN}/mynetwork/invite/?vanityName=${n.m.card.url.split('/').pop()}`}, 'Connect'))]} : n))})},
  'links relative': {group: 'links', does: hrefs(v => (v.startsWith(ORIGIN) ? v.slice(ORIGIN.length) || '/' : v))},
  'title with a count': {group: 'title', does: page => ({...page, title: `(12) ${page.title}`})},
  'title without LinkedIn': {group: 'title', does: page => ({...page, title: page.title.replace(/ \| LinkedIn$/, '')})},
  'title says LinkedIn': {group: 'title', does: page => ({...page, title: 'LinkedIn'})},
  'hidden text first': {group: 'hidden', does: page => ({...page, tree: map(page.tree, n => (n.m.core ? {...n, kids: [unseen(page.model), ...n.kids]} : n))})},
  'in a web component': {group: 'shadow', does: tree(n => (n.m.core ? {...n, kids: [h('div', {m: {shadow: true}}, n.kids)]} : n))},
  // A conversation with someone, floating over the page or drawn after it: a name, a headline and a message, as a result has.
  'a chat open': {group: 'chat', does: withChat('over')},
  'a chat in the page': {group: 'chat', does: withChat('')},
  'pay on the cards': {group: 'pay', reads: ['job_search'], does: tree(n => (n.m.card ? {...n, kids: [...n.kids, h('p', null, 'MYR 8,000/month - MYR 12,000/month'), h('p', null, 'Full-time')]} : n))},
  // Its lists half filled for longer than an answer has to stay the same, grey bars where the rest will be.
  'grey bars while it fills': {group: 'steps', reads: ['people_search', 'company_search'], does: page => ({...page, before: Array(4).fill(barred(page.tree))})},
  'filled in later': {group: 'steps', does: page => ({...page, before: [skeleton(page.tree), half(page.tree), half(page.tree)]})},
};
const refact = (n, style) => (n.m.facts ? facts(style, n.m.facts.entries, n.m.facts.members, n.m.facts.ids) : n);

/** A conversation open on the page. */
function withChat(look) {
  return page => ({...page, tree: {...page.tree, kids: [...page.tree.kids, h('div', {look}, h('div', null, 'Messaging'), h('div', null, h('a', {href: `${ORIGIN}/in/bea-lim-chat`}, 'Bea Lim')), h('div', null, 'HR Lead at Contoh Logistik'),
    h('p', null, 'Hi, are you still looking for the HR Manager?'), h('div', {role: 'textbox', contenteditable: 'true', 'aria-label': 'Write a message…'}), h('button', {type: 'button'}, 'Send'))]}});
}

/** The page before anything of its own is drawn: grey bars. */
const skeleton = page => map(page, n => (n.m.core ? {...n, kids: [h('div', {'aria-busy': 'true'}, [1, 2, 3].map(() => h('div', null, h('div', {'aria-hidden': 'true'}))))]} : n));
/** Half of each list drawn, and a grey bar for each of what is to come. */
const barred = page => map(page, n => (n.m.list && n.kids.length > 1 ? {...n, kids: [...n.kids.slice(0, Math.ceil(n.kids.length / 2)), ...[1, 2].map(() => h('div', null, h('div', {look: 'grey'})))]} : n));
/** The page half drawn: the first half of each list, and nothing that comes late (counts, long text). */
const half = page => map(page, n => {
  if (n.m.late) return null;
  return n.m.list ? halved(n) : n;
});
// A list's kids may stand in a wrapper of their own by now.
const halved = n => (n.kids.length > 1 ? {...n, kids: n.kids.slice(0, Math.ceil(n.kids.length / 2))} : {...n, kids: n.kids.map(k => (isEl(k) ? halved(k) : k))});

export const NAMES = Object.keys(REDESIGNS);
/** A page redrawn by these, in the order they stand above (so a wrapper goes around what the others drew). */
export function redraw(page, names) {
  const inOrder = [...names].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return inOrder.reduce((p, name) => REDESIGNS[name].does(p), page);
}
// What changes a card, a name or the facts goes before tags, attributes and wrappers; the steps are cut last.
const LAST = ['data gone', 'headings plain', 'headings by role', 'heading levels moved', 'lists as divs', 'lists by the other name', 'buttons as divs', 'landmarks gone', 'classes hashed', 'classes gone', 'links tracked', 'links relative',
  'a wrapper more', 'three wrappers more', 'in a web component', 'filled in later', 'grey bars while it fills'];
const ORDER = [...NAMES.filter(n => !LAST.includes(n)), ...LAST];

/** Whether a redesign changes this page at all (a facts table changes nothing where there are no facts). */
export const applies = (name, read) => !REDESIGNS[name].reads || REDESIGNS[name].reads.includes(read);
