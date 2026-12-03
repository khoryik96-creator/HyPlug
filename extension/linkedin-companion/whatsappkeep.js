/*
 * Runs in WhatsApp Web's own page (1.11.0), before it starts: a file's
 * address (blob:) WhatsApp makes to download it is let go a minute later
 * instead of at once, so the companion's Import CV and Create job can still
 * read the file after stopping the download. Nothing else is changed.
 */
(() => {
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = url => { setTimeout(() => { revoke(url); }, 60000); };
})();
