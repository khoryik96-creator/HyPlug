// Allows the microphone for Owl (1.19.0): a side panel cannot ask Chrome for
// it, so this tab of the companion's own asks once; once allowed, Owl's
// microphone works in every side panel. Nothing is recorded here.
(() => {
  const state = document.getElementById('mic-state');
  const again = document.getElementById('mic-again');
  async function allow() {
    again.hidden = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      stream.getTracks().forEach(t => t.stop());
      state.textContent = 'Allowed. Close this tab and click the microphone in Owl again.';
    } catch (e) {
      state.textContent = e?.name === 'NotFoundError' ? 'No microphone was found on this computer.'
        : 'Not allowed. Click the camera or lock icon in the address bar, allow the microphone, then Ask again.';
      again.hidden = false;
    }
  }
  again.addEventListener('click', () => { void allow(); });
  void allow();
})();
