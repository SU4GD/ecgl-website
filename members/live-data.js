/*
 * Connects the members' pages to the Secretary's admin page (secretary.html).
 * Load this straight after events.js.
 *
 * ECGL_ADMIN_API is the web address of the admin service on Amazon (see backend/README.md).
 *   - Left empty: PREVIEW. Changes made on the admin page are kept only in that person's own browser.
 *   - Filled in: LIVE. Pages use live/site-data.js, which the admin page rewrites at every save.
 *     events.js is then only the starting point, and a fallback if the live file can't be loaded.
 */
window.ECGL_ADMIN_API = '';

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
