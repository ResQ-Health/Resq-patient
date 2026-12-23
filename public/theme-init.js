// Runs before the app. Reads the saved theme choice (system, light or dark) and applies it.
(function () {
  // Light unless the person chooses otherwise (Preferences > Appearance).
  var pref = 'light';
  try { pref = localStorage.getItem('resq_theme') || 'light'; } catch (e) {}
  var dark = pref === 'dark' || (pref === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
