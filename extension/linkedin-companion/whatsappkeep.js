/*
 * Runs in WhatsApp Web's own page (1.11.0), before it starts: a file's
 * address (blob:) WhatsApp makes to download it is let go a minute later
 * instead of at once, so the companion's Import CV and Create job can still
 * read the file after stopping the download. Only while whatsapp.js is taking
 * a file (it marks the page, data-hyplug-keep-until, until when: 1.13.3); any
 * other address (a thumbnail, a voice note) is let go at once, as WhatsApp asks.
 */
(() => {
  const revoke = URL.revokeObjectURL.bind(URL);
  const taking = () => Date.now() < Number(document.documentElement?.getAttribute('data-hyplug-keep-until') || 0);
  URL.revokeObjectURL = url => {
    if (taking()) setTimeout(() => { revoke(url); }, 60000);
    else revoke(url);
  };
})();
