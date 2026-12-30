/*
 * TEMPORARY PREVIEW LOGIN CHECK - for the committee review on GitHub only.
 * This is NOT real security: anyone who reads this code, or types a page's
 * address directly, can get past it. DELETE gate.js and login.html, and remove
 * the <script src="gate.js"></script> line from every members page, before
 * launch. The live site will use the cPanel password instead.
 */
(function () {
  var here = location.pathname.split('/').pop() || 'index.html';
  // The admin page has its own sign-in, as it will on the live site
  var needed = here === 'secretary.html' ? 'ecglPreviewAdmin' : 'ecglPreview';
  try {
    if (sessionStorage.getItem(needed) === 'yes') return;
  } catch (e) { /* storage blocked: fall through to login */ }
  location.replace('login.html?next=' + encodeURIComponent(here));
})();
