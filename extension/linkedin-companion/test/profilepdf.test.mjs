// A profile saved as LinkedIn's own PDF, for a new candidate (profilepdf.js):
// Save to PDF clicked in a background tab, the browser's download of it
// stopped and taken off the list, the file fetched with the recruiter's
// sign-in, only from LinkedIn, and only a PDF.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

import {browser, op, profile} from './browser.mjs';

const ambry = 'https://www.linkedin.com/ambry/?x-li-ambry-ep=AQ-example&x-ambry-um-filename=Profile.pdf';
const pdf = new TextEncoder().encode('%PDF-1.4\n% a LinkedIn profile\n%%EOF\n');
const ask = (args = {}) => ({action: 'profilePdf', args: {operation_id: op, url: profile, ...args}});
const bytesOf = base64 => Uint8Array.from(atob(base64), c => c.charCodeAt(0));

// LinkedIn's page: More opened, then Save to PDF clicked; after the click,
// LinkedIn hands the browser its PDF (handOver). made: the bytes of a file the page made (blob:).
function linkedin(handOver, made = pdf) {
  let steps = 0;
  return (tab, args) => {
    if (String(args[0]).startsWith('blob:')) return btoa(String.fromCharCode(...made)); // a page's own file, read in it
    steps++;
    if (steps === 1) return {loading: true, step: 'menu', name: 'Ana Lim'};
    if (steps === 2) { setTimeout(() => handOver(tab), 0); return {clicked: true, name: 'Ana Lim'}; }
    throw Error('Save to PDF was clicked once only');
  };
}

const served = (body = pdf, headers = {}) => async (url, options) => {
  served.asked.push({url, credentials: options?.credentials});
  return {ok: true, headers: {get: name => headers[name.toLowerCase()] ?? null}, arrayBuffer: async () => body.buffer.slice(0)};
};
served.asked = [];

test("saves a profile as LinkedIn's PDF: the download stopped, the file fetched with the sign-in, the tab closed", async () => {
  served.asked = [];
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.download({id: 5, url: ambry, finalUrl: ambry, mime: 'application/pdf', filename: ''});
  })});
  const {result} = await b.send(ask());
  assert.equal(result.name, 'Ana Lim');
  assert.equal(result.file_name, 'LinkedIn - Ana Lim.pdf', 'named after the person, not Profile.pdf (one name for every profile)');
  assert.deepEqual(bytesOf(result.pdf), pdf);
  assert.deepEqual(served.asked, [{url: ambry, credentials: 'include'}], "fetched from LinkedIn with the recruiter's sign-in");
  assert.deepEqual(b.done.cancelled, [5], 'not saved in Downloads');
  assert.deepEqual(b.done.erased, [5], 'and not on the Downloads list');
  assert.equal(b.tabs.size, 1, 'its tab is closed (the HyPlug tab stays)');
});

test('a download already finished is deleted from the Downloads folder', async () => {
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.done.states.set(6, 'complete');
    b.download({id: 6, url: ambry, mime: 'application/pdf'});
  })});
  assert.ok((await b.send(ask())).result.pdf);
  assert.deepEqual(b.done.removed, [6]);
});

test('a PDF the page made itself is read in its tab', async () => {
  const b = browser({fast: true, page: linkedin(() => {
    b.download({id: 7, url: 'blob:https://www.linkedin.com/0b1c2d3e', mime: 'application/pdf'});
  })});
  assert.deepEqual(bytesOf((await b.send(ask())).result.pdf), pdf);
});

test('a PDF LinkedIn shows in a tab of its own is taken, and that tab closed', async () => {
  const b = browser({fast: true, fetch: served(), page: linkedin(tab => {
    b.tabs.set(30, {id: 30, url: 'about:blank', status: 'complete', active: false, windowId: 7, openerTabId: tab.id, groupId: -1});
    b.navigate(30, ambry);
  })});
  assert.ok((await b.send(ask())).result.pdf);
  assert.equal(b.tabs.has(30), false, 'its tab closed');
  assert.equal(b.tabs.size, 1);
});

