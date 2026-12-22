// Apply the saved theme before first paint to avoid a flash of the wrong theme.
// Externalised (not inline) so the Content-Security-Policy can forbid inline
// scripts entirely — no script-src 'unsafe-inline' needed in production.
(function () {
  try {
    var root = document.documentElement;
    root.classList.toggle('dark', localStorage.getItem('theme') !== 'light');
    root.dataset.palette = localStorage.getItem('palette') === 'classic' ? 'classic' : 'ink';
  } catch (e) {
    /* The HTML defaults also work when storage is disabled. */
  }
})();
