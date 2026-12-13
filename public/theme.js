// Apply the saved theme before first paint to avoid a flash of the wrong theme.
// Externalised (not inline) so the Content-Security-Policy can forbid inline
// scripts entirely — no script-src 'unsafe-inline' needed in production.
(function () {
  try {
    var t = localStorage.getItem('theme');
    if (t === 'light') document.documentElement.classList.remove('dark');
    else document.documentElement.classList.add('dark');
  } catch (e) {
    /* localStorage unavailable — default (dark) class from HTML stands. */
  }
})();