test("only LinkedIn's PDF is taken: another site's download is left alone", async () => {
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.download({id: 8, url: 'https://evil.test/Profile.pdf', mime: 'application/pdf'});
    b.download({id: 9, url: 'https://www.linkedin.com/in/ana-lim-example/', mime: 'text/html'});
  })});
  assert.match((await b.send(ask())).error, /did not hand over the PDF.*save it yourself/);
  assert.deepEqual(b.done.cancelled, [], 'not ours to stop');
  assert.equal(b.tabs.size, 1);
});

test('what LinkedIn hands over must be a PDF, and not larger than HyPlug takes', async () => {
  const page = () => linkedin(() => { b.download({id: 10, url: ambry, mime: 'application/pdf'}); });
  let b = browser({fast: true, fetch: served(new TextEncoder().encode('<html>Sign in</html>')), page: page()});
  assert.match((await b.send(ask())).error, /did not hand over a PDF \(a download that came was not one: it was left in Downloads\)/);
  assert.deepEqual(b.done.given, [ambry], 'not a PDF: given back to Downloads, not lost');
  b = browser({fast: true, fetch: served(pdf, {'content-length': String(11 * 1024 * 1024)}), page: page()});
  assert.match((await b.send(ask())).error, /larger than HyPlug takes/);
  assert.deepEqual(b.done.given, [ambry], 'not taken: given back');
});

test("a file of the recruiter's taken meanwhile (LinkedIn's file server, no type) is given back once its bytes are not a PDF, and LinkedIn's PDF is still taken", async () => {
  const attachment = 'https://media.licdn.com/dms/prv/document/message-attachment';
  const docx = new TextEncoder().encode('PK\x03\x04 a Word file');
  const asked = [];
  const fetch = async url => {
    asked.push(url);
    return {ok: true, headers: {get: () => null}, arrayBuffer: async () => (url === attachment ? docx : pdf).buffer.slice(0)};
  };
  const later = (hops, then) => (hops ? setTimeout(() => later(hops - 1, then), 0) : then());
  const b = browser({fast: true, fetch, page: linkedin(() => {
    // From a message in another tab: its file server is given only LinkedIn's address, and its type says nothing.
    b.download({id: 41, url: attachment, mime: 'application/octet-stream', filename: '', referrer: 'https://www.linkedin.com/'});
    later(30, () => b.download({id: 42, url: ambry, mime: 'application/pdf', referrer: profile + '/'}));
  })});
  const answer = await b.send(ask());
  assert.equal(answer.error, undefined);
  assert.deepEqual(bytesOf(answer.result.pdf), pdf, "LinkedIn's PDF, not the Word file");
  assert.deepEqual(asked, [attachment, ambry]);
  assert.deepEqual(b.done.given, [attachment], 'the Word file downloaded again, as the recruiter asked');
  assert.deepEqual(b.done.cancelled, [41, 42], 'its new download is not stopped');
  assert.deepEqual(b.done.erased.sort(), [41, 42], 'the stopped copy off the list (the new one stays), and the PDF');
  assert.deepEqual(b.done.removed, []);
});

test('a download taken but never proven a PDF (its file could not be fetched) is given back when Get PDF ends, not erased', async () => {
  const file = 'https://media.licdn.com/dms/prv/document/x';
  const failing = async () => ({ok: false, headers: {get: () => null}});
  const b = browser({fast: true, fetch: failing, page: linkedin(() => {
    b.download({id: 51, url: file, mime: '', referrer: 'https://www.linkedin.com/'});
  })});
  assert.match((await b.send(ask())).error, /did not hand over the PDF/);
  assert.deepEqual(b.done.given, [file]);
  assert.deepEqual(b.done.erased, [51], 'the stopped copy only, once downloaded again');
  assert.deepEqual(b.done.removed, []);
});

