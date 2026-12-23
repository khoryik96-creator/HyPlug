// A real browser (Chromium through web/'s Playwright) for the page side of
// Connect + note: the companion's connect/*.js run in a mock LinkedIn page,
// in the order the worker injects them, so hit-testing, shadow roots and
// layout are real. Never skipped: no browser is a failure.
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(new URL('../../../web/package.json', import.meta.url));
const {chromium} = require('@playwright/test');

export const FILES = ['connect/dom.js', 'connect/find.js', 'connect/note.js', 'connect/send.js', 'connect/page.js'];
const code = FILES.map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n;\n');

/** Chromium: HP_E2E_CHROMIUM, the machine's Google Chrome (CI runners have it), else Playwright's own. args: more of its switches. */
export async function launch(args = []) {
  const exe = process.env.HP_E2E_CHROMIUM || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => existsSync(p));
  return chromium.launch({args, ...(exe ? {executablePath: exe} : {})});
}
/**
 * launch()'s switches for pages given a real site's address and served here (page.route): Chrome connects to that site
 * ahead of a page all the same, and asks it for its icon, which page.route never sees. With no proxy and no name found,
 * nothing leaves the machine.
 */
export const OFFLINE = ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'];

/** A page with html, the connect files loaded (as Chrome injects them: again on every run). */
export async function open(browser, html) {
  const page = await browser.newPage({viewport: {width: 1200, height: 800}});
  page.errors = [];
  page.on('pageerror', e => { page.errors.push(e.message); });
  await page.setContent(html);
  await page.addScriptTag({content: code});
  return page;
}

/** One run, as the worker calls it; extra(page) reads what the mock page noted. */
export async function run(page, note, opts = {}, read = () => ({})) {
  const res = await page.evaluate(([n, o]) => globalThis.hyplugLiConnect.connectWithNote(n, o), [note, opts]);
  return {res, ...(await page.evaluate(read))};
}

/** The invite dialog Kano's tests use: Add a note, Send without a note, a hidden box, Send. */
export const MODAL = `<div id="modal" role="dialog" class="artdeco-modal send-invite" tabindex="-1" style="display:none">
    <h2>Add a note to your invitation?</h2>
    <button class="artdeco-button"><span class="artdeco-button__text">Add a note</span></button>
    <button aria-label="Send without a note"><span class="artdeco-button__text">Send without a note</span></button>
    <div id="note-wrap" style="display:none"><textarea id="custom-message" name="message"></textarea></div>
    <button aria-label="Send invitation">Send</button>
  </div>`;

/** Kano's realistic mock profile: Connect in the top card ('direct') or under "More actions" ('more'). */
export function profileHtml(mode, {name = 'Ravi Kumar', modal = MODAL, extra = ''} = {}) {
  const first = name.split(' ')[0];
  return `<!doctype html><html><head><meta charset="utf-8">
  <style>#menu{position:fixed;top:120px;left:200px;background:#fff;border:1px solid #ccc}.artdeco-dropdown__item{display:block;padding:8px 12px}</style></head><body>
  <nav id="globalnav"><button aria-label="More" id="navmore">More</button></nav>
  <section id="topcard"><h1>${name}</h1>
    <button aria-label="Follow ${first}">Follow</button>
    <button aria-label="View in Recruiter">View in Recruiter</button>
    ${mode === 'direct' ? `<button aria-label="Invite ${first} to connect">Connect</button>` : '<button aria-label="More actions" id="profmore">More</button>'}
  </section>
  <div id="menu" style="display:none" role="menu">
    <div class="artdeco-dropdown__item" role="button" aria-label="Send ${first} a message"><svg width="10" height="10"></svg><span>Send profile in a message</span></div>
    <div class="artdeco-dropdown__item" role="button"><svg width="10" height="10"></svg><span>Save to PDF</span></div>
    <div class="artdeco-dropdown__item" role="button" aria-label="Follow ${first}"><svg width="10" height="10"></svg><span>Follow</span></div>
    <div class="artdeco-dropdown__item" role="button" aria-label="Invite ${first} to connect"><svg width="10" height="10"></svg><span>Connect</span></div>
    <div class="artdeco-dropdown__item" role="button"><svg width="10" height="10"></svg><span>Report / Block</span></div>
  </div>
  ${modal}${extra}
  <script>(function(){
    var modal=document.getElementById('modal'), menu=document.getElementById('menu'), noteWrap=document.getElementById('note-wrap');
    document.addEventListener('click', function(e){
      var t=e.target.closest('button, [role="button"]'); if(!t) return;
      var al=(t.getAttribute('aria-label')||'').toLowerCase();
      var tx=(t.textContent||'').replace(/\\s+/g,' ').trim().toLowerCase();
      if (t.id==='navmore') { window.__navMoreClicked=true; return; }
      if (al==='more actions') { window.__profMoreClicked=true; menu.style.display='block'; return; }
      if (al.indexOf('to connect')>=0 || tx==='connect') { window.__connectClicks=(window.__connectClicks||0)+1; if (modal) modal.style.display='block'; menu.style.display='none'; return; }
      if (tx==='add a note') { noteWrap.style.display='block'; t.style.display='none'; return; }
      if (al==='send without a note') { window.__sentWithoutNote=true; modal.style.display='none'; return; }
      if (al==='send invitation') { window.__sendClicked=true; modal.style.display='none'; }
    });
  })();</script></body></html>`;
}
