// Runs before the page is drawn: inside Xaman, Xaman's own background shows through and its theme sets the colours, from the first paint.
(function () {
  var q = new URLSearchParams(location.search), c = document.documentElement.classList, s = (q.get('xAppStyle') || '').toUpperCase();
  if (!q.has('xAppToken') && !/xumm\/xapp/i.test(navigator.userAgent)) return;
  c.add('xapp'); if (s === 'LIGHT') c.add('xapp-light'); else if (s) c.add('xapp-dark');
})();