test("a download from another tab held while a noted address is read is given back, not erased, when the noted one is the PDF", async () => {
  const attachment = 'https://media.licdn.com/dms/prv/document/message-attachment';
  let b;
  const fetch = async url => {
    // The recruiter downloads a message's attachment in another tab while the noted address is being read.
    if (url === ambry) b.download({id: 61, url: attachment, mime: 'application/octet-stream', filename: '', referrer: 'https://www.linkedin.com/'});
    return {ok: true, headers: {get: () => null}, arrayBuffer: async () => pdf.buffer.slice(0)};
  };
  b = browser({fast: true, fetch, page: linkedin(tab => { tab.noted = [ambry]; })});
  const answer = await b.send(ask());
  assert.equal(answer.error, undefined);
  assert.deepEqual(bytesOf(answer.result.pdf), pdf);
  assert.deepEqual(b.done.given, [attachment], 'never proven a PDF: downloaded again, as the recruiter asked');
  assert.deepEqual(b.done.removed, [], 'its file never deleted');
});

test("a download from this profile that is not a PDF fails at once (LinkedIn's answer was not one)", async () => {
  const b = browser({fast: true, fetch: served(new TextEncoder().encode('<html>Sign in</html>')), page: linkedin(() => {
    b.download({id: 62, url: ambry, mime: 'application/pdf', referrer: profile + '/'});
  })});
  const answer = await b.send(ask());
  assert.equal(answer.error, 'LinkedIn did not hand over a PDF. Try again.', 'said at once, not after waiting out every read');
});

const picture = 'https://www.linkedin.com/ambry/?x-li-ambry-ep=AQ-picture&x-ambry-um-filename=Profile.pdf';
const pictureOrPdf = async url => ({ok: true, headers: {get: () => null},
  arrayBuffer: async () => (url === picture ? new TextEncoder().encode('\x89PNG') : pdf).buffer.slice(0)});
// A tab opened from the profile's tab (opener), going to the picture's address.
const opened = (b, id, opener) => {
  b.tabs.set(id, {id, url: 'about:blank', status: 'complete', active: false, windowId: 7, openerTabId: opener, groupId: -1});
  b.navigate(id, picture);
};

test("a tab our own background tab opened that holds no PDF fails at once (LinkedIn's answer was not one), and is closed", async () => {
  const b = browser({fast: true, fetch: pictureOrPdf, page: linkedin(tab => { opened(b, 31, tab.id); })});
  const answer = await b.send(ask());
  assert.equal(answer.error, 'LinkedIn did not hand over a PDF. Try again.', 'said at once, not after waiting out every read');
  assert.equal(b.tabs.has(31), false, 'the tab with the picture closed');
  assert.deepEqual(b.done.given, [], 'nothing went to Downloads');
});

test('a tab opened from the profile tab the recruiter looked at, not a PDF, is closed and the wait goes on', async () => {
  const b = browser({fast: true, fetch: pictureOrPdf, page: linkedin(tab => {
    b.look(tab.id); // the recruiter's now: a tab it opens may be their own click
    setTimeout(() => {
      opened(b, 31, tab.id);
      setTimeout(() => { b.download({id: 63, url: ambry, mime: 'application/pdf', referrer: profile + '/'}); }, 0);
    }, 0);
  })});
  const answer = await b.send(ask());
  assert.equal(answer.error, undefined);
  assert.deepEqual(bytesOf(answer.result.pdf), pdf);
  assert.equal(b.tabs.has(31), false, 'the tab with the picture closed');
});

test('when no PDF came, what was not one is said by where it came from: a tab, or a download not left in Downloads', async () => {
  const b = browser({fast: true, fetch: pictureOrPdf, page: linkedin(tab => {
    b.look(tab.id);
    setTimeout(() => { opened(b, 31, tab.id); }, 0);
  })});
  const fromTab = (await b.send(ask())).error;
  assert.match(fromTab, /did not hand over a PDF \(a tab LinkedIn opened did not hold one\)/);
  assert.doesNotMatch(fromTab, /Downloads/, 'nothing was downloaded');
  assert.deepEqual(b.done.given, []);
  // A file the page made (blob:) that is not a PDF cannot be downloaded again: it is not in Downloads.
  const made = browser({fast: true, page: linkedin(() => {
    made.download({id: 64, url: 'blob:https://www.linkedin.com/7c8d9e0f', mime: ''});
  }, new TextEncoder().encode('<html>Sign in</html>'))});
  const fromPage = (await made.send(ask())).error;
  assert.match(fromPage, /did not hand over a PDF \(a download that came was not one\)/);
  assert.deepEqual(made.done.given, []);
});

