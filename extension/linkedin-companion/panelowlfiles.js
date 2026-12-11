// Owl's files and voice in the side panel (1.19.0; sideowl.js is the worker's
// side), as the owner asked: "make owl able to upload jd/candidate profile
// drag and drop", and ask it aloud.
// - A CV or job description dropped on Owl (or picked with the paperclip)
//   shows as a card: Add as candidate imports it into the open HyPlug, as a
//   CV from WhatsApp is (the candidate's name and Open once it is read);
//   Create job opens HyPlug's Add job filled in from it. One file at a time.
// - The microphone records a question; Stop sends it to HyPlug's speech
//   reader (Whisper), and the words are asked as if typed. The first time,
//   Chrome may need the microphone allowed in a tab of the companion's own.
// Nothing is kept: the file and the recording pass through memory only.
(() => {
  const $ = id => document.getElementById(id);
  const ask = (action, args) => globalThis.hyplugPanel.ask(action, args);
  const TYPES = /\.(pdf|docx?|odt|rtf|txt|jpe?g|png|webp|heic|heif|tiff?|bmp)$/i;
  const MAX_BYTES = 20 * 1024 * 1024;
  const MAX_SPEECH_MS = 2 * 60_000;
  const view = {file: null, busy: '', result: null, error: '', recording: null, listening: false};

  const size = n => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  /** The bytes as base64 (FileReader's data: address, without its head). */
  const base64 = blob => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(new Error('The file could not be read.'));
    r.readAsDataURL(blob);
  });

  function render() {
    const card = $('owl-file');
    card.hidden = !view.file;
    if (view.file) {
      $('owl-file-name').textContent = view.file.name;
      $('owl-file-size').textContent = size(view.file.size);
      for (const id of ['owl-file-cv', 'owl-file-job']) $(id).disabled = !!view.busy;
      $('owl-file-cv').textContent = view.busy === 'cv' ? 'Adding…' : 'Add as candidate';
      $('owl-file-job').textContent = view.busy === 'job' ? 'Opening…' : 'Create job';
      $('owl-file-status').textContent = view.busy === 'cv' ? 'HyPlug is reading the CV…' : view.busy === 'job' ? 'Opening Add job in HyPlug…' : '';
    }
    const r = view.result;
    $('owl-file-result').hidden = !r;
    if (r) { $('owl-file-text').textContent = r.text; $('owl-file-open').hidden = !r.url; }
    $('owl-file-error').textContent = view.error;
    const mic = $('owl-mic');
    mic.setAttribute('aria-pressed', String(!!view.recording));
    mic.disabled = view.listening;
    mic.title = view.recording ? 'Stop, and ask' : view.listening ? 'Reading what you said…' : 'Ask aloud';
    mic.setAttribute('aria-label', mic.title);
    $('owl-voice').textContent = view.recording ? 'Listening… click the microphone again to ask.' : view.listening ? 'Reading what you said…' : '';
  }

  function take(file) {
    view.result = null; view.error = '';
    if (!file) return render();
    if (!TYPES.test(file.name)) { view.error = 'Owl takes a CV or job description: a PDF, Word, ODT, RTF or text file, or a picture.'; return render(); }
    if (file.size > MAX_BYTES) { view.error = 'The file is over 20 MB.'; return render(); }
    view.file = file;
    render();
  }

  async function send(what) {
    const file = view.file;
    if (!file || view.busy) return;
    view.busy = what; view.error = ''; view.result = null;
    render();
    try {
      const r = await ask('owlFile', {what, file: {name: file.name, type: file.type, data: await base64(file)}});
      if (what === 'job') view.result = {text: `Add job opened in HyPlug with ${file.name}: check it, then Save.`, url: r.url};
      else view.result = {text: r.status === 'duplicate' ? `Already in HyPlug: ${r.candidateName || file.name}` + (r.why ? ` (${r.why})` : '')
        : r.status === 'reading' ? `HyPlug is still reading ${file.name}: it shows in its bell when done.` : `Added: ${r.candidateName || file.name}`, url: r.url};
      if (view.file === file) view.file = null; // not a file dropped meanwhile
    } catch (e) { view.error = e.message; } finally { view.busy = ''; render(); }
  }

  // ---- The voice: recorded here, read by HyPlug's speech reader, asked as if typed.
  async function startRecording() {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio: true});
    } catch (e) {
      // A side panel cannot ask for the microphone itself: a tab of the companion's own asks once.
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') {
        view.error = 'Allow the microphone in the tab that opened, then click the microphone again.';
        chrome.tabs.create({url: chrome.runtime.getURL('micallow.html')}).catch(() => {});
      } else view.error = 'No microphone was found.';
      return render();
    }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(t => globalThis.MediaRecorder?.isTypeSupported?.(t)) || '';
    const recorder = new MediaRecorder(stream, type ? {mimeType: type} : undefined);
    const parts = [];
    recorder.ondataavailable = e => { if (e.data?.size) parts.push(e.data); };
    recorder.onstop = () => { stream.getTracks().forEach(t => t.stop()); void heard(new Blob(parts, {type: recorder.mimeType || type || 'audio/webm'})); };
    recorder.start();
    view.recording = {recorder, timer: setTimeout(() => { stopRecording(); }, MAX_SPEECH_MS)};
    view.error = '';
    render();
  }

  function stopRecording() {
    const r = view.recording;
    if (!r) return;
    clearTimeout(r.timer);
    view.recording = null;
    view.listening = true;
    render();
    r.recorder.stop();
  }

  async function heard(blob) {
    try {
      if (!blob.size) throw new Error('Nothing was recorded.');
      const r = await ask('owlListen', {audio: {type: blob.type, data: await base64(blob)}});
      const words = String(r.text || '').trim();
      if (!words) throw new Error('Owl heard nothing: try again, a little closer to the microphone.');
      await globalThis.hyplugOwlPanel.askText(words);
    } catch (e) { view.error = e.message; } finally { view.listening = false; render(); }
  }

  // ---- Dropping: anywhere on Owl's pane; the paperclip picks a file instead.
  const pane = $('pane-owl');
  const hasFiles = e => Array.from(e.dataTransfer?.types || []).includes('Files');
  pane.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); pane.classList.add('owl-dropping'); });
  pane.addEventListener('dragleave', e => { if (!pane.contains(e.relatedTarget)) pane.classList.remove('owl-dropping'); });
  pane.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    pane.classList.remove('owl-dropping');
    take(e.dataTransfer.files?.[0] || null);
  });
  $('owl-attach').addEventListener('click', () => { $('owl-attach-input').click(); });
  $('owl-attach-input').addEventListener('change', e => { take(e.target.files?.[0] || null); e.target.value = ''; });
  $('owl-file-cv').addEventListener('click', () => { void send('cv'); });
  $('owl-file-job').addEventListener('click', () => { void send('job'); });
  $('owl-file-clear').addEventListener('click', () => { view.file = null; view.error = ''; render(); });
  $('owl-file-open').addEventListener('click', () => {
    const url = view.result?.url;
    if (url) ask('openHyPlug', {url}).catch(e => { view.error = e.message; render(); });
  });
  $('owl-mic').addEventListener('click', () => { if (view.recording) stopRecording(); else if (!view.listening) void startRecording(); });

  render();
  globalThis.hyplugOwlFiles = {take, send, heard, view};
})();
