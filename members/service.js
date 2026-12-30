/*
 * How the Meeting RSVP page (dining.html) and the Secretary's admin page (secretary.html)
 * save things. Load it after events.js and live-data.js.
 *   LIVE:    asks the service on Amazon (backend/index.mjs).
 *   PREVIEW: keeps everything in this browser only, so both pages can be tried safely.
 *            A reply sent on the RSVP page then shows on the admin page in the same browser.
 */
window.ECGL_SERVICE = (function () {
  'use strict';
  var LIVE = Boolean(window.ECGL_ADMIN_API);

  function newId(prefix) {
    var bytes = crypto.getRandomValues(new Uint8Array(8));
    return prefix + '_' + Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function todayKey() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function byDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }
  // Members can reply until the end of the reply-by date, or of the meeting day if there isn't one
  function takingReplies(e) {
    var b = e.booking;
    return Boolean(e.type === 'meeting' && b && b.open && e.date >= todayKey() && (!b.closes || b.closes >= todayKey()));
  }
  function sameName(a, b) { var tidy = function (s) { return String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }; return tidy(a) === tidy(b); }

  // The titles UGLE uses, for the menus on both pages. backend/index.mjs has the same list
  var TITLES = { Bro: 'Brother', 'W Bro': 'Worshipful Brother', 'VW Bro': 'Very Worshipful Brother', 'RW Bro': 'Right Worshipful Brother', 'MW Bro': 'Most Worshipful Brother' };
  function titleOptions(chosen, blank) {
    return '<option value="">' + blank + '</option>' + Object.keys(TITLES).map(function (t) { return '<option value="' + t + '"' + (t === chosen ? ' selected' : '') + '>' + TITLES[t] + ' (' + t + ')</option>'; }).join('');
  }
  function named(who) { return (who.title ? who.title + ' ' : '') + who.name; }

  // The same kind of booking code as the real service gives (backend/index.mjs)
  function newCode() {
    var letters = 'BCDFGHJKMNPQRSTVWXYZ23456789', bytes = crypto.getRandomValues(new Uint8Array(6));
    return Array.from(bytes, function (b) { return letters[b % letters.length]; }).join('').replace(/^.../, '$&-');
  }
  function plainCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  /* ===== LIVE ===== */
  // The browser sends the visitor's pass by itself. onSignedOut is called if it has run out
  async function liveCall(action, details, onSignedOut) {
    var res, data;
    try {
      res = await fetch(window.ECGL_ADMIN_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ action: action }, details))
      });
    } catch (e) { throw new Error('Could not reach the website. Check your internet connection and try again.'); }
    try { data = await res.json(); } catch (e) { data = {}; }
    if (res.status === 401 && onSignedOut) onSignedOut();
    else if (res.status === 401) throw new Error('You have been signed out. Open the members’ area in another tab, sign in, then come back here and try again. Nothing you have typed is lost.');
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }

  /* ===== PREVIEW ===== */
  var PREVIEW_KEY = 'ecglAdminPreview2';
  // Made-up people, so the preview has a full room to seat
  function sampleReplies(id) {
    var names = ['Albert Albatross', 'Billy Birdie', 'Charlie Caddie', 'Derek Driver', 'Eddie Eagle', 'Freddie Fairway', 'Gordon Green', 'Harry Handicap', 'Ivan Iron', 'Jimmy Jigger', 'Kenny Knickers', 'Larry Links', 'Monty Mashie', 'Norman Niblick', 'Oscar Overlap', 'Percy Putter', 'Quentin Quarter', 'Ronnie Rough', 'Sidney Sandtrap', 'Terry Teepeg', 'Vernon Vardon-Grip', 'Wally Wedge'];
    var food = function (i) { return { starter: i % 3 ? 'Leek and potato soup' : 'Smoked salmon', secondCourse: '', main: i % 4 ? 'Roast beef' : 'Mushroom risotto', dessert: i % 2 ? 'Apple crumble' : 'Cheese and biscuits' }; };
    var needs = { 1: 'No nuts', 8: 'Vegetarian', 13: 'Gluten free' }, all = {};
    all[id] = names.map(function (name, i) {
      return { id: 'r_sample' + i, name: name, attendance: 'attending', dining: 'dining', apologies: '', memberMenu: food(i), dietary: needs[i] || '', paymentMethod: i % 3 ? 'bank-transfer' : 'pay-on-day',
        guests: i % 5 === 2 ? [{ id: 'g_sample' + i, name: name.split(' ')[0] + '’s Guest', menu: food(i + 1), dietary: '' }] : [] };
    }).concat([
      { id: 'r_sampleA', name: 'Bertie Bunker', attendance: 'attending', dining: 'not-dining', apologies: '', memberMenu: null, dietary: '', paymentMethod: '', guests: [] },
      { id: 'r_sampleB', name: 'Morris Mulligan', attendance: 'not-attending', dining: 'not-dining', apologies: 'Away with work', memberMenu: null, dietary: '', paymentMethod: '', guests: [] }
    ]);
    return all;
  }
  function startingEvents() {
    return (window.ECGL_EVENTS || []).filter(function (e) { return e && e.date; }).map(function (e) {
      return Object.assign({}, e, { id: e.id || newId('ev') });
    });
  }
  function previewStore() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(PREVIEW_KEY)); } catch (e) { /* start afresh */ }
    if (saved && saved.site) return saved;
    var events = startingEvents(), next = events.filter(function (e) { return e.type === 'meeting' && e.date >= todayKey(); }).sort(byDate)[0];
    if (next) {
      next.booking = { open: true, closes: '', cost: 35, payment: 'Account name: SAMPLE\nSort code: 00-00-00\nAccount number: 00000000', menu: {
        starters: [{ name: 'Leek and potato soup', description: 'SAMPLE' }, { name: 'Smoked salmon', description: 'SAMPLE' }], secondCourse: [],
        mains: [{ name: 'Roast beef', description: 'SAMPLE' }, { name: 'Mushroom risotto', description: 'SAMPLE' }],
        desserts: [{ name: 'Apple crumble', description: 'SAMPLE' }, { name: 'Cheese and biscuits', description: 'SAMPLE' }] } };
    }
    return {
      site: { version: 1, events: events, documents: (window.ECGL_DOCUMENTS || []).map(function (d) { return Object.assign({ id: newId('doc') }, d); }) },
      replies: next ? sampleReplies(next.id) : {}
    };
  }
  async function previewCall(action, d) {
    // Kept on the window as well, for browsers that block storage
    var preview = window.ecglPreviewMemory = window.ecglPreviewMemory || previewStore();
    preview.plans = preview.plans || {};
    var s = preview.site, result = {}, list = d && d.meetingId ? (preview.replies[d.meetingId] = preview.replies[d.meetingId] || []) : [];
    list.forEach(function (r) { r.code = r.code || newCode(); r.title = (r.title || '').replace(/WB(ro)?$/, 'W Bro'); }); // replies tried out before the titles changed say WB or WBro
    var keep = function (reply) { reply.code = (list.find(function (r) { return r.id === reply.id; }) || {}).code || newCode(); preview.replies[d.meetingId] = list.filter(function (r) { return r.id !== reply.id; }).concat(reply); };
    if (action === 'getSite') result = s;
    if (action === 'saveEvents') { s.events = d.events; s.version++; result = s; }
    if (action === 'finishUpload') {
      s.documents.push(Object.assign({}, d.document, { file: 'documents/SAMPLE-delete-before-publication.pdf' })); s.version++; result = s;
    }
    if (action === 'deleteDocument') { s.documents = s.documents.filter(function (x) { return x.id !== d.id; }); s.version++; result = s; }
    if (action === 'getReplies') result = { replies: list, plan: preview.plans[d.meetingId] || null };
    if (action === 'savePlan') { preview.plans[d.meetingId] = d.plan; result = { plan: d.plan }; }
    if (action === 'saveReply') { keep(d.reply); result = { reply: d.reply }; }
    if (action === 'sendReply') {
      if (!s.events.some(function (e) { return e.id === d.meetingId && takingReplies(e); })) throw new Error('Replies for this meeting are closed. Please contact the Secretary.');
      if (list.some(function (r) { return r.id !== d.reply.id && sameName(r.name, d.reply.name); })) throw new Error('There is already a reply from ' + d.reply.name + '. To change it, use its booking code, or contact the Secretary.');
      var sent = Object.assign({}, d.reply, { id: d.reply.id || newId('r') });
      keep(sent); result = { reply: sent };
    }
    if (action === 'openReply') {
      var typed = d.name.replace(/^\s*((v|r|m)?\.?\s*w\.?\s*b(ro)?|bro)[.\s]+/i, '');
      result = { reply: list.find(function (r) { return (sameName(r.name, typed) || sameName(r.name, d.name)) && plainCode(r.code) === plainCode(d.code); }) };
      if (!result.reply) throw new Error('We can’t find a reply with that name and code. Please check both, or contact the Secretary.');
    }
    if (action === 'myReply') result = { reply: list.find(function (r) { return r.id === d.id; }) || null };
    if (action === 'deleteReply') preview.replies[d.meetingId] = list.filter(function (r) { return r.id !== d.id; });
    if (action === 'clearReplies') { preview.replies[d.meetingId] = []; delete preview.plans[d.meetingId]; }
    Object.keys(preview.replies).forEach(function (id) { if (!s.events.some(function (e) { return e.id === id; })) { delete preview.replies[id]; delete preview.plans[id]; } });
    try { localStorage.setItem(PREVIEW_KEY, JSON.stringify(preview)); } catch (e) { /* storage blocked: the preview still works until the page is closed */ }
    return JSON.parse(JSON.stringify(result));
  }
  function resetPreview() {
    window.ecglPreviewMemory = null;
    try { localStorage.removeItem(PREVIEW_KEY); localStorage.removeItem('ecglMyReplies'); } catch (e) { /* nothing was stored */ }
  }

  return { LIVE: LIVE, call: LIVE ? liveCall : previewCall, resetPreview: resetPreview, startingEvents: startingEvents, takingReplies: takingReplies, newId: newId, titleOptions: titleOptions, named: named, todayKey: todayKey, byDate: byDate };
})();
