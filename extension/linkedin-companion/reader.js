/* Runs only in Chrome's isolated extension world. No network or credentials. */
(() => {
  // HyPlug (1.187.0): where things are on LinkedIn's pages is in FIND (linkedinfind.js, put in before this),
  // the companion's own places or a newer table from HyPlug's server: css(), any of a place's selectors; one(), the first that finds.
  const css = (key, id) => globalThis.HyplugFind.css(key, id);
  const one = (scope, key, id) => globalThis.HyplugFind.one(scope, key, id);
  const compact = value => String(value || '').replace(/\s+/g, ' ').trim();
  const visible = el => !!el && !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const text = el => compact(el?.innerText || '');
  // LinkedIn's newer layouts show only a relative age ("2 weeks ago",
  // "Reposted 3 days ago"). It becomes a separate *estimated* calendar date
  // in this browser's time zone; date_posted itself is never guessed.
  function relativePosted(value) {
    const words = compact(value).toLowerCase();
    let days = null, hours = 0;
    const match = words.match(/\b(\d{1,3})\+?\s+(minute|hour|day|week|month|year)s?\s+ago\b/); // "30+ days ago": at least 30
    if (match) {
      const count = Number(match[1]);
      // Minutes and hours count back from now, so "5 hours ago" just after
      // midnight is yesterday; longer units are whole calendar days.
      if (match[2] === 'minute') { days = 0; hours = count / 60; }
      else if (match[2] === 'hour') { days = 0; hours = count; }
      else days = {day:count, week:count * 7, month:count * 30, year:count * 365}[match[2]];
    } else if (/\b(?:just now|moments? ago)\b/.test(words)) days = 0;
    else if (/\byesterday\b/.test(words)) days = 1;
    if (days === null || days > 3650) return '';
    const date = new Date(Date.now() - hours * 3600000); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() - days);
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }
  function jobSummary(card) {
    const value = text(card), controls = text(card.querySelector?.('[data-cvstudio-job-controls]'));
    const index = controls ? value.indexOf(controls) : -1;
    return index >= 0 ? compact(value.slice(0,index) + ' ' + value.slice(index+controls.length)) : value;
  }
  function profileURL(value) {
    try {
      const u = new URL(value, location.href);
      if (u.protocol !== 'https:' || u.hostname !== 'www.linkedin.com' || u.port || u.username || u.password) return '';
      const path = u.pathname.replace(/\/+$/, '');
      if (!/^\/(in\/[^/]+|talent\/(?:hire\/)?profile\/[^/]+)$/.test(path)) return '';
      if (/[\x00-\x20\\]/.test(decodeURIComponent(path))) return '';
      return u.origin + path;
    } catch { return ''; }
  }
  // Page-text notices are a weaker signal than a checkpoint URL or captcha.
  // A usage-limit notice must stay within one sentence, so unrelated words far
  // apart in a job ad or profile cannot combine into a false restriction.
  const restrictionNotice = /unusual activity|temporarily restricted|security verification|too many requests|you(?:.ve| have) reached[^.!?]{0,120}\b(?:(?:search|commercial)[^.!?]{0,120}\blimit|limit[^.!?]{0,120}\b(?:search|commercial))/i;
  // Pages can load an invisible or parked reCAPTCHA frame in the background.
  // Only a challenge the user can actually see is a verification check.
  function challengeShown() {
    const selector = css('access.captcha');
    const nodes = document.querySelectorAll ? [...document.querySelectorAll(selector)] : [document.querySelector(selector)].filter(Boolean);
    return nodes.some(node => {
      const src = String(node.getAttribute?.('src') || ''), frame = String(node.tagName || '').toUpperCase() === 'IFRAME';
      if (!(frame && /captcha/i.test(src) || node.id === 'captcha-internal' || node.getAttribute?.('data-test-id') === 'captcha-internal')) return false;
      if (frame && /[?&]size=invisible(?:&|$)/i.test(src)) return false;
      if (!visible(node)) return false;
      const box = node.getBoundingClientRect?.();
      return !box || box.width >= 40 && box.height >= 40 && box.bottom > 0 && box.right > 0;
    });
  }
  function issue(pageText = true) {
    const path = location.pathname;
    if (/^\/(checkpoint|challenge|authwall|login|uas)(\/|$)/i.test(path)) return 'LinkedIn needs you to sign in or complete a check. The agent will stop.';
    if (challengeShown()) return 'LinkedIn needs a verification check. The agent will stop.';
    if (pageText && restrictionNotice.test(text(document.querySelector('main') || document.body).slice(0, 5000))) return 'LinkedIn is showing an access or usage restriction. The agent will stop.';
    return '';
  }
  function employmentProfileURL(value) {
    try {
      const u=new URL(value),match=u.pathname.match(/^\/in\/([A-Za-z0-9_%~-]+)\/details\/experience\/?$/);
      if(match && u.origin==='https://www.linkedin.com' && !u.username && !u.password && !u.search && !u.hash)
        return profileURL(u.origin+'/in/'+match[1]);
      return profileURL(value);
    } catch{return '';}
  }
  function assertPage(mode, type = 'search') {
    if (location.origin !== 'https://www.linkedin.com') throw Error('This is not a supported LinkedIn page.');
    const problem = issue();
    if (problem) throw Error(problem);
    if (type === 'employment') {
      if (!employmentProfileURL(location.href)) throw Error('The employment profile page changed. Nothing will be read.');
    } else if (type === 'profile') {
      if (!profileURL(location.href)) throw Error('The profile page changed. Nothing will be read.');
    } else if (mode === 'standard' ? !/^\/search\/results\/people\/?$/.test(location.pathname) :
               !/^\/talent\//.test(location.pathname) || !!profileURL(location.href)) {
      throw Error('Open a People search or the selected Recruiter search first.');
    }
  }
  const cardSelectors = {standard: 'search.card.standard', lite: 'search.card.lite', recruiter: 'search.card.recruiter'}; // HyPlug: FIND's places
  function readSearch(mode) {
    assertPage(mode);
    const scope = document.querySelector('main') || document.body;
    const rows = [], seen = new Set();
    // Modern cards include mutual connections' /in/ links. Only the first
    // name paragraph in a primary-results list item identifies its candidate.
    const primary=mode==='standard'?one(document, 'search.primary'):null;
    for(const card of primary?.querySelectorAll('[role="listitem"]') || []){
      if(!visible(card) || card.querySelector('[role="listitem"]'))continue;
      const paragraphs=[...card.querySelectorAll('p')].filter(visible);
      const names=[...(paragraphs[0]?.querySelectorAll('a[href]') || [])].filter(n=>visible(n) && profileURL(n.href));
      const urls=new Set(names.map(n=>profileURL(n.href))),url=profileURL(names[0]?.href);
      if(urls.size!==1 || seen.has(url) || !text(names[0]) || !text(paragraphs[1]))continue;
      const words=paragraphs.filter(p=>[...p.querySelectorAll('a[href]')].every(a=>!profileURL(a.href) || profileURL(a.href)===url)).map(text).join('\n');
      if(words.length<8 || words.length>6500)continue;
      seen.add(url);rows.push({id:'p'+rows.length,name:text(names[0]).slice(0,150),url,text:words,
        title:text(paragraphs[1]).slice(0,500),location:text(paragraphs[2]).slice(0,240)});
      if(rows.length>=40)break;
    }
    for (const link of (primary || scope).querySelectorAll('a[href]')) {
      if(rows.length>=40)break;
      const url = profileURL(link.href);
      if (!url || seen.has(url) || !visible(link)) continue;
      const card = (cardSelectors[mode] ? link.closest(css(cardSelectors[mode])) : null) || link.closest('li, article, [role="listitem"]');
      if (!card || !visible(card)) continue;
      const words = text(card);
      if (words.length < 8 || words.length > 6500) continue;
      // A whole results container is never treated as one candidate card.
      const links = new Set([...card.querySelectorAll('a[href]')].map(a => profileURL(a.href)).filter(Boolean));
      if (links.size !== 1) continue;
      const nameElement = one(card, 'search.cardName') || link;
      let name = compact((nameElement.innerText || '').split('\n')[0]).replace(/\s*[·•]\s*(?:1st|2nd|3rd).*$/i, '').slice(0, 150);
      if (!name || /^(view|open).*profile/i.test(name)) name = 'LinkedIn member';
      seen.add(url);
      rows.push({id: 'p' + rows.length, name, url, text: words});
      if (rows.length >= 40) break;
    }
    const mainText = text(primary || scope).slice(0, 2000);
    const empty = !rows.length && /no results|no candidates|couldn.t find any|0 results/i.test(mainText);
    const button = nextButton();
    return {url: location.href, profiles: rows, empty, paginationKnown: !!button, hasNext: !!button && !disabled(button),
            signature: rows.map(p => p.url).join('|')};
  }
  function disabled(el) { return el.disabled || el.getAttribute('aria-disabled') === 'true'; }
  // LinkedIn keeps a page's unused arrow as "…-button-hidden" (Previous on page 1, Next on the last): never a next page (1.23.3).
  const shownArrow = b => !/-hidden$/.test(b.getAttribute('data-testid') || '');
  function nextButton() {
    const modern=[...document.querySelectorAll(css('search.pageList'))].filter(visible);
    if(modern.length===1){
      const pages=[...modern[0].querySelectorAll('button[aria-current="true"]')].filter(visible);
      const buttons=[...(modern[0].parentElement?.querySelectorAll('button') || [])].filter(b=>visible(b) && shownArrow(b) &&
        /^(next|next page|seterusnya)$/i.test(compact(b.getAttribute('aria-label') || b.innerText)));
      if(pages.length===1 && buttons.length===1)return buttons[0];
    }
    const selector = css('search.next');
    const direct = [...document.querySelectorAll(selector)].find(visible);
    if (direct) return direct;
    const containers = document.querySelectorAll(css('search.pagination'));
    for (const container of containers) {
      const match = [...container.querySelectorAll('button')].find(b => visible(b) && /^(next|next page|seterusnya)$/i.test(compact(b.getAttribute('aria-label') || b.innerText)));
      if (match) return match;
    }
    return null;
  }
  function next(mode, signature) {
    const snapshot = readSearch(mode);
    if (!signature || snapshot.signature !== signature) throw Error('The search changed while the agent was working. Start a new run.');
    const button = nextButton();
    if (!button || disabled(button)) return false;
    button.click();
    return true;
  }
  function search(mode, query) {
    assertPage(mode);
    if (mode === 'standard') throw Error('Standard search is opened by the extension.');
    // Recruiter variants have different routes. Use their visible keyword
    // search field, rather than inventing a private route or calling an API.
    const selectors = css('recruiter.keywords');
    const inputs = [...document.querySelectorAll(selectors)].filter(visible);
    if (inputs.length !== 1) throw Error('The Recruiter keyword field is not recognized. Paste the generated query into Keywords, run the search, then choose Review open search.');
    const input = inputs[0];
    const descriptor = Object.getOwnPropertyDescriptor(input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value');
    descriptor.set.call(input, query);
    input.dispatchEvent(new Event('input', {bubbles: true}));
    input.dispatchEvent(new Event('change', {bubbles: true}));
    const form = input.closest('form');
    const buttons = [...(form || document).querySelectorAll('button')].filter(b => visible(b) && !disabled(b) && /^(search|search candidates|apply)$/i.test(text(b)));
    if (buttons.length !== 1) throw Error('The Recruiter search button is not recognized. Run the search yourself, then choose Review open search.');
    buttons[0].click();
    return true;
  }
  function readProfile(expectedURL) {
    assertPage('', 'profile');
    if (profileURL(location.href) !== expectedURL) throw Error('The profile changed while the agent was working.');
    const main = document.querySelector('main');
    // Exact profile identity/access was checked above. Empty background pages
    // are readiness, not a bridge disconnection or a successful empty profile.
    const words = text(main).slice(0, 14000);
    if (!main || words.length < 30) return {loading:true,wait_reason:'profile'};
    const topcard = one(main, 'profile.topCard');
    const publicLink = location.pathname.startsWith('/in/') ? profileURL(location.href) :
      [...(topcard?.querySelectorAll(css('profile.publicLink')) || [])]
        .map(a => profileURL(a.href)).find(u => /\/in\//.test(u));
    const name = profileName(main).slice(0, 150);
    // A profile always has a name: none yet is a page still drawing.
    if (!name) return {loading: true, wait_reason: 'name'};
    return {text: words, publicUrl: publicLink || '', name};
  }
  // The person's name: the profile's heading, else the page's title, which
  // LinkedIn sets to it ("Ana Lim | LinkedIn", "(3) " before it for unread
  // notifications, " - headline" after it on some pages). Its newer profile
  // layout draws the name as plain text, not a heading.
  function profileName(main) {
    const heading = text(one(main, 'profile.name'));
    if (heading) return heading;
    const titled = compact(document.title).replace(/^\(\d+\+?\)\s*/, '').match(/^(.+?)\s*\|\s*LinkedIn$/i);
    const name = compact(titled?.[1].split(' - ')[0]);
    return /^(?:linkedin|feed|home|sign in|log in|sign up|join linkedin|security verification|profile|notifications|messaging)$/i.test(name) ? '' : name;
  }
  function readStructuredJob(expectedURL) {
    // Standalone job identity only. Search-page/recommended postings cannot
    // authorize this recovery, and company-only HR reads still use the DOM.
    if (typeof document.createElement!=='function' || jobLink(location.href)!==expectedURL || jobUnavailable()) return null;
    const blocked=[...document.querySelectorAll('h1,h2,[role="heading"]')].filter(visible).some(node=>/^(?:sign in(?: to linkedin)?|security verification|verify your identity|temporarily restricted)$/i.test(text(node)));
    if(blocked)return null;
    const identities=[...document.querySelectorAll('link[rel="canonical"], meta[property="og:url"]')]
      .map(node=>jobLink(node.getAttribute('href') || node.getAttribute('content'))).filter(Boolean);
    if(identities.some(value=>value!==expectedURL))return null;
    const postings=[];
    const walk=(value,depth=0)=>{
      if(depth>8 || !value || typeof value!=='object')return;
      if(Array.isArray(value)){for(const item of value.slice(0,100))walk(item,depth+1);return;}
      if(value['@type']==='JobPosting' || Array.isArray(value['@type']) && value['@type'].includes('JobPosting'))postings.push(value);
      else walk(value['@graph'],depth+1);
    };
    for(const script of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0,16)){
      const raw=script.textContent || '';if(raw.length>524288)continue;
      try{walk(JSON.parse(raw));}catch{}
    }
    const clean=value=>{
      // Template content is inert: metadata images/frames never trigger fetches.
      const template=document.createElement('template');template.innerHTML=value;
      const root=template.content;
      for(const node of root.querySelectorAll('script,style,button,img,iframe,object,embed'))node.remove();
      for(const node of root.querySelectorAll('br,p,li,div,h1,h2,h3,h4,section'))node.append(document.createTextNode('\n'));
      return root.textContent.trim();
    };
    const id=expectedURL.split('/').at(-1),found=[];
    for(const posting of postings){
      const identity=posting.identifier?.value ?? posting.identifier;
      let postingID=['string','number'].includes(typeof identity)?String(identity).trim():'';
      let identityURL='';const identityURN=postingID.match(/^urn:li:jobPosting:([0-9]{1,24})$/i);
      try {
        const reference=new URL(postingID);
        if(reference.protocol==='https:' && ['linkedin.com','www.linkedin.com','my.linkedin.com','sg.linkedin.com'].includes(reference.hostname) && !reference.username && !reference.password && !reference.port){
          reference.hostname='www.linkedin.com';identityURL=jobLink(reference.href);
        }
      } catch {}
      if(identityURL)postingID=identityURL.split('/').at(-1);else if(identityURN)postingID=identityURN[1];
      else if(/^[A-Za-z][A-Za-z0-9+.-]*:/.test(postingID))continue;
      const postingURL=jobLink(posting.url);
      if(typeof posting.url==='string' && posting.url.trim() && postingURL!==expectedURL || /^\d+$/.test(postingID) && postingID!==id)continue;
      if(postingURL!==expectedURL && postingID!==id && !(identities.includes(expectedURL) && postings.length===1))continue;
      if(typeof posting.title!=='string' || typeof posting.hiringOrganization?.name!=='string' || typeof posting.description!=='string')continue;
      const role=compact(clean(posting.title)).slice(0,240),company=compact(clean(posting.hiringOrganization.name)).slice(0,200);
      const description=clean(posting.description);if(!role || !company || !description)continue;
      let datePosted='';const rawDate=posting.datePosted;
      if(typeof rawDate==='string' && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(rawDate)){
        const day=rawDate.slice(0,10),value=new Date(rawDate),calendar=new Date(day+'T00:00:00Z');
        if(Number.isFinite(value.getTime()) && Number.isFinite(calendar.getTime()) && calendar.toISOString().slice(0,10)===day && (rawDate.length===10 || Number(rawDate.slice(11,13))<24))datePosted=day;
      }
      const places=Array.isArray(posting.jobLocation)?posting.jobLocation:[posting.jobLocation];
      const where=places.map(place=>{const a=place?.address;return a && typeof a==='object'?[a.addressLocality,a.addressRegion,typeof a.addressCountry==='string'?a.addressCountry:a.addressCountry?.name].filter(v=>typeof v==='string' && v.trim()).join(', '):'';}).filter(Boolean);
      found.push({url:expectedURL,role,company,location:[...new Set(where)].join('; ').slice(0,240),date_posted:datePosted,
        description:description.slice(0,20000),description_html:posting.description.length<=80000?posting.description:'',description_truncated:description.length>20000});
    }
    return found.length && new Set(found.map(row=>JSON.stringify([row.role,row.company,row.description]))).size===1?found[0]:null;
  }
  function readJob(expectedURL, companyOnly=false) {
    try { return readJobDOM(expectedURL,companyOnly); }
    catch(error){
      if(error.cvstudioJobLoading && !companyOnly){try{const result=readStructuredJob(expectedURL);if(result)return result;}catch{}}
      throw error;
    }
  }
  function readJobDOM(expectedURL, companyOnly=false) {
    companyOnly=companyOnly===true;
    // A recognized ad is read from its own detail panel. Its description can
    // legitimately mention fraud "unusual activity" or identity "security
    // verification", so whole-page notice text is checked only while no ad
    // has been recognized. Checkpoint URLs and captchas always stop the read.
    const loading = message => { const error = Error(message); error.cvstudioJobLoading = true; throw error; };
    if (location.origin !== 'https://www.linkedin.com') throw Error('Choose a LinkedIn job ad.');
    const problem = issue(false); if (problem) throw Error(problem);
    const view = location.pathname.match(/^\/jobs\/view\/(?:[^/]*-)?([0-9]{1,24})\/?$/);
    const ids = new URLSearchParams(location.search).getAll('currentJobId');
    const id = view ? view[1] : /^\/jobs(?:\/search(?:-results)?|\/collections\/[^/]+)?\/?$/.test(location.pathname) && ids.length === 1 ? ids[0] : '';
    const url = /^[0-9]{1,24}$/.test(id) ? 'https://www.linkedin.com/jobs/view/' + id : '';
    if (!url || url !== expectedURL) throw Error('The selected job changed. Refresh job tabs.');
    // Read only a recognized job detail panel, excluding neighboring result cards.
    const panels = [...document.querySelectorAll(css('job.panel'))].filter(visible);
    const panel = panels.find(value => value.querySelector(css('job.title')));
    if (!panel) {
      const modern = readModernJob(url,companyOnly);
      if (modern) return modern;
      const notice = issue(); if (notice) throw Error(notice);
      loading('This job layout has not loaded or is not recognized.');
    }
    const first = selector => [...panel.querySelectorAll(selector)].find(visible);
    const roleNode = first(css('job.title'));
    const roleLink = roleNode?.matches('a[href]') ? roleNode : roleNode?.querySelector('a[href]');
    const linkedId = roleLink ? new URL(roleLink.href, location.href).pathname.match(/^\/jobs\/view\/(?:[^/]*-)?([0-9]{1,24})\/?$/)?.[1] : '';
    if ((linkedId && linkedId !== id) || (!view && linkedId !== id)) loading('The selected job details are still changing.');
    const role = text(roleNode).slice(0, 240);
    const companyNode=first(css('job.company'));
    const employer=jobEmployer(companyNode);
    if (employer?.ambiguous) loading('The job employer links are still changing.');
    const company = (employer?.name || text(companyNode)).slice(0, 200);
    const locationText = text(first(css('job.location'))).slice(0, 240);
    const descriptionNode = first(css('job.description')) ||
      [...document.querySelectorAll(css('job.descriptionAnywhere'))].find(visible);
    const captured = !companyOnly && visible(descriptionNode) ? jobDescription(descriptionNode) : {description:'',description_html:'',description_truncated:companyOnly};
    const posted = one(panel, 'job.posted');
    const rawDate = posted?.getAttribute('datetime') || posted?.getAttribute('content') || '';
    let datePosted = '';
    if (/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(rawDate)) {
      const day = rawDate.slice(0,10), value = new Date(rawDate), calendar = new Date(day + 'T00:00:00Z');
      if (Number.isFinite(value.getTime()) && Number.isFinite(calendar.getTime()) && calendar.toISOString().slice(0,10) === day && (rawDate.length === 10 || Number(rawDate.slice(11,13)) < 24)) datePosted = day;
    }
    if (!role || !company) loading('The company or role has not loaded.');
    const estimate = datePosted ? '' : relativePosted(text(first(css('job.postedAgo'))));
    return {url, role, company, company_url:employer?.url || jobCompanyURL(panel,company), location:locationText, date_posted:datePosted, date_posted_estimate:estimate, ...captured};
  }
  function jobLink(value) {
    try {
      const url = new URL(value, location.href);
      const match = url.pathname.match(/^\/jobs\/view\/(?:[^/]*-)?([0-9]{1,24})\/?$/);
      return url.origin === 'https://www.linkedin.com' && !url.username && !url.password && match ? url.origin + '/jobs/view/' + match[1] : '';
    } catch { return ''; }
  }
  function jobHeaderEmployer(scope,url) {
    const employer=jobEmployer(scope);if(!employer || employer.ambiguous)return employer;
    const jobs=[...scope.querySelectorAll('a[href]')].filter(visible).map(n=>jobLink(n.href)).filter(Boolean);
    return jobs.some(value=>value!==url)?{ambiguous:true}:employer;
  }
  function jobTitleControls(node,url) {
    if(node.querySelector('button, [role="button"]'))return true;
    return [...node.querySelectorAll('a[href]')].some(link=>jobLink(link.href)!==url ||
      !link.querySelector(css('job.verified')) ||
      !['','(verified job)'].includes(normalized(text(link))));
  }
  function modernStandaloneTitle(workspace, abouts,url) {
    const beforeDescription=node=>!abouts[0] || !node.compareDocumentPosition || !!(node.compareDocumentPosition(abouts[0]) & 4);
    const context=node=>{
      if(node.closest(css('job.notHeader')))return null;
      for(let scope=node.parentElement,depth=0;scope && scope!==workspace && depth<12;scope=scope.parentElement,depth++){
        const employer=jobHeaderEmployer(scope,url);if(employer)return employer.ambiguous?null:employer;
      }
      return null;
    };
    const headings=[...workspace.querySelectorAll('h1, [role="heading"][aria-level="1"]')].filter(n=>visible(n) && text(n) && beforeDescription(n));
    const candidates=headings.filter(heading=>{const employer=context(heading);return employer && normalized(text(heading))!==normalized(employer.name);});
    const paragraphs=[...workspace.querySelectorAll('p')].filter(n=>visible(n) && beforeDescription(n));
    for(let index=0;index+2<paragraphs.length;index++){
      const employer=jobEmployer(paragraphs[index]),role=paragraphs[index+1],metadata=paragraphs[index+2];
      if(!employer || employer.ambiguous || !text(role) || role.closest('p')!==role ||
        jobTitleControls(role,url) || /[·•]/.test(text(role)) || !/\S\s*·\s*\S/.test(text(metadata)))continue;
      const header=context(role);if(header?.url===employer.url)candidates.push(role);
    }
    const unique=[...new Set(candidates)];
    return unique.length===1?unique[0]:null;
  }
  function jobUnavailable() {
    const main=document.querySelector('main') || document.body;
    const headings=[...(main?.querySelectorAll?.('h1, h2, [role="heading"]') || [])].filter(visible).map(text).join(' ').slice(0,1200);
    return /\b(?:this job is no longer available|job (?:is )?not (?:found|available)|page (?:was )?not found)\b/i.test(headings);
  }
  function readModernJob(url, companyOnly=false) {
    const workspace = one(document, 'job.workspace');
    if (!workspace) return null;
    const id = url.split('/').at(-1);
    const abouts = [...workspace.querySelectorAll(css('job.about', id))].filter(visible);
    let title = [...workspace.querySelectorAll('a[href]')].find(link => visible(link) && jobLink(link.href) === url && text(link) && link.closest('p'));
    if (jobLink(location.href) === url) {
      // Bind to a semantic header, or an unambiguous employer/title/metadata
      // group. Notices elsewhere in the workspace are not header positions.
      title=modernStandaloneTitle(workspace,abouts,url);
    }
    if ((!companyOnly && abouts.length !== 1) || abouts.length>1 || !title) return null;
    let header = title;
    for (let step=0;step<12 && header && header !== workspace;step++,header=header.parentElement) {
      const employer=jobHeaderEmployer(header,url);
      if (!employer) continue;
      if (employer.ambiguous) return null;
      const role = compact(String(title.innerText || '').split('\n')[0]).replace(/\s*\(Verified job\)\s*$/i,'').slice(0,240);
      if (!role) return null;
      const paragraphs = [...header.querySelectorAll('p')], titleParagraph = title.closest('p'), index = paragraphs.indexOf(titleParagraph);
      const following=index<0 && title.compareDocumentPosition?paragraphs.filter(p=>visible(p) && !!(title.compareDocumentPosition(p)&4) && /\S\s*·\s*\S/.test(text(p))):[];
      const metadata=index>=0?paragraphs[index+1]:following.length===1?following[0]:null;
      const where = text(metadata).split(/\s*·\s*/)[0].slice(0,240);
      const captured = companyOnly ? {description:'',description_html:'',description_truncated:true} : jobDescription(abouts[0]);
      if (!companyOnly && !captured.description.replace(/^About the job\b\s*/i,'').trim()) return null;
      return {url,role,company:employer.name.slice(0,200),company_url:employer.url,location:where,date_posted:'',date_posted_estimate:relativePosted(text(metadata)),...captured};
    }
    return null;
  }
  function jobDescription(root) {
    // Derive both representations from the same passive DOM. In modern pages
    // the aria-hidden "… more" button can sit before benefits, not at the end.
    // Keeping it in innerText but dropping it from HTML invalidated all rich text.
    const allowed = new Set(['p','div','h1','h2','h3','h4','h5','h6','ul','ol','li','strong','b','em','i','br','blockquote']);
    const blocked = new Set(['button','script','style','svg','math','iframe','object','template','form','noscript','select','textarea','input']);
    const blocks = new Set(['p','div','h1','h2','h3','h4','h5','h6','ul','ol','li','blockquote']);
    const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const weight = value => value === 'bold' ? 700 : Number.parseInt(value || '400',10);
    const normalize = value => value.replace(/\r\n?/g,'\n').replace(/[\t ]+\n/g,'\n').replace(/\n[\t ]+/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
    const richLimit = {};
    function plainFallback() {
      // Typography has a tighter structural budget than readable text. Walk
      // iteratively so deep wrappers cannot overflow the call stack, and keep
      // both a node ceiling and a 20k-character output ceiling. No raw innerText
      // fallback: embedded controls/hidden content must stay excluded here too.
      const stack=[{nodes:root.childNodes,index:0,block:false}];
      let value='',visited=0;
      while (stack.length && value.length < 20001 && visited < 16000) {
        const frame=stack[stack.length-1];
        if (frame.index >= frame.nodes.length) {
          stack.pop();
          if (frame.block && value && !value.endsWith('\n')) value+='\n';
          continue;
        }
        const node=frame.nodes[frame.index++]; visited++;
        if (node.nodeType === 3) { value+=(node.nodeValue || '').slice(0,20001-value.length); continue; }
        if (node.nodeType !== 1) continue;
        const tag=String(node.tagName || '').toLowerCase(), style=getComputedStyle(node);
        if (blocked.has(tag) || node.hasAttribute?.('hidden') || node.getAttribute?.('aria-hidden') === 'true' || style.display === 'none' || style.visibility === 'hidden') continue;
        if (tag === 'br') { value+='\n'; continue; }
        const role=node.getAttribute?.('role');
        stack.push({nodes:node.childNodes,index:0,block:blocks.has(tag) || role === 'list' || role === 'listitem' || style.display === 'block'});
      }
      const plain=normalize(value);
      return {description:plain.slice(0,20000),description_html:'',description_truncated:!!stack.length || plain.length > 20000 || more};
    }
    let count=0;
    function visit(node,depth=0) {
      if (++count > 4000 || depth > 32) throw richLimit;
      if (node.nodeType === 3) return {plain:node.nodeValue || '',html:escape(node.nodeValue || '')};
      if (node.nodeType !== 1) return {plain:'',html:''};
      const tag=String(node.tagName || '').toLowerCase(), style=getComputedStyle(node);
      if (blocked.has(tag) || node.hasAttribute?.('hidden') || node.getAttribute?.('aria-hidden') === 'true' || style.display === 'none' || style.visibility === 'hidden') return {plain:'',html:''};
      const children=[...node.childNodes].map(child=>visit(child,depth+1));
      let plain=children.map(child=>child.plain).join(''), html=children.map(child=>child.html).join('');
      const parentStyle=node.parentElement ? getComputedStyle(node.parentElement) : {};
      if (!['strong','b'].includes(tag) && !/^h[1-6]$/.test(tag) && weight(style.fontWeight) >= 600 && weight(parentStyle.fontWeight) < 600) html='<strong>'+html+'</strong>';
      if (!['em','i'].includes(tag) && style.fontStyle === 'italic' && parentStyle.fontStyle !== 'italic') html='<em>'+html+'</em>';
      const role=node.getAttribute?.('role');
      const mapped = role === 'list' ? 'ul' : role === 'listitem' ? 'li' : allowed.has(tag) ? tag : style.display === 'block' ? 'div' : '';
      if (mapped === 'br') return {plain:'\n',html:'<br>'};
      if (mapped) html='<'+mapped+'>'+html+'</'+mapped+'>';
      if ((blocks.has(mapped) || blocks.has(tag)) && plain && !plain.endsWith('\n')) plain+='\n';
      return {plain,html};
    }
    const more=[...root.querySelectorAll('button')].some(button=>visible(button) && /^(?:(?:show|see)\s+|(?:…|\.\.\.)\s*)?more$/i.test(text(button)));
    let parts;
    try { parts=[...root.childNodes].map(node=>visit(node)); }
    catch(error) { if (error === richLimit) return plainFallback(); throw error; }
    const plain=normalize(parts.map(part=>part.plain).join(''));
    const html=parts.map(part=>part.html).join('');
    return {description:plain.slice(0,20000),description_html:html.length <= 80000 ? html : '',description_truncated:more || plain.length > 20000};
  }
  function jobScope() {
    if (location.origin !== 'https://www.linkedin.com' || !/^\/jobs\/search(?:-results)?\/?$/.test(location.pathname)) throw Error('Open a LinkedIn Jobs search.');
    const problem = issue(); if (problem) throw Error(problem);
    return [...document.querySelectorAll(css('jobs.list'))].find(visible);
  }
  function jobScroller(scope) {
    return [scope, ...document.querySelectorAll(css('jobs.scroller'))]
      .find(value => value && visible(value) && value.contains(scope) && value.clientHeight > 0 && value.scrollHeight > value.clientHeight + 5) || scope;
  }
  function jobNextButton(scope) {
    if (scope?.getAttribute?.('componentkey') === 'SearchResultsMainContent') {
      return [...scope.querySelectorAll('button')].filter(visible).find(button =>
        /^(next|next page|seterusnya)$/i.test(compact(button.getAttribute('aria-label') || button.innerText)) &&
        button.parentElement?.querySelector(css('search.pageButton'))) || null;
    }
    const containers = [...document.querySelectorAll(css('jobs.pagination'))].filter(visible);
    for (const container of containers) {
      const buttons = [...container.querySelectorAll('button')].filter(visible);
      const next = buttons.find(button => button.matches(css('jobs.nextButton')) || /^(view next page|next|next page|seterusnya)$/i.test(compact(button.getAttribute('aria-label') || button.innerText)));
      if (next) return next;
      const current = buttons.find(button => ['page','true'].includes(button.getAttribute('aria-current')) || button.matches(css('jobs.activePage')));
      const number = value => Number(compact(value?.getAttribute('aria-label') || value?.innerText).match(/^(?:Page\s+)?(\d+)$/i)?.[1] || 0);
      if (current && number(current)) return buttons.find(button => number(button) === number(current) + 1) || null;
    }
    return null;
  }
  function jobPage(scope) {
    const modern = scope?.getAttribute?.('componentkey') === 'SearchResultsMainContent';
    const containers = modern ? [scope] : [...document.querySelectorAll(css('jobs.pagination'))].filter(visible);
    const pages = new Set();
    for (const container of containers) for (const button of container.querySelectorAll(modern ? css('search.pageButton') : 'button')) {
      if (!visible(button) || !(['page','true'].includes(button.getAttribute('aria-current')) ||
          button.matches?.(css('jobs.activePage')))) continue;
      const match = compact(button.getAttribute('aria-label') || button.innerText).match(/^(?:Page\s+)?([1-9]\d{0,3})$/i);
      if (match) pages.add(Number(match[1]));
    }
    return pages.size === 1 ? [...pages][0] : 0;
  }
  function readJobSearch() {
    const scope = jobScope(), jobs = [], seen = new Set();
    const mainText = text(scope || document.querySelector('main')).slice(0,3000);
    const empty = /no (?:matching )?(?:jobs|results)(?: found)?|couldn.t find any jobs|(?:^|[^\w.,])0 jobs\b/i.test(mainText);
    if (!scope) return {loading:!empty,empty,jobs,signature:'',hasNext:false,atBottom:true};
    if (scope.getAttribute?.('componentkey') === 'SearchResultsMainContent') {
      for (const card of scope.querySelectorAll(css('jobs.modernCard'))) {
        const id = card.getAttribute('componentkey')?.match(/^job-card-component-ref-([0-9]{1,24})$/)?.[1];
        if (!id || !visible(card)) continue;
        const url = 'https://www.linkedin.com/jobs/view/' + id;
        const identities = [...card.querySelectorAll('[componentkey^="job-card-component-ref-"]')].map(value => value.getAttribute('componentkey'));
        const links = [...card.querySelectorAll('a[href]')].map(value => jobLink(value.href)).filter(Boolean);
        if (seen.has(url) || identities.some(value => value !== 'job-card-component-ref-' + id) || links.some(value => value !== url)) continue;
        const paragraphs = [...card.querySelectorAll('p')];
        if (!visible(paragraphs[0]) || !visible(paragraphs[1])) continue;
        const role = compact(String(paragraphs[0].innerText || '').split('\n')[0]).replace(/\s*\(Verified job\)\s*$/i,'').slice(0,240);
        const company = text(paragraphs[1]).slice(0,200), where = text(paragraphs[2]).slice(0,240);
        if (!role || !company) continue;
        const employerURL=jobCompanyURL(card,company);
        seen.add(url); jobs.push({url,role,company,...(employerURL?{company_url:employerURL}:{}),location:where,date_posted:'',date_posted_estimate:relativePosted(jobSummary(card)),description:jobSummary(card).slice(0,6500),description_truncated:true});
        if (jobs.length >= 40) break;
      }
    }
    for (const link of scope.querySelectorAll('a[href]')) {
      if (jobs.length >= 40) break;
      const url = jobLink(link.href);
      if (!url || seen.has(url) || !visible(link)) continue;
      const card = link.closest(css('jobs.card'));
      if (!visible(card)) continue;
      const identities = new Set([...card.querySelectorAll('a[href]')].map(value => jobLink(value.href)).filter(Boolean));
      if (identities.size !== 1) continue;
      const first = selector => [...card.querySelectorAll(selector)].find(visible);
      const roleNode = first(css('jobs.cardTitle')) || link;
      const role = compact(String(roleNode.innerText || '').split('\n')[0]).slice(0,240);
      const company = text(first(css('jobs.cardCompany'))).slice(0,200);
      if (!role || !company) continue;
      const where = text(first(css('jobs.cardLocation'))).slice(0,240);
      const posted = first('time[datetime]')?.getAttribute('datetime') || '';
      const validDate = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(posted) && Number.isFinite(new Date(posted).getTime()) && (posted.length === 10 || Number(posted.slice(11,13)) < 24);
      const day = validDate ? posted.slice(0,10) : '';
      const calendar = new Date(day + 'T00:00:00Z');
      const datePosted = day && Number.isFinite(calendar.getTime()) && calendar.toISOString().slice(0,10) === day ? day : '';
      const employerURL=jobCompanyURL(card,company);
      seen.add(url); jobs.push({url,role,company,...(employerURL?{company_url:employerURL}:{}),location:where,date_posted:datePosted,date_posted_estimate:datePosted ? '' : relativePosted(jobSummary(card)),description:jobSummary(card).slice(0,6500),description_truncated:true});
      if (jobs.length >= 40) break;
    }
    const scroller = jobScroller(scope), next = jobNextButton(scope);
    const busy = scope.getAttribute?.('aria-busy') === 'true';
    return {url:location.href,jobs,page:jobPage(scope),empty:!busy && !jobs.length && empty,loading:busy || !jobs.length && !empty,signature:jobs.map(row => row.url).join('|'),
      hasNext:!!next && !disabled(next),atBottom:!scroller.clientHeight || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 5};
  }
  function scrollJobSearch(signature) {
    const snapshot = readJobSearch();
    if (!signature || snapshot.signature !== signature) throw Error('The job search changed before scrolling.');
    if (snapshot.atBottom) return false;
    const target = jobScroller(jobScope());
    target.scrollBy({top:Math.max(300,target.clientHeight * .85),behavior:'instant'}); return true;
  }
  function nextJobSearch(signature) {
    const snapshot = readJobSearch();
    if (!signature || snapshot.signature !== signature) throw Error('The job search changed before paging.');
    const button = jobNextButton(jobScope());
    if (!button || disabled(button)) return false;
    button.click(); return true;
  }
  function jobSearchContext() {
    jobScope();
    const header = one(document, 'jobs.header');
    const locationLabel = el => /^location(?:\s|$)/i.test(compact(el.getAttribute('aria-label')));
    const locations = header ? [...header.querySelectorAll('[role="button"][aria-expanded]')].filter(el => visible(el) &&
      (locationLabel(el) || [...el.querySelectorAll('[aria-label]')].some(label => visible(label) && locationLabel(label)))).map(text).filter(Boolean) : [];
    const fields = [...document.querySelectorAll(css('jobs.locationField'))].filter(visible).map(el => compact(el.value)).filter(Boolean);
    const values = [...new Set([...locations,...fields])];
    return {location:values.length === 1 ? values[0].slice(0,240) : ''};
  }
  function readJobPick(expected) {
    if (/^\/jobs\/search(?:-results)?\/?$/.test(location.pathname)) {
      const row = readJobSearch().jobs.find(value => value.url === expected);
      if (!row) throw Error('This ad is no longer in the visible results.');
      // HyPlug: the card alone (the ad beside it not drawn yet, or a layout not known) is marked, so its
      // summary is never taken for the ad's text; a sign-in, check or restriction stops the read.
      try { return readJob(expected); } catch (error) {
        if (/sign in|verification|restriction/i.test(String(error?.message || ''))) throw error;
        return {...row, from_card: true};
      }
    }
    return readJob(expected);
  }
  function jobTargets() {
    if (/^\/jobs\/search(?:-results)?\/?$/.test(location.pathname)) {
      const scope = jobScope(), snapshot = readJobSearch();
      return snapshot.jobs.map(row => {
        const id = row.url.split('/').at(-1);
        const keyed = [...scope.querySelectorAll(css('jobs.modernCardFor', id))].find(card => {
          const paragraphs = [...card.querySelectorAll('p')];
          return visible(card) && visible(paragraphs[0]) && visible(paragraphs[1]) &&
            compact(String(paragraphs[0].innerText || '').split('\n')[0]).replace(/\s*\(Verified job\)\s*$/i,'').slice(0,240) === row.role && text(paragraphs[1]).slice(0,200) === row.company &&
            [...card.querySelectorAll('[componentkey^="job-card-component-ref-"]')].every(value => value.getAttribute('componentkey') === 'job-card-component-ref-' + id) &&
            [...card.querySelectorAll('a[href]')].map(value => jobLink(value.href)).filter(Boolean).every(value => value === row.url);
        });
        const link = keyed ? null : [...scope.querySelectorAll('a[href]')].find(value => {
          const card = value.closest(css('jobs.card'));
          return jobLink(value.href) === row.url && visible(card) && [...card.querySelectorAll('a[href]')].map(link => jobLink(link.href)).filter(Boolean).every(url => url === row.url);
        });
        return {url:row.url,element:keyed || link?.closest(css('jobs.card'))};
      }).filter(value => value.element && visible(value.element));
    }
    const match = location.pathname.match(/^\/jobs\/view\/(?:[^/]*-)?([0-9]{1,24})\/?$/), ids = new URLSearchParams(location.search).getAll('currentJobId');
    const id = match ? match[1] : /^\/jobs(?:\/collections\/[^/]+)?\/?$/.test(location.pathname) && ids.length === 1 ? ids[0] : '';
    if (!/^[0-9]{1,24}$/.test(id)) return [];
    const url = 'https://www.linkedin.com/jobs/view/' + id;
    readJob(url);
    return [{url,element:document.querySelector('main') || document.body,floating:true}];
  }
  function companyURL(value) {
    try {
      const u = new URL(value);
      const match = u.pathname.match(/^\/company\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
      return u.origin === 'https://www.linkedin.com' && !u.username && !u.password && match ? u.origin+'/company/'+match[1]+'/' : '';
    } catch { return ''; }
  }
  function jobCompanyURL(scope, company) {
    const urls = [...new Set([...scope.querySelectorAll('a[href*="/company/"]')].filter(n=>visible(n) && text(n) === company).map(n=>companyURL(n.href)).filter(Boolean))];
    return urls.length === 1 ? urls[0] : '';
  }
  function jobEmployer(scope) {
    const links=[...(scope?.querySelectorAll?.('a[href*="/company/"]') || []),...(scope?.matches?.('a[href*="/company/"]')?[scope]:[])].filter(n=>visible(n) && text(n));
    if (!links.length) return null;
    const urls=links.map(n=>companyURL(n.href));
    if (urls.some(value=>!value) || new Set(urls).size!==1) return {ambiguous:true};
    return {name:text(links[0]),url:urls[0]};
  }
  const normalized = value => compact(value).toLocaleLowerCase();
  // The visible links under scope to a people search at exactly one list of company numbers (currentCompany): only
  // read, never followed.
  function peopleSearchLinks(scope) {
    return [...(scope?.querySelectorAll('a[href]') || [])].filter(visible).map(link=>{
      try {
        const u = new URL(link.href), ids = JSON.parse(u.searchParams.get('currentCompany'));
        if (!['https:','http:'].includes(u.protocol) || u.hostname !== 'www.linkedin.com' || u.username || u.password || u.port || u.hash ||
            !/^\/search\/results\/people\/?$/.test(u.pathname) || u.searchParams.getAll('currentCompany').length !== 1 ||
            !Array.isArray(ids) || !ids.length || ids.length > 20 || new Set(ids).size !== ids.length ||
            !ids.every(id=>typeof id === 'string' && /^[0-9]{1,24}$/.test(id))) return null;
        return {u,ids,label:text(link),link};
      } catch { return null; }
    }).filter(Boolean);
  }
  // A company page's name and its own header (companion 1.25.3). The older pages head the page with an h1; LinkedIn's
  // newer ones have none: the name is an h2 in the page's top card (componentkey "pages.topCard.<number>"), and the
  // section around it holds the whole page, so the header is the card alone. Never a card in the side column; and with
  // a top card drawn, its own heading or none yet, never one elsewhere (a dialog's, another company's card).
  const topCard = '[componentkey^="pages.topCard"]';
  function companyHeading() {
    const card = [...document.querySelectorAll(topCard)].find(node=>visible(node) && !node.closest('aside, nav, header, [role="complementary"], [role="navigation"]'));
    if (card) return [...card.querySelectorAll('h1, h2')].find(node=>visible(node) && text(node));
    return [...document.querySelectorAll('main h1, h1')].find(visible);
  }
  const companyHeader = heading => heading.closest(topCard) || heading.closest(css('company.header')) || heading.parentElement?.parentElement;
  // The number in the top card's own key. LinkedIn does not say what it numbers, so it never stands alone: it only
  // says which of the pages the company's own people links are for is this one.
  const topCardNumber = header => header?.getAttribute('componentkey')?.match(/^pages\.topCard\.([0-9]{1,24})$/)?.[1] || '';
  // A company page's "<Person> & 1 other connection work here" link: the recruiter's connections there.
  const connectionsLink = item => item.u.searchParams.get('origin') === 'COMPANY_PAGE_CANNED_SEARCH' &&
    item.u.searchParams.getAll('network').length === 1 && item.u.searchParams.get('network') === '["F"]';
  function companyHeaderEvidence(scope) {
    const evidence = peopleSearchLinks(scope);
    const groups = evidence.filter(item=>item.u.protocol === 'https:' && item.ids.length > 1 &&
      /\bemployees?\b|\bassociated members?\b/i.test(item.label) && item.u.searchParams.get('origin') === 'COMPANY_PAGE_CANNED_SEARCH');
    const singles = evidence.filter(item=>{
      if (item.ids.length !== 1) return false;
      if (item.u.protocol === 'https:') return true;
      // Some company headers expose the exact company only in an HTTP-valued
      // connections link. Read its ID; never follow or execute that link.
      return groups.length && groups.every(group=>group.ids.includes(item.ids[0])) && connectionsLink(item);
    });
    const ids = [...new Set(singles.map(item=>item.ids[0]))];
    return {ids,groups};
  }
  // Find HR (companion 1.25.1): the company's number on its People page when the header's own evidence (above) names
  // none. LinkedIn's newer People page can show the company's size as words, not a link, and its "N associated
  // members" in a card of its own below the header, so the header's one number may be in an HTTP-valued connections
  // link that nothing in the header corroborates. Then only two more sources count: the header's connections link
  // (network ["F"], LinkedIn's company-page origin; HTTP or HTTPS, only read, never followed), and, below the header,
  // a link that is the page's own count ("477 associated members", "See all 1,234 employees") in a part of the page
  // that links to no other LinkedIn page (companyOwnPart). Never a link in the side column (affiliated pages,
  // "People also viewed", "People also use"), in navigation, or near another company's, showcase's or school's page.
  // The caller requires every number found to agree.
  const countLabel = label => /^(?:see all )?[0-9][0-9,.]*[KkMm]?\+? (?:associated members?|employees?)$/i.test(compact(label));
  function companyPeopleEvidence(header, expected, own) {
    const below = peopleSearchLinks(document.querySelector('main')).filter(item=>!header?.contains(item.link) &&
      countLabel(item.label) && companyOwnPart(item.link, header, expected));
    // LinkedIn's newer top card holds nothing but the company's own, so each people link in it counts, however LinkedIn
    // marks where it is from (companion 1.25.3).
    const inHeader = peopleSearchLinks(header), more = [...(header?.matches(topCard) ? inHeader : inHeader.filter(connectionsLink)), ...below];
    const ids = [...new Set([...own.ids, ...more.filter(item=>item.ids.length === 1).map(item=>item.ids[0])])];
    return {ids, groups:[...own.groups, ...more.filter(item=>item.ids.length > 1)]};
  }
  // A LinkedIn page other than the company's own (another company, a showcase page, a school).
  function otherPage(value, expected) {
    try {
      const u = new URL(value), match = u.pathname.match(/^\/(company|showcase|school)\/([^/]+)/);
      return u.hostname.endsWith('linkedin.com') && !!match && u.origin + '/' + match[1] + '/' + match[2] + '/' !== expected;
    } catch { return false; }
  }
  // A link in a part of the page that is the company's own: not in a side column or navigation, and nothing around it,
  // from its parent up to the part of the page that holds the header, links to another LinkedIn page.
  function companyOwnPart(link, header, expected) {
    if (link.closest('aside, nav, header, [role="complementary"], [role="navigation"]')) return false;
    for (let part = link.parentElement; part && part.tagName !== 'MAIN' && !(header && part.contains(header)); part = part.parentElement) {
      if ([...part.querySelectorAll('a[href]')].some(other=>otherPage(other.href, expected))) return false;
    }
    return true;
  }
  // The People page has drawn its members card ("477 associated members") below the header, outside the side column
  // and navigation: what it shows then is all it will show. People highlights, drawn before it, are not enough.
  // With no header (its name nowhere HyPlug knows), whether the card is drawn all the same (companion 1.25.3).
  function peoplePageDrawn(header) {
    const main = document.querySelector('main');
    if (!main || header && !main.contains(header)) return false;
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || header?.contains(el) || el.closest('aside, nav, header, [role="complementary"], [role="navigation"], script, style, template') || !visible(el)) continue;
      if (/\bassociated members?\b/i.test(node.nodeValue)) return true;
    }
    return false;
  }
  function companyJobsFilter(value) {
    try {
      const u=new URL(value);
      if(u.origin!=='https://www.linkedin.com' || u.username || u.password || u.hash ||
          !/^\/jobs\/(?:search(?:-results)?|[a-z0-9][a-z0-9-]{0,160}-jobs(?:-[a-z0-9-]{1,80})?)\/?$/.test(u.pathname) ||
          u.searchParams.getAll('f_C').length!==1)return [];
      const ids=u.searchParams.get('f_C').split(',');
      return ids.length<=20 && new Set(ids).size===ids.length && ids.every(id=>/^[0-9]{1,24}$/.test(id))?ids:[];
    } catch { return []; }
  }
  const companyJobsLabel = value => /^(?:(?:see|view|show)(?: all)?(?: [0-9,]+)? jobs?|all jobs?)(?: at .+)?$/i.test(compact(value));
  function companyJobsOwnControl(control,expected) {
    if(control.closest?.('aside, nav, [role="complementary"], [role="navigation"]'))return false;
    const scope=control.closest?.('section') || control.parentElement || document.querySelector('main');
    return ![...(scope?.querySelectorAll('a[href]') || [])].filter(visible).some(link=>{
      const company=companyURL(link.href);return company && company!==expected;
    });
  }
  function companyJobsAction(expected) {
    const main=document.querySelector('main');
    const actions=[...(main?.querySelectorAll('button, [role="button"], a[href]') || [])].filter(control=>{
      if(!visible(control) || typeof control.click!=='function' || control.disabled || control.getAttribute('aria-disabled')==='true' ||
          ![text(control),control.getAttribute('aria-label') || ''].some(companyJobsLabel) ||
          !companyJobsOwnControl(control,expected))return false;
      const href=control.href || control.getAttribute('href');
      if(href) {
        try {
          const u=new URL(href,location.href);
          if(u.origin!=='https://www.linkedin.com' || u.username || u.password || u.hash ||
              !/^\/jobs\/(?:search(?:-results)?|[a-z0-9][a-z0-9-]{0,160}-jobs(?:-[a-z0-9-]{1,80})?)\/?$/.test(u.pathname) ||
              u.searchParams.getAll('f_C').length>1 || u.searchParams.has('f_C') && !companyJobsFilter(href).length ||
              control.getAttribute('target') && control.getAttribute('target')!=='_self')return false;
        } catch { return false; }
      }
      return true;
    });
    const unique=[...new Set(actions)];return unique.length===1?unique[0]:null;
  }
  // The saved company URL, not a JobAdder display-name guess, is authority.
  // Read public, visible filter links from this exact company page only.
  function readCompanyJobsID(expected) {
    const problem=issue();if(problem)throw Error(problem);
    if(companyURL(location.href)!==expected || !/\/jobs\/?$/.test(location.pathname))throw Error('The company page changed.');
    const main=document.querySelector('main'),heading=companyHeading();
    if(!main || !heading)return {loading:true};
    const ids=new Set(),groups=[];
    const header=companyHeader(heading);
    for(const link of [...(main.querySelectorAll('a[href]') || [])].filter(link=>visible(link) && companyJobsOwnControl(link,expected))) {
      try {
        const u=new URL(link.href);
        if(u.origin!=='https://www.linkedin.com' || u.username || u.password || u.hash)continue;
        // All-jobs calls to action belong to the company jobs panel. Individual
        // job links/recommendations are never treated as company evidence.
        if([text(link),link.getAttribute('aria-label') || ''].some(companyJobsLabel)) {
          const found=companyJobsFilter(link.href);
          if(found.length===1)ids.add(found[0]);else if(found.length>1)groups.push(found);
        }
      } catch {}
    }
    // Share the HR reader's header evidence rules. Some company headers use
    // an HTTP-valued connections link; its ID is usable only when corroborated
    // by the visible HTTPS associated-members group. Never follow that link.
    for(const id of companyHeaderEvidence(header).ids)ids.add(id);
    if(groups.length) {
      const group=groups[0],key=[...group].sort().join(',');
      if(groups.some(value=>[...value].sort().join(',')!==key) || [...ids].some(id=>!group.includes(id)))throw Error('LinkedIn showed different company numbers. Save the exact company See all jobs search link.');
      // Preserve the complete group published by this company's own Jobs CTA.
      // The company's People group alone never authorizes a jobs search.
      return {company_url:expected,company_ids:group};
    }
    if(ids.size>1)throw Error('LinkedIn showed different company numbers. Save the exact company See all jobs search link.');
    return ids.size===1 ? {company_url:expected,company_id:[...ids][0]} : {loading:true,...(companyJobsAction(expected)?{jobs_action:true}:{})};
  }
  function openCompanyJobs(expected) {
    // Recheck the current company/DOM immediately before one native action.
    const snapshot=readCompanyJobsID(expected);
    if(!snapshot.jobs_action)return false;
    const control=companyJobsAction(expected);if(!control)return false;
    control.click();return true;
  }
  function readHRCompany(expected, company, sourceConfirmed=false, expectedId='') {
    const problem = issue(); if (problem) throw Error(problem);
    if (companyURL(location.href) !== expected || !/\/people\/?$/.test(location.pathname)) throw Error('The company page changed.');
    const heading = companyHeading();
    // Its members card drawn and no company name where HyPlug looks: LinkedIn changed the page, it is not loading.
    if (!heading) return {loading:true,...(document.body && !text(document.body)?{blank_document:true}:peoplePageDrawn(null)?{changed:true}:{})};
    const pinned=typeof expectedId==='string' && /^[0-9]{1,24}$/.test(expectedId);
    if(expectedId && !pinned)throw Error('The previous company identity is invalid.');
    if (normalized(text(heading)) !== normalized(company) && sourceConfirmed!==true && !pinned) throw Error('The company page does not match the saved ad company.');
    const identity=sourceConfirmed===true || pinned?{company_name:text(heading).slice(0,200)}:{};
    // Scope to the company header, excluding suggested/affiliated companies.
    const scope = companyHeader(heading);
    const header = companyHeaderEvidence(scope);
    // The header's own evidence first, as before 1.25.1; the newer layout's sources only when it names no one number.
    const {ids,groups} = header.ids.length === 1 ? header : companyPeopleEvidence(scope, expected, header);
    if(pinned && (ids.length===1 && ids[0]!==expectedId || !ids.length && groups.length && groups.some(group=>!group.ids.includes(expectedId)))){
      const error=Error('The company link points to a different company.');error.cvstudioHRIdentity=true;throw error;
    }
    // Its own top card's number is among a group's, yet one link names another company alone: a related page's link.
    const own = topCardNumber(scope), related = own && ids.length === 1 && ids[0] !== own && groups.some(group=>group.ids.includes(own));
    if (!related && ids.length === 1 && (ids === header.ids || groups.every(group=>group.ids.includes(ids[0])))) return {...identity,company_id:ids[0]};
    // Every people link is for the company with its related pages: the one its own top card is numbered as.
    if (own && (!pinned || own === expectedId) && !ids.length && groups.length && groups.every(group=>group.ids.includes(own))) return {...identity,company_id:own};
    // With its members card drawn, the page shows all it will: no number there is said as such (the worker stops once
    // it stays so), not as a page that did not load (companion 1.25.1).
    const drawn = peoplePageDrawn(scope) ? {no_number:true} : {};
    if (!ids.length && groups.length && groups.every(group=>group.ids.length === groups[0].ids.length && group.ids.every(id=>groups[0].ids.includes(id)))) {
      // Candidates only. The worker must select the exact visible company in
      // LinkedIn's native filter before any profile can be read or saved.
      return {...identity,loading:true,company_ids:[...groups[0].ids],...drawn};
    }
    // Numbers that disagree (two companies, or one outside the page's group) name no one company.
    if (ids.length || groups.length) return {loading:true,conflict:true,...drawn};
    return {loading:true,...drawn};
  }
  function hrToolbar() { return one(document, 'hr.toolbar'); }
  function hrFilterLabel(node) {
    const label=node.getAttribute('aria-label');
    if (label) return normalized(label.replace(/^Filter by /i,''));
    // Modern filters name the associated label rather than the hidden input.
    const labels=[...(node.labels || [])].filter(visible);
    return normalized(labels.length === 1 ? text(labels[0]) : text(node));
  }
  function hrCompanyOpen() {
    assertPage('standard','search');
    const choices=[...(hrToolbar()?.querySelectorAll('button, [role="button"]') || [])].filter(n=>visible(n) && /^(?:Filter by )?(?:\d+\s+)?Current companies$/i.test(n.getAttribute('aria-label') || text(n)));
    if (choices.length !== 1) return false;
    choices[0].click(); return true;
  }
  function hrCompanyChoices() {
    const choices=[...document.querySelectorAll(css('hr.popover'))].filter(visible).map(scope=>({scope,
      boxes:[...scope.querySelectorAll('input[type="checkbox"], [role="checkbox"]')].filter(visible),
      actions:[...scope.querySelectorAll('a, button')].filter(n=>visible(n) && !disabled(n) && text(n) === 'Show results')})).filter(item=>item.boxes.length && item.actions.length === 1);
    if (choices.length !== 1) return null;
    const value=choices[0];value.selected=value.boxes.filter(n=>n.checked || n.getAttribute('aria-checked') === 'true');return value;
  }
  function hrCompanyOnly(company, count) {
    assertPage('standard','search');
    const value=hrCompanyChoices(); if (!value) return false;
    let expected=value.selected.map(hrFilterLabel);
    if (!Number.isInteger(count) || count<2 || count>20 || expected.length!==count || expected.some(label=>!label) ||
        new Set(expected).size!==count || expected.filter(label=>label===normalized(company)).length!==1) throw Error('The exact company could not be selected from the group.');
    for (const label of expected.filter(label=>label!==normalized(company))) {
      const current=hrCompanyChoices(), actual=current?.selected.map(hrFilterLabel) || [];
      if (actual.length!==expected.length || actual.some(name=>!expected.includes(name))) throw Error('The company selection changed.');
      const box=current.selected.find(n=>hrFilterLabel(n)===label), labels=[...(box.labels || [])].filter(visible);
      (labels.length===1?labels[0]:box).click();
      expected=expected.filter(name=>name!==label);
    }
    const final=hrCompanyChoices();
    if (!final || final.selected.length!==1 || hrFilterLabel(final.selected[0])!==normalized(company)) throw Error('The company selection could not be confirmed.');
    return true;
  }
  function hrCompanyApply(company) {
    assertPage('standard','search');
    const value=hrCompanyChoices(); if (!value) return false;
    if (value.selected.length!==1 || hrFilterLabel(value.selected[0])!==normalized(company)) throw Error('The company selection changed.');
    value.actions[0].click(); return true;
  }
  function hrCountryOpen(country) {
    assertPage('standard','search');
    const toolbar = hrToolbar();
    const button = [...(toolbar?.querySelectorAll('button, [role="button"]') || [])].find(n=>visible(n) && /^(?:Filter by )?Locations$/i.test(n.getAttribute('aria-label') || text(n)));
    // A complete tab can still be hydrating its filter bar. No click occurred,
    // so the controller may safely wait within its existing bounded poll loop.
    if (!button) return false;
    button.click();
    return true;
  }
  function hrCountryType(country) {
    assertPage('standard','search');
    const field = [...document.querySelectorAll(css('hr.locationField'))].find(visible);
    if (!field) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,country);
    field.dispatchEvent(new Event('input',{bubbles:true})); return true;
  }
  function hrCountryPick(country) {
    assertPage('standard','search');
    const list = [...document.querySelectorAll('[role="listbox"]')].find(visible);
    const options=[...(list?.querySelectorAll('[role="option"]') || [])];
    const choices = (options.length ? options : [...(list?.querySelectorAll('button') || [])]).filter(n=>visible(n) && normalized(text(n)) === normalized(country));
    if (choices.length !== 1) return false;
    const button=choices[0].querySelector('button, [role="button"]');
    (visible(button) ? button : choices[0]).click(); return true;
  }
  function hrCountryApply(country) {
    assertPage('standard','search');
    const field=[...document.querySelectorAll(css('hr.locationField'))].find(visible);
    const scope=field?.closest(css('hr.popover')) || hrToolbar();
    const selected = [...(scope?.querySelectorAll('input[type="checkbox"], [role="checkbox"]') || [])].filter(n=>visible(n) && (n.checked || n.getAttribute('aria-checked') === 'true') && hrFilterLabel(n) === normalized(country));
    const actions = [...(scope?.querySelectorAll('a, button') || [])].filter(n=>visible(n) && !disabled(n) && text(n) === 'Show results');
    if (selected.length !== 1 || actions.length !== 1) return false;
    actions[0].click(); return true;
  }
  // The filter bar's names that are not a chosen value ("People ▾", "Current companies ▾", "1st").
  const HR_FILTER_NAMES = /^(?:people|posts|companies|jobs|locations|current compan(?:y|ies)|past compan(?:y|ies)|actively hiring|1st|2nd|3rd\+|verified|all filters|reset|connections of|follows of|industries|schools|service categories|profile language|open to)$/;
  // The values a people search's filter bar shows as chosen: a ticked box, or
  // (LinkedIn, December 2026) a green pill named after its value ("Veremark ▾",
  // "Malaysia ▾"), or one whose label says "Veremark filter is currently applied".
  // The pill may be a button or (1.206.1) a <label> for a hidden control: a label of a box or
  // radio counts only when that control is chosen (an offered value nobody ticked is not; 1.22.2).
  const chosenLabel = n => n.tagName !== 'LABEL' || !n.control || !/^(?:checkbox|radio)$/i.test(n.control.type || '') || n.control.checked;
  function hrChosen(toolbar) {
    const ticked = [...(toolbar?.querySelectorAll('input[type="checkbox"], [role="checkbox"]') || [])]
      .filter(n=>visible(n) && (n.checked || n.getAttribute('aria-checked') === 'true')).map(hrFilterLabel);
    const pills = [...(toolbar?.querySelectorAll('button, [role="button"], label') || [])].filter(n=>visible(n) && chosenLabel(n)).flatMap(n=>{
      const applied = /(?:^|\.\s*)([^.]+?) filters? (?:is|are) currently applied/i.exec(n.getAttribute('aria-label') || '');
      return [normalized(text(n).replace(/[\u25be\u25bc\u23f7]\s*$/u, '')), applied ? normalized(applied[1]) : ''];
    }).filter(label=>label && !HR_FILTER_NAMES.test(label));
    return [...ticked, ...pills];
  }
  // A company's name as a filter pill may write it (companion 1.23.2): no capitals, punctuation, "Current company:",
  // count or legal ending (Sdn Bhd, Berhad, Ltd...), so "RYT Bank Berhad" is "Ryt Bank".
  function hrCompanyWords(value) {
    return normalized(value).replace(/^current compan(?:y|ies)\s*:?\s*/, '').replace(/[(]?\d+[)]?$/, '')
      .replace(/[^\p{L}\p{N}…]+/gu, ' ').replace(/\b(?:sdn|bhd|berhad|ltd|limited|inc|plc|pte|llc|corp|corporation|co)\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  // The company asked for, chosen in the filter bar: its name, or (companion 1.23.2) as LinkedIn wrote it there,
  // longer, shorter, or cut short with "…". Another company's name still stops the read.
  function hrCompanyChosen(labels, company) {
    const want = hrCompanyWords(company);
    if (want.length < 2) return false;
    const starts = (long, short) => short.length >= 4 && (long === short || long.startsWith(short + ' '));
    return labels.some(label => {
      if (label === normalized(company)) return true;
      const shown = hrCompanyWords(label);
      const cut = /…$/.test(shown) ? shown.replace(/\s*…$/, '') : '';
      return shown === want || starts(shown, want) || starts(want, shown) || (cut.length >= 4 && want.startsWith(cut));
    });
  }
  // What the filter bar says (companion 1.23.3), for the message when the company is not chosen there: each part's own
  // words other than the bar's names, chosen or not ("micron technology" drawn as an offered value is said too).
  function hrBarWords(toolbar) {
    const out = [];
    for (const n of toolbar?.querySelectorAll('*') || []) {
      if (out.length >= 8) break;
      const own = [...n.childNodes].filter(c=>c.nodeType === 3).map(c=>c.nodeValue).join(' ');
      const word = normalized(own.replace(/[\u25be\u25bc\u23f7]/gu, '')).slice(0,80);
      if (word && !HR_FILTER_NAMES.test(word) && !out.includes(word) && visible(n)) out.push(word);
    }
    return out;
  }
  // The person a result card is about: the profile's link and the name. Before, the name was a link in the card's first
  // line (or hr.cardName's); since December 2026 (companion 1.23.3) the whole card is the profile's link and the name a
  // "link" span in its first line ("Ana Example • 2nd"): the name is that span, never the whole card's words.
  function hrCardPerson(card, first) {
    const around = first?.closest('a[href*="/in/"]');
    const link = first?.querySelector('a[href*="/in/"]') || (around && card.contains(around) ? around : null) || one(card, 'hr.cardName');
    if (!link) return {url:'', name:''};
    if (!first || !link.contains(first)) return {url:profileURL(link.href), name:text(link)};
    const span = [...first.querySelectorAll('[role="link"]')].find(visible);
    return {url:profileURL(link.href), name:span ? text(span) : text(first).replace(/\s*•\s*(?:1st|2nd|3rd\+?)$/i, '')};
  }
  // HyPlug (companion 1.24.0): whether this search's own address filters by exactly the one number asked for: the
  // company's, read from its saved LinkedIn page (currentCompany=["…"]), or the country's (geoUrn=["…"]). LinkedIn
  // searches by that number, however its filter bar writes the name, or whether it draws the filter at all.
  function hrAddressHas(name, id) {
    if (typeof id !== 'string' || !/^[0-9]{1,24}$/.test(id)) return false;
    try {
      const values = new URLSearchParams(location.search).getAll(name);
      const ids = values.length === 1 ? JSON.parse(values[0]) : null;
      return Array.isArray(ids) && ids.length === 1 && ids[0] === id;
    } catch { return false; }
  }
  // pinned (HyPlug, companion 1.24.0): {company_id, geo_id}, the numbers the companion put in the address. With them the
  // address is the evidence; without (an older HyPlug), the filter bar must name the company and the country.
  function readHRSearch(company, country, keywords, pinned) {
    assertPage('standard','search');
    const toolbar = hrToolbar();
    const labels = hrChosen(toolbar);
    const byAddress = hrAddressHas('currentCompany', pinned?.company_id), chosen = hrCompanyChosen(labels, company);
    // The company in the bar as a value offered, not chosen, says LinkedIn did not apply it: no address makes up for that.
    if (!chosen && (!byAddress || hrCompanyChosen(hrBarWords(toolbar), company))) {
      return {loading:true,wait_stage:'company_filter',shown:[...new Set(labels)].slice(0,8).map(l=>l.slice(0,80)),bar:!!toolbar,said:hrBarWords(toolbar)};
    }
    if (country && !labels.includes(normalized(country)) && !hrAddressHas('geoUrn', pinned?.geo_id)) return {loading:true,wait_stage:'country_filter'};
    const primary = one(document, 'search.primary');
    const scope = primary || document.querySelector('main');
    if (!scope) return {loading:true};
    const selector = css('hr.card') + (primary ? ', ' + css('hr.cardNested') : '');
    const cards = [...scope.querySelectorAll(selector)].filter(visible);
    const people = [], seen = new Set();
    for (const card of cards) {
      const paragraphs = [...card.querySelectorAll('p')].filter(visible);
      const person = hrCardPerson(card, paragraphs[0]);
      const url = person.url;
      const name = person.name.slice(0,200);
      const title = text(paragraphs[1] || one(card, 'hr.cardTitle')).slice(0,500);
      const where = text(paragraphs[2] || one(card, 'hr.cardPlace')).slice(0,240);
      if (!url || !name || !title || seen.has(url)) continue;
      seen.add(url);
      const matched = keywords.split(',').map(compact).filter(word=>word && new RegExp('(?:^|[^a-z0-9])'+word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+')+'(?:$|[^a-z0-9])','i').test(title));
      if (matched.length) people.push({url,name,title,location:where,matched:matched.join(', ')});
      if (seen.size >= 40) break;
    }
    const empty = /\b(?:no results|no people found|0 results)\b/i.test(text(scope));
    if (!seen.size && !empty) return {loading:true};
    const next = hrNextButton();
    return {people,signature:[...seen].join('|'),empty,hasNext:!!next && !next.disabled && next.getAttribute('aria-disabled') !== 'true'};
  }
  function peopleCountrySelected(country) {
    assertPage('standard','search');
    const toolbar=hrToolbar();
    return [...(toolbar?.querySelectorAll('input[type="checkbox"], [role="checkbox"], button, [role="button"], label') || [])].some(n=>visible(n) &&
      (n.checked || n.getAttribute('aria-checked') === 'true' || n.matches('button, [role="button"]') || (n.matches('label') && chosenLabel(n))) &&
      hrFilterLabel(n) === normalized(country));
  }
  function hrNextButton() {
    return nextButton() || [...(document.querySelector('main')?.querySelectorAll('button') || [])].find(button=>visible(button) && shownArrow(button) &&
      /^(next|next page)$/i.test(button.getAttribute('aria-label') || text(button)) && button.parentElement?.querySelector(css('search.pageButton')));
  }
  function prepareHRJoined(expectedURL) {
    assertPage('', 'employment');
    if (employmentProfileURL(location.href) !== expectedURL) throw Error('The HR profile identity changed.');
    const main=document.querySelector('main'); if (!main) return false;
    const experience=one(main, 'experience.section') ||
      [...main.querySelectorAll('h2')].find(n=>visible(n) && text(n)==='Experience');
    if (experience) experience.scrollIntoView({block:'start',behavior:'instant'});
    else main.scrollBy({top:Math.min(main.clientHeight || 600,900),behavior:'instant'});
    return true;
  }
  function readHRJoined(expectedURL, expectedCompany, companyId, companyNames) {
    const unknown=()=>({joined:'',left:'',current:null});
    assertPage('', 'employment');
    if (employmentProfileURL(location.href) !== expectedURL || !companyURL(expectedCompany) || !/^[0-9]{1,24}$/.test(companyId)) throw Error('The HR profile identity changed.');
    const main = document.querySelector('main');
    const heading = [...document.querySelectorAll('main h2, h2')].find(n=>visible(n) && text(n) === 'Experience');
    const details=/\/details\/experience\/?$/.test(location.pathname);
    if (!main || !details && !heading) return {loading:true,wait:'section'};
    // Modern company groups have a stable entity key; legacy groups live in
    // the Experience section. Never scan About, activity, education or captions
    // in free-form role descriptions for dates.
    const detailScopes=details?[...main.querySelectorAll(css('experience.details'))].filter(n=>visible(n) && n.querySelector(css('experience.detailsTop'))):[];
    const scope = details ? detailScopes.length===1?detailScopes[0]:null :
      heading.matches(css('experience.emptyAnchor')) ? heading.parentElement?.parentElement : one(main, 'experience.legacy')?.closest('section');
    if (!scope) return {loading:true,wait:'section'};
    const selector = css('experience.card');
    const cards = [...scope.querySelectorAll(selector)].filter(n=>visible(n) && !n.parentElement?.closest?.(selector));
    if (!cards.length) return {loading:true,wait:'roles'};
    const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
    const date = value => {
      const match = compact(value).match(/^(?:([A-Za-z]+) )?((?:19|20)\d{2})$/);
      if (!match) return null;
      const month = match[1] ? months.findIndex(name=>[name,name.slice(0,3),'september' === name ? 'sept' : name].includes(match[1].toLowerCase()))+1 : 0;
      if (match[1] && !month) return null;
      return {value:match[2]+(month ? '-'+String(month).padStart(2,'0') : ''), month, year:Number(match[2]), order:Number(match[2])*12+(month || 1)};
    };
    const ranges = words => {
      const match = compact(words).match(/^((?:[A-Za-z]+ )?(?:19|20)\d{2})\s*[-–—]\s*(Present|(?:[A-Za-z]+ )?(?:19|20)\d{2})(?:\s*·.*)?$/i);
      if (!match) return null;
      const start=date(match[1]), current=/^present$/i.test(match[2]), end=current ? null : date(match[2]);
      return start && (current || end && end.year*12+(end.month || 12) >= start.order) ? {start,end,current} : null;
    };
    const captions=css('experience.caption');
    const dated = n=>[...n.querySelectorAll(captions)].some(e=>visible(e) && ranges(text(e)));
    const expandable = card=>[...card.querySelectorAll('a, button')].some(n=>visible(n) && /(?:show|see) all|more (?:positions|roles|experiences)/i.test(text(n)));
    // A role linked to no LinkedIn page at all may match the company by its
    // exact name (legal suffixes such as Sdn Bhd aside): shown as such, never by a similar one.
    const names = (Array.isArray(companyNames) ? companyNames : []).map(companyKey).filter(Boolean);
    const byName = card=>names.length>0 && ![...card.querySelectorAll('a[href*="/company/"]')].some(visible) &&
      [...card.querySelectorAll('p, span[aria-hidden="true"]')].some(n=>visible(n) && names.includes(companyKey(text(n).split(' · ')[0])));
    // One employer's roles: their time there ('pending' until the dates show, 'ambiguous' when unclear).
    const employment = observed => {
      const unique = [...new Map(observed.map(r=>[r.start.value+'|'+(r.current?'present':r.end.value),r])).values()];
      // The company logo and role link can arrive before the date paragraph.
      // Poll within the existing lookup budget; never derive dates from tenure.
      if (!unique.length) return 'pending';
      const current = unique.filter(r=>r.current);
      // Multiple roles marked Present overlap by definition. Within one exact
      // employer group they establish continuity from the earliest such start.
      const latest=current.length ? current.reduce((a,b)=>b.start.order<a.start.order?b:a) : unique.reduce((a,b)=>b.end.order>a.end.order?b:a);
      // Year-only end dates cannot order two stints in the same year.
      if (!current.length && unique.some(r=>r!==latest && r.end.year===latest.end.year && (!r.end.month || !latest.end.month))) return 'ambiguous';
      let first=latest.start;
      // Walk only directly adjacent/overlapping roles in this company group.
      // A gap (or imprecise end date) cannot prove continuity after rejoining.
      for (const role of unique.filter(r=>r!==latest && !r.current).sort((a,b)=>b.end.order-a.end.order)) {
        if (role.start.order < first.order) {
          if (!first.month || !role.end.month || role.end.order < first.order-1) return 'ambiguous';
          first=role.start;
        }
      }
      return {joined:first.value,left:latest.current?'':latest.end.value,current:latest.current};
    };
    // Of the employers found: the current one, else the one left last (else unclear).
    const pick = matches => {
      const current=matches.filter(r=>r.current);
      if (current.length) return current.length===1?current[0]:unknown();
      const endBound=(value,last)=>Number(value.slice(0,4))*12+(value.length===7?Number(value.slice(5)):last?12:1);
      const latest=matches.filter(r=>matches.every(other=>r===other || endBound(r.left,false)>endBound(other.left,true)));
      return latest.length===1?latest[0]:unknown();
    };
    const matches = []; const named = []; let pending=false, ambiguous=false, undated=0;
    for (const card of cards) {
      const links = [...card.querySelectorAll('a[href*="/company/"]')].filter(n=>visible(n) && [expectedCompany,'https://www.linkedin.com/company/'+companyId+'/'].includes(companyURL(n.href)));
      if (!links.length) {
        if (byName(card)) named.push(card);
        else if (!dated(card)) undated++; // another employer: counted as shown once its dates are
        continue;
      }
      // An expandable group may hide the actual first role. A current role's
      // date alone must not be presented as the company joining date.
      if (expandable(card)) { ambiguous=true; continue; }
      const linked = n=>[...n.querySelectorAll('a[href*="/company/"]')].some(a=>visible(a) && [expectedCompany,'https://www.linkedin.com/company/'+companyId+'/'].includes(companyURL(a.href)));
      const roles=[...card.querySelectorAll('ul > li, [role="list"] > [role="listitem"]')].filter(n=>visible(n) && linked(n));
      if (roles.some(n=>![...n.querySelectorAll(css('experience.roleDates'))].filter(visible).some(n=>ranges(text(n))))) { pending=true; continue; }
      const observed = links.flatMap(n=>[...n.querySelectorAll(captions)].filter(visible).map(n=>ranges(text(n))).filter(Boolean));
      // Legacy date captions can sit beside the company link, within the same
      // bounded Experience item, rather than inside that link.
      if (!observed.length && card.matches?.(css('experience.legacyCard'))) {
        observed.push(...[...card.querySelectorAll(css('experience.legacyCaption'))].filter(visible).map(n=>ranges(text(n))).filter(Boolean));
      }
      const found = employment(observed);
      if (found === 'pending') pending=true;
      else if (found === 'ambiguous') ambiguous=true;
      else matches.push(found);
    }
    if (pending) return {loading:true,wait:'dates'};
    if (ambiguous) return unknown();
    if (matches.length) return pick(matches);
    // None at the company's page: a role linked to no page, by the company's exact name.
    if (named.length) {
      const found = named.map(card=>expandable(card) ? 'ambiguous' : employment([...card.querySelectorAll(captions)].filter(visible).map(n=>ranges(text(n))).filter(Boolean)));
      if (found.includes('pending')) return {loading:true,wait:'dates'};
      if (found.includes('ambiguous')) return unknown();
      const chosen = pick(found);
      return chosen.current === null ? chosen : {...chosen, by_name:true};
    }
    // An Experience skeleton (or other employers hydrating first) does not
    // establish that the requested company's employment is absent: only every
    // role shown with its dates, none of them at the company's page, does.
    return undated ? {loading:true,wait:'roles'} : {absent:true};
  }
  // A company's name to compare: lower case, punctuation and legal suffixes (Sdn Bhd, Berhad, Ltd...) aside.
  function companyKey(value) {
    return compact(value).toLowerCase().replace(/&/g,' and ').replace(/[^\p{L}\p{N} ]+/gu,' ')
      .replace(/\b(?:sdn|bhd|berhad|pte|ltd|limited|inc|incorporated|plc|llc|corp|corporation|co|m)\b/g,' ').replace(/\s+/g,' ').trim();
  }
  function nextHRSearch(signature, company, country, keywords, pinned) {
    const snapshot = readHRSearch(company,country,keywords,pinned);
    if (snapshot.loading || !signature || snapshot.signature !== signature) throw Error('The HR results changed before paging.');
    const button = hrNextButton(); if (!snapshot.hasNext || !button) return false;
    button.click(); return true;
  }
  globalThis.SourcerReader = {readSearch, next, search, readProfile, profileURL, readJob, readJobSearch, nextJobSearch, scrollJobSearch, jobSearchContext, readJobPick, jobTargets,
    readCompanyJobsID, openCompanyJobs, readHRCompany, hrCompanyOpen, hrCompanyOnly, hrCompanyApply, hrCountryOpen, hrCountryType, hrCountryPick, hrCountryApply, peopleCountrySelected, readHRSearch, nextHRSearch, readHRJoined, prepareHRJoined,jobUnavailable,companyKey};
})();

