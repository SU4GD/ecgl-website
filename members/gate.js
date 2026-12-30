/*
 * Loaded first by every members' page, and by the login screen.
 *   REAL SITE: the locks are on Amazon (backend/front-door.js), so this only adds the Sign out button.
 *   PREVIEW (GitHub, or a page opened on your own computer): sends people to the login screen.
 *     That is NOT real security: anyone who reads this code can get past it.
 * The same files work in both places. Nothing needs changing at launch.
 */
(function () {
  var PREVIEW = /(^|\.)github\.io$|^(localhost|127\.0\.0\.1)?$/.test(location.hostname);
  // The address of the admin service. Empty means preview: changes stay in the visitor's own browser
  window.ECGL_ADMIN_API = PREVIEW ? '' : '/api';

  var here = location.pathname.split('/').pop() || 'index.html';
  function stored(name) { try { return sessionStorage.getItem(name); } catch (e) { return null; } }
  if (here === 'login.html') return;

  if (PREVIEW && stored(here === 'secretary.html' ? 'ecglPreviewAdmin' : 'ecglPreview') !== 'yes') {
    location.replace('login.html?next=' + encodeURIComponent(here));
    return;
  }

  // After signing out, the browser's Back button must not bring a page back
  window.addEventListener('pageshow', function (e) { if (e.persisted && stored('ecglSignedOut')) location.reload(); });

  document.addEventListener('DOMContentLoaded', function () {
    var nav = document.getElementById('site-nav'), button = document.createElement('button');
    button.type = 'button'; button.id = 'signOut'; button.textContent = 'Sign out';
    button.style.cssText = 'font:inherit;letter-spacing:inherit;text-transform:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left';
    // A full-size target in the phone menu
    if (window.matchMedia('(max-width:1000px)').matches) button.style.padding = '.85rem 0';
    button.addEventListener('click', async function () {
      // The admin page asks first if something has not been saved
      if (window.ecglBeforeSignOut && !(await window.ecglBeforeSignOut())) return;
      button.disabled = true;
      try {
        if (!PREVIEW) {
          var res = await fetch(window.ECGL_ADMIN_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"signOut"}' });
          if (!res.ok) throw new Error();
        }
      } catch (e) { button.disabled = false; button.textContent = 'Not signed out. Try again'; return; }
      try {
        sessionStorage.removeItem('ecglPreview'); sessionStorage.removeItem('ecglPreviewAdmin');
        sessionStorage.setItem('ecglSignedOut', 'yes');
      } catch (e) { /* storage blocked: nothing was kept */ }
      location.replace('login.html?signedout');
    });
    nav.appendChild(button);
  });
})();
