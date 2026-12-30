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
  // 30 made-up replies, so the Secretary has a full room to try out: 25 dining (5 with a guest), 2 at the meeting only, 3 apologies
  function madeUpReplies(menu) {
    var people = ['W Bro|Albert Albatross', 'Bro|Billy Birdie', 'W Bro|Charlie Caddie', 'Bro|Derek Driver', 'W Bro|Eddie Eagle', 'Bro|Freddie Fairway', 'W Bro|Gordon Green', 'Bro|Harry Handicap', 'VW Bro|Ivan Iron', 'Bro|Jimmy Jigger',
      'W Bro|Kenny Knickers', 'Bro|Larry Links', 'W Bro|Monty Mashie', 'Bro|Norman Niblick', 'W Bro|Oscar Overlap', 'Bro|Percy Putter', 'RW Bro|Quentin Quarter', 'Bro|Ronnie Rough', 'W Bro|Sidney Sandtrap', 'Bro|Terry Teepeg',
      'W Bro|Vernon Vardon', 'Bro|Wally Wedge', 'W Bro|Archie Approach', 'Bro|Duncan Divot', 'Bro|Fergus Fourball', 'Bro|Bertie Bunker', 'W Bro|Hector Hook', 'Bro|Morris Mulligan', 'W Bro|Stanley Slice', 'Bro|Barney Bogey'];
    var guests = { 2: 'Bro|Colin Clubhouse', 7: 'W Bro|Hugo Hazard', 12: '|Molly Marker', 16: 'W Bro|Rufus Rangefinder', 21: 'Bro|Winston Windmill' };
    var needs = { 1: 'No nuts', 8: 'Vegetarian', 13: 'Gluten free', 19: 'No shellfish' }, sorry = { 27: 'Away with work', 28: 'On holiday', 29: '' };
    function dish(course, n) { var list = menu[course] || []; return list.length ? list[n % list.length].name : ''; }
    function meal(i) { return { starter: dish('starters', i), secondCourse: dish('secondCourse', i), main: dish('mains', i % 4 ? 0 : 1), dessert: dish('desserts', i + (i % 3 ? 0 : 1)) }; }
    return people.map(function (p, i) {
      var who = p.split('|'), eats = i < 25, comes = i < 27, g = guests[i] && guests[i].split('|');
      return { id: 'r_madeup' + i, title: who[0], name: who[1], attendance: comes ? 'attending' : 'not-attending', dining: eats ? 'dining' : 'not-dining', apologies: comes ? '' : sorry[i],
        memberMenu: eats ? meal(i) : null, dietary: needs[i] || '', paymentMethod: eats ? (i % 3 ? 'bank-transfer' : 'pay-on-day') : '',
        guests: g ? [{ id: 'g_madeup' + i, title: g[0], name: g[1], menu: meal(i + 1), dietary: i === 12 ? 'Vegan' : '' }] : [] };
    });
  }
  function nextMeeting(events) { return events.filter(function (e) { return e.type === 'meeting' && e.date >= todayKey(); }).sort(byDate)[0]; }
  // Adds them once, beside any replies already tried out in this browser. Any that are deleted stay deleted
  function addMadeUp(preview) {
    var next = nextMeeting(preview.site.events);
    if (!preview.madeUp && next && next.booking) {
      preview.replies[next.id] = (preview.replies[next.id] || []).concat(madeUpReplies(next.booking.menu || {}));
      if (preview.plans) delete preview.plans[next.id]; // drawn for fewer people
      preview.madeUp = true;
    }
    return preview;
  }
  function startingEvents() {
    return (window.ECGL_EVENTS || []).filter(function (e) { return e && e.date; }).map(function (e) {
      return Object.assign({}, e, { id: e.id || newId('ev') });
    });
  }
  function previewStore() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(PREVIEW_KEY)); } catch (e) { /* start afresh */ }
    if (saved && saved.site) {
      // Takes out an older set of made-up people, with any table plan drawn for them
      Object.keys(saved.replies).forEach(function (id) {
        var real = saved.replies[id].filter(function (r) { return !/^r_sample/.test(r.id); });
        if (real.length < saved.replies[id].length) { saved.replies[id] = real; if (saved.plans) delete saved.plans[id]; }
      });
      return addMadeUp(saved);
    }
    var events = startingEvents(), next = nextMeeting(events);
    if (next) {
      next.booking = { open: true, closes: '', cost: 35, payment: 'Account name: SAMPLE\nSort code: 00-00-00\nAccount number: 00000000', menu: {
        starters: [{ name: 'Leek and potato soup', description: 'SAMPLE' }, { name: 'Smoked salmon', description: 'SAMPLE' }], secondCourse: [],
        mains: [{ name: 'Roast beef', description: 'SAMPLE' }, { name: 'Mushroom risotto', description: 'SAMPLE' }],
        desserts: [{ name: 'Apple crumble', description: 'SAMPLE' }, { name: 'Cheese and biscuits', description: 'SAMPLE' }] } };
    }
    return addMadeUp({
      site: { version: 1, events: events, documents: (window.ECGL_DOCUMENTS || []).map(function (d) { return Object.assign({ id: newId('doc') }, d); }) },
      replies: {}
    });
  }
  async function previewCall(action, d) {
    // Read afresh every time, so the RSVP and admin pages can be open side by side.
    // Browsers that block storage keep it on the window instead
    var preview = window.ecglPreviewMemory || previewStore();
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
    try { localStorage.setItem(PREVIEW_KEY, JSON.stringify(preview)); window.ecglPreviewMemory = null; } catch (e) { window.ecglPreviewMemory = preview; /* works until the page is closed */ }
    return JSON.parse(JSON.stringify(result));
  }
  function resetPreview() {
    window.ecglPreviewMemory = null;
    try { localStorage.removeItem(PREVIEW_KEY); localStorage.removeItem('ecglMyReplies'); } catch (e) { /* nothing was stored */ }
  }

  return { LIVE: LIVE, call: LIVE ? liveCall : previewCall, resetPreview: resetPreview, startingEvents: startingEvents, takingReplies: takingReplies, newId: newId, titleOptions: titleOptions, named: named, todayKey: todayKey, byDate: byDate };
})();