test('says when LinkedIn shows no Save to PDF, and how to do it by hand', async () => {
  const b = browser({fast: true, page: () => ({loading: true, step: 'more', name: 'Ana Lim'})});
  assert.match((await b.send(ask())).error, /no Save to PDF on this profile.*More › Save to PDF/);
  assert.equal(b.tabs.size, 1);
});

test('a sign-in or check page, another profile, or a link that is not a profile stops it', async () => {
  let b = browser({fast: true, page: () => ({blocked: 'LinkedIn needs you to sign in or complete a check. Nothing was saved.'})});
  assert.match((await b.send(ask())).error, /sign in/);
  b = browser({fast: true, page: () => ({failed: true})});
  assert.match((await b.send(ask())).error, /could not be confirmed/);
  for (const url of ['https://evil.test/in/ana', 'https://www.linkedin.com/in/ana/details', 'https://www.linkedin.com/company/maju/']) {
    assert.match((await browser().send(ask({url}))).error, /Paste their LinkedIn profile link/, url);
  }
});

test('a companion installed without the right to stop downloads says to load it again', async () => {
  const b = browser({downloads: false});
  assert.match((await b.send(ask())).error, /download it again from Settings › LinkedIn companion/);
  assert.equal(b.tabs.size, 1, 'no tab opened');
});

test("another LinkedIn tab saving someone else's PDF meanwhile: that one is left alone, this profile's is taken", async () => {
  served.asked = [];
  const theirs = 'https://www.linkedin.com/ambry/?x-li-ambry-ep=AQ-theirs&x-ambry-um-filename=Profile.pdf';
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.download({id: 11, url: theirs, mime: 'application/pdf', referrer: 'https://www.linkedin.com/in/someone-else/'});
    b.download({id: 12, url: ambry, mime: 'application/pdf', referrer: profile + '/'});
  })});
  assert.ok((await b.send(ask())).result.pdf);
  assert.deepEqual(served.asked.map(a => a.url), [ambry], "only the asked profile's PDF");
  assert.deepEqual(b.done.cancelled, [12], 'the other download is not ours to stop');
});

test('a link with a stray % in it is still named by its person', async () => {
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.download({id: 13, url: ambry, mime: 'application/pdf'});
  })});
  const {result, error} = await b.send(ask({url: 'https://www.linkedin.com/in/ana-lim%E0'}));
  assert.equal(error, undefined);
  assert.equal(result.file_name, 'LinkedIn - Ana Lim.pdf');
});

test("LinkedIn's file server, given only LinkedIn's address as referrer, still hands over this profile's PDF", async () => {
  const media = 'https://media.licdn.com/dms/document/Profile.pdf';
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.download({id: 14, url: media, mime: 'application/pdf', referrer: 'https://www.linkedin.com/'});
  })});
  assert.ok((await b.send(ask())).result.pdf);
  assert.deepEqual(b.done.cancelled, [14]);
});

test("LinkedIn's newer PDF address (no .pdf, no ambry, no type yet) is taken once Save to PDF was clicked", async () => {
  const newer = 'https://www.linkedin.com/voyager/api/download/abc123';
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.download({id: 12, url: newer, finalUrl: newer, mime: '', filename: ''});
  })});
  const {result} = await b.send(ask());
  assert.deepEqual(bytesOf(result.pdf), pdf);
  assert.deepEqual(b.done.cancelled, [12], 'not saved in Downloads');
});

