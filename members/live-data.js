/*
 * Connects the members' pages to the Secretary's admin page (secretary.html).
 * Load this straight after events.js.
 *
 * gate.js works out which of these applies, and sets ECGL_ADMIN_API:
 *   - Empty: PREVIEW. Changes made on the admin page are kept only in that person's own browser.
 *   - Filled in: LIVE. Pages use live/site-data.js, which the admin page rewrites at every save.
 *     events.js is then only the starting point, and a fallback if the live file can't be loaded.
 */
if (window.ECGL_ADMIN_API) {
  document.write('<script src="live/site-data.js"><\/script>');
} else {
  try {
    var ecglPreview = JSON.parse(localStorage.getItem('ecglAdminPreview2') || 'null');
    if (ecglPreview && ecglPreview.site) {
      window.ECGL_EVENTS = ecglPreview.site.events;
      window.ECGL_DOCUMENTS = ecglPreview.site.documents;
    }
  } catch (e) { /* storage blocked: the pages use events.js */ }
}