test('a PDF LinkedIn takes a while to make is still waited for (longer than the 20 seconds of before 1.13.0)', async () => {
  const later = (hops, then) => (hops ? setTimeout(() => later(hops - 1, then), 0) : then());
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    later(80, () => b.download({id: 14, url: ambry, mime: 'application/pdf'})); // some 80 half-second steps on
  })});
  const answer = await b.send(ask());
  assert.equal(answer.error, undefined);
  assert.deepEqual(bytesOf(answer.result.pdf), pdf);
});

test("a PDF the page made, its download blocked by Chrome (no download at all), is taken from the page", async () => {
  const b = browser({fast: true, fetch: served(), page: linkedin(tab => { tab.noted = ['https://www.linkedin.com/feed/', 'blob:https://www.linkedin.com/5e6f7a8b']; })});
  const answer = await b.send(ask());
  assert.equal(answer.error, undefined);
  assert.deepEqual(bytesOf(answer.result.pdf), pdf, 'read in its tab');
});

test("a LinkedIn file address the page was given (its download blocked) is fetched with the sign-in", async () => {
  served.asked = [];
  const b = browser({fast: true, fetch: served(), page: linkedin(tab => { tab.noted = [ambry]; })});
  const answer = await b.send(ask());
  assert.deepEqual(bytesOf(answer.result.pdf), pdf);
  assert.deepEqual(served.asked, [{url: ambry, credentials: 'include'}]);
});

test('each address the page noted is tried until one is a PDF (a picture\'s is passed over)', async () => {
  const picture = 'https://www.linkedin.com/ambry/?x-li-ambry-ep=AQ-picture';
  const fetch = async url => ({ok: true, headers: {get: () => null},
    arrayBuffer: async () => (url === picture ? new TextEncoder().encode('\x89PNG') : pdf).buffer.slice(0)});
  const b = browser({fast: true, fetch, page: linkedin(tab => { tab.noted = [picture, ambry]; })});
  const answer = await b.send(ask());
  assert.equal(answer.error, undefined);
  assert.deepEqual(bytesOf(answer.result.pdf), pdf);
});

test('a noted PDF that failed for a moment is tried again; one too large says so', async () => {
  let failures = 1;
  const flaky = async () => (failures-- > 0 ? {ok: false, headers: {get: () => null}} : {ok: true, headers: {get: () => null}, arrayBuffer: async () => pdf.buffer.slice(0)});
  const again = browser({fast: true, fetch: flaky, page: linkedin(tab => { tab.noted = [ambry]; })});
  assert.deepEqual(bytesOf((await again.send(ask())).result.pdf), pdf, 'the second try');
  const big = async () => ({ok: true, headers: {get: name => (name === 'content-length' ? String(11 * 1024 * 1024) : null)}, arrayBuffer: async () => pdf.buffer.slice(0)});
  const large = browser({fast: true, fetch: big, page: linkedin(tab => { tab.noted = [ambry]; })});
  assert.match((await large.send(ask())).error, /larger than HyPlug takes/);
});

test('once the PDF is taken, a late copy of it is kept out of Downloads, never a file from another LinkedIn tab', async () => {
  let b;
  b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.download({id: 21, url: ambry, mime: 'application/pdf'});
    b.download({id: 22, url: ambry, mime: 'application/pdf'}); // its late copy
    b.download({id: 23, url: 'https://www.linkedin.com/ambry/?x-li-ambry-ep=AQ-message-file', mime: 'application/pdf', referrer: 'https://www.linkedin.com/'});
  })});
  assert.ok((await b.send(ask())).result.pdf);
  assert.deepEqual(b.done.cancelled, [21, 22], "another tab's download is left alone");
});

test("while it waits, the recruiter's own downloads in other LinkedIn tabs are left alone (a message's CV, a PDF attachment)", async () => {
  served.asked = [];
  const messaging = 'https://www.linkedin.com/messaging/thread/2-abc/';
  const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const b = browser({fast: true, fetch: served(), page: linkedin(() => {
    b.download({id: 31, url: 'https://www.linkedin.com/dms/prv/document/CV', mime: docx, filename: '', referrer: messaging});
    b.download({id: 32, url: 'https://www.linkedin.com/ambry/?x-li-ambry-ep=AQ-attachment&x-ambry-um-filename=CV.pdf', mime: 'application/pdf', referrer: messaging});
    b.download({id: 33, url: 'https://media.licdn.com/dms/document/CV', mime: docx, referrer: 'https://www.linkedin.com/'}); // a file server: given only LinkedIn's address
    b.download({id: 34, url: 'https://www.linkedin.com/dms/prv/archive', mime: 'application/zip', referrer: 'https://www.linkedin.com/feed/'});
    b.download({id: 35, url: ambry, mime: 'application/pdf', referrer: profile + '/'});
  })});
  const answer = await b.send(ask());
  assert.equal(answer.error, undefined);
  assert.deepEqual(served.asked.map(a => a.url), [ambry], "only this profile's PDF is read");
  assert.deepEqual(b.done.cancelled, [35], 'the others reach Downloads as the recruiter asked');
  assert.deepEqual(b.done.erased, [35]);
});

// ---- notePdfs itself, in a stand-in LinkedIn page (its own world).

function linkedinPage() {
  const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
  const dom = new JSDOM('<body></body>', {url: 'https://www.linkedin.com/in/ana-lim/', runScripts: 'outside-only'});
  const w = dom.window;
  w.Response = Response; // jsdom has none: Node's
  let revoked = [];
  w.URL.createObjectURL = o => `blob:https://www.linkedin.com/${o.type.includes('pdf') ? 'pdf' : 'png'}-${String(revoked.length)}`;
  w.URL.revokeObjectURL = u => { revoked.push(u); };
  w.HTMLAnchorElement.prototype.click = () => {};
  const source = readFileSync(new URL('../profilepdf.js', import.meta.url), 'utf8');
  w.eval(source.slice(source.indexOf('function notePdfs()'), source.indexOf('// What the page noted')));
  return {w, revoked: () => revoked};
}

test("the page notes LinkedIn's PDF after the click, never before, and keeps a blob: PDF to be read", async () => {
  const {w, revoked} = linkedinPage();
  w.eval('notePdfs()');
  // Before the click: a Featured document's address in an answer.
  await new w.Response('{"url":"https:\\/\\/www.linkedin.com\\/ambry\\/?x-li-ambry-ep=AQ-featured"}', {headers: {'content-type': 'application/json'}}).json();
  assert.equal(w.hyplugNotedPdfs.length, 1);
  w.eval('notePdfs()'); // again, just before Save to PDF is clicked: what came before is forgotten
  assert.deepEqual([...w.hyplugNotedPdfs], []);
  // After it: Save to PDF's answer, escaped as JSON, and the file the page makes and clicks.
  await new w.Response('{"value":"https:\\/\\/www.linkedin.com\\/ambry\\/?x-li-ambry-ep=AQ-pdf\\u0026x=1"}').text();
  const blob = w.URL.createObjectURL(new w.Blob(['%PDF'], {type: 'application/pdf'}));
  w.URL.createObjectURL(new w.Blob(['x'], {type: 'image/png'}));
  const a = w.document.createElement('a'); a.href = blob; a.click();
  assert.deepEqual([...w.hyplugNotedPdfs], ['https://www.linkedin.com/ambry/?x-li-ambry-ep=AQ-pdf&x=1', blob], 'not the picture');
  w.URL.revokeObjectURL(blob);
  assert.deepEqual(revoked(), [], 'kept a minute, to be read');
});

test('says what LinkedIn did when no PDF came: no download at all, or a download of another kind', async () => {
  const none = browser({fast: true, fetch: served(), page: linkedin(() => {})});
  assert.match((await none.send(ask())).error, /started no download after Save to PDF/);
  const other = browser({fast: true, fetch: served(), page: linkedin(() => {
    other.download({id: 13, url: 'https://media.licdn.com/x/photo', mime: 'image/jpeg'});
  })});
  const said = (await other.send(ask())).error;
  assert.match(said, /started a download from media\.licdn\.com \(image\/jpeg\)/);
  assert.doesNotMatch(said, /x\/photo/, 'its site and type, never its address');
});
