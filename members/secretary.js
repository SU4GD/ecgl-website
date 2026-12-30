/*
 * ECGL SECRETARY'S ADMIN PAGE (used by secretary.html)
 * Sections: 1 helpers, 2 where things are saved, 3 signing in, 4 meetings,
 *           5 RSVPs, 6 table plan, 7 calendar, 8 documents, 9 start-up.
 */
(function () {
  'use strict';

  /* ===== 1. HELPERS ===== */
  var TYPES = { meeting: 'Lodge meeting', loi: 'Lodge of Instruction', gp: 'General Purposes', golf: 'Golf', social: 'Social event', other: 'Other event' };
  var COURSES = [
    { menu: 'starters', choice: 'starter', label: 'Starters', one: 'Starter' },
    { menu: 'secondCourse', choice: 'secondCourse', label: 'Second course (optional)', one: 'Second course' },
    { menu: 'mains', choice: 'main', label: 'Mains', one: 'Main' },
    { menu: 'desserts', choice: 'dessert', label: 'Desserts', one: 'Dessert' }
  ];
  var PAYMENT = { 'bank-transfer': 'Bank transfer', 'pay-on-day': 'Pay on the day' };
  var MAX_PDF = 25 * 1024 * 1024;

  var site = { version: 0, events: [], documents: [] };
  var replies = [];
  var meetingId = '';       // the meeting chosen on the Meetings and RSVPs tabs
  var menu = null;          // the menu being edited on the Meetings tab
  var dirty = false;        // unsaved changes: false, 'meeting' or 'plan'

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function newId(prefix) {
    var bytes = crypto.getRandomValues(new Uint8Array(8));
    return prefix + '_' + Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function todayKey() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function longDate(k) { return new Date(k + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
  function shortDate(k) { return new Date(k + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  function byDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }
  // The calendar shows times as "5:00 PM"; the time box on this page needs "17:00"
  function toBox(t) {
    var m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(t || ''); if (!m) return '';
    return String(Number(m[1]) % 12 + (/p/i.test(m[3]) ? 12 : 0)).padStart(2, '0') + ':' + m[2];
  }
  function fromBox(t) {
    var m = /^(\d{2}):(\d{2})/.exec(t || ''); if (!m) return '';
    return (Number(m[1]) % 12 || 12) + ':' + m[2] + (Number(m[1]) < 12 ? ' AM' : ' PM');
  }
  function meetings() { return site.events.filter(function (e) { return e.type === 'meeting'; }).sort(byDate); }
  function current() { return site.events.find(function (e) { return e.id === meetingId; }); }
  function emptyMenu() { return { starters: [], secondCourse: [], mains: [], desserts: [] }; }
  function booking(e) { return Object.assign({ open: false, closes: '', cost: 0, menu: emptyMenu() }, (e || {}).booking); }

  var toastTimer;
  function say(message, bad) {
    var box = $('toast');
    box.textContent = message; box.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.className = 'toast'; }, bad ? 12000 : 5000);
  }
  function problem(id, message) { var box = $(id); box.textContent = message || ''; box.hidden = !message; if (message) box.scrollIntoView({ block: 'nearest' }); }

  // An "are you sure?" box. Gives back true or false.
  function ask(title, message, yes) {
    return new Promise(function (done) {
      var box = $('askDialog');
      $('askTitle').textContent = title; $('askText').textContent = message; $('askYes').textContent = yes;
      box.returnValue = '';
      box.addEventListener('close', function () { done(box.returnValue === 'yes'); }, { once: true });
      box.showModal();
    });
  }
  // Stops double clicks while something is being saved
  async function busy(button, words, work) {
    var before = button.textContent;
    button.disabled = true; button.textContent = words;
    try { return await work(); } finally { button.disabled = false; button.textContent = before; }
  }

  /* ===== 2. WHERE THINGS ARE SAVED ===== */
  var LIVE = Boolean(window.ECGL_ADMIN_API);

  // LIVE: ask the admin service on Amazon
  async function liveCall(action, details) {
    var res, data;
    try {
      res = await fetch(window.ECGL_ADMIN_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (sessionStorage.getItem('ecglAdminToken') || '') },
        body: JSON.stringify(Object.assign({ action: action }, details))
      });
    } catch (e) { throw new Error('Could not reach the website. Check your internet connection and try again.'); }
    try { data = await res.json(); } catch (e) { data = {}; }
    if (res.status === 401) { showSignIn('Your session has ended. Sign in again and carry on: nothing you have typed is lost.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  }

  // PREVIEW: keep everything in this browser only, so the page can be tried safely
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
      next.booking = { open: true, closes: '', cost: 35, menu: {
        starters: [{ name: 'Leek and potato soup', description: 'SAMPLE' }, { name: 'Smoked salmon', description: 'SAMPLE' }], secondCourse: [],
        mains: [{ name: 'Roast beef', description: 'SAMPLE' }, { name: 'Mushroom risotto', description: 'SAMPLE' }],
        desserts: [{ name: 'Apple crumble', description: 'SAMPLE' }, { name: 'Cheese and biscuits', description: 'SAMPLE' }] } };
    }
    return {
      site: { version: 1, events: events, documents: (window.ECGL_DOCUMENTS || []).map(function (d) { return Object.assign({ id: newId('doc') }, d); }) },
      replies: next ? sampleReplies(next.id) : {}
    };
  }
  var preview = null;
  async function previewCall(action, d) {
    preview = preview || previewStore();
    preview.plans = preview.plans || {};
    var s = preview.site, result = {}, list = d && d.meetingId ? (preview.replies[d.meetingId] = preview.replies[d.meetingId] || []) : [];
    if (action === 'getSite') result = s;
    if (action === 'saveEvents') { s.events = d.events; s.version++; result = s; }
    if (action === 'finishUpload') {
      s.documents.push(Object.assign({}, d.document, { file: 'documents/SAMPLE-delete-before-publication.pdf' })); s.version++; result = s;
    }
    if (action === 'deleteDocument') { s.documents = s.documents.filter(function (x) { return x.id !== d.id; }); s.version++; result = s; }
    if (action === 'getReplies') result = { replies: list, plan: preview.plans[d.meetingId] || null };
    if (action === 'savePlan') { preview.plans[d.meetingId] = d.plan; result = { plan: d.plan }; }
    if (action === 'saveReply') {
      preview.replies[d.meetingId] = list.filter(function (r) { return r.id !== d.reply.id; }).concat(d.reply); result = { reply: d.reply };
    }
    if (action === 'deleteReply') preview.replies[d.meetingId] = list.filter(function (r) { return r.id !== d.id; });
    if (action === 'clearReplies') { preview.replies[d.meetingId] = []; delete preview.plans[d.meetingId]; }
    Object.keys(preview.replies).forEach(function (id) { if (!s.events.some(function (e) { return e.id === id; })) { delete preview.replies[id]; delete preview.plans[id]; } });
    try { localStorage.setItem(PREVIEW_KEY, JSON.stringify(preview)); } catch (e) { /* storage blocked: the preview still works until the page is closed */ }
    return JSON.parse(JSON.stringify(result));
  }
  var call = LIVE ? liveCall : previewCall;

  async function saveEvents(events) {
    site = await call('saveEvents', { version: site.version, events: events });
    drawAll();
  }

  /* ===== 3. SIGNING IN ===== */
  var started = false;
  function showSignIn(message) {
    sessionStorage.removeItem('ecglAdminToken');
    problem('signInProblem', message);
    if (!$('signInDialog').open) $('signInDialog').showModal();
    $('password').value = ''; $('password').focus();
  }
  $('signInForm').addEventListener('submit', function (e) {
    e.preventDefault();
    busy($('signInButton'), 'Signing in…', async function () {
      try {
        var res = await fetch(window.ECGL_ADMIN_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'signIn', password: $('password').value }) });
        var data = await res.json();
        if (!res.ok) throw new Error(data.error);
        sessionStorage.setItem('ecglAdminToken', data.token);
        problem('signInProblem', '');
        $('signInDialog').close();
        if (!started) await start();
      } catch (err) { problem('signInProblem', err.message || 'Could not sign in. Please try again.'); }
    });
  });
  // Pressing Escape can close the box without signing in: if so, open it again
  $('signInDialog').addEventListener('close', function () { if (!sessionStorage.getItem('ecglAdminToken')) this.showModal(); });
  $('signOut').addEventListener('click', async function () {
    if (!(await okToLeave())) return;
    sessionStorage.removeItem('ecglAdminToken');
    location.href = 'index.html';
  });
  $('resetPreview').addEventListener('click', async function () {
    if (!(await ask('Reset the preview?', 'This puts the preview back to how it started. Nothing on the real site is affected.', 'Reset'))) return;
    try { localStorage.removeItem(PREVIEW_KEY); } catch (e) { /* nothing was stored */ }
    dirty = false; location.reload();
  });

  /* ===== TABS ===== */
  var tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  function showTab(name) {
    tabs.forEach(function (t) {
      var on = t.dataset.tab === name;
      t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
      $('panel-' + t.dataset.tab).hidden = !on;
    });
    if (name === 'rsvps') loadReplies();
    if (name === 'plan') loadPlan();
  }
  async function okToLeave() {
    if (!dirty) return true;
    var leave = await ask('Leave without saving?', dirty === 'plan' ? 'You have changed the table plan but not saved it.' : 'You have changed this meeting but not saved it.', 'Leave without saving');
    if (leave) { dirty = false; drawMeeting(); }
    return leave;
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', async function () { if (t.getAttribute('aria-selected') !== 'true' && await okToLeave()) showTab(t.dataset.tab); });
    t.addEventListener('keydown', function (e) {
      var step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
      var next = tabs[(i + step + tabs.length) % tabs.length]; next.focus(); next.click();
    });
  });
  window.addEventListener('beforeunload', function (e) { if (dirty) e.preventDefault(); });

  // Shows the day of the week beside a date, to catch slips such as "Wed 15 Nov" when the 15th is a Monday
  function weekday(input, output) {
    function update() { $(output).textContent = input.value ? longDate(input.value).split(/[ ,]/)[0] : ''; }
    input.addEventListener('input', update); return update;
  }
  var meetingDay = weekday($('mDate'), 'mDay'), closesDay = weekday($('mCloses'), 'mClosesDay'), eventDay = weekday($('eDate'), 'eDay'), docDay = weekday($('dDate'), 'dDay');

  /* ===== 4. MEETINGS ===== */
  function fillPicker(select) {
    var list = meetings(), today = todayKey();
    var option = function (e) { return '<option value="' + esc(e.id) + '">' + esc(shortDate(e.date) + ' · ' + e.title) + '</option>'; };
    var next = list.filter(function (e) { return e.date >= today; }), past = list.filter(function (e) { return e.date < today; }).reverse();
    select.innerHTML = (next.length ? '<optgroup label="Coming up">' + next.map(option).join('') + '</optgroup>' : '') + (past.length ? '<optgroup label="Past">' + past.map(option).join('') + '</optgroup>' : '');
    if (!list.some(function (e) { return e.id === meetingId; })) meetingId = (next[0] || past[0] || {}).id || '';
    select.value = meetingId;
  }
  function drawMeeting() {
    var e = current();
    $('meetingForm').hidden = !e; $('noMeetings').hidden = Boolean(e);
    dirty = false; $('unsaved').hidden = true; problem('meetingProblem', '');
    if (!e) return;
    var b = booking(e);
    $('mTitle').value = e.title; $('mDate').value = e.date; $('mTime').value = toBox(e.time);
    $('mPlace').value = e.location || ''; $('mNotes').value = e.description || '';
    $('mOpen').checked = b.open; $('mCloses').value = b.closes; $('mCost').value = b.cost ? b.cost.toFixed(2) : '';
    menu = JSON.parse(JSON.stringify(Object.assign(emptyMenu(), b.menu)));
    drawMenu(); meetingDay(); closesDay();
  }
  function drawMenu() {
    $('menuCourses').innerHTML = COURSES.map(function (c) {
      return '<fieldset class="course"><legend>' + c.label + '</legend>' +
        (menu[c.menu].length ? menu[c.menu].map(function (dish, i) {
          var where = ' data-course="' + c.menu + '" data-index="' + i + '"';
          return '<div class="dish"><input type="text" maxlength="120" data-field="name"' + where + ' value="' + esc(dish.name) + '" placeholder="Dish" aria-label="' + esc(c.one + ' ' + (i + 1)) + '">' +
            '<input type="text" maxlength="300" data-field="description"' + where + ' value="' + esc(dish.description) + '" placeholder="Description (optional)" aria-label="' + esc(c.one + ' ' + (i + 1) + ' description') + '">' +
            '<button type="button" class="link danger" data-remove' + where + ' aria-label="Remove ' + esc(dish.name || c.one) + '">Remove</button></div>';
        }).join('') : '<p class="hint">Nothing added.</p>') +
        '<button type="button" class="link" data-add="' + c.menu + '">+ Add ' + (c.menu === 'secondCourse' ? 'a second course' : 'a ' + c.one.toLowerCase()) + '</button></fieldset>';
    }).join('');
  }
  function touched() { dirty = 'meeting'; $('unsaved').hidden = false; }
  $('meetingForm').addEventListener('input', function (e) {
    var d = e.target.dataset;
    if (d.field) menu[d.course][Number(d.index)][d.field] = e.target.value;
    touched();
  });
  $('menuCourses').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.add) {
      menu[b.dataset.add].push({ name: '', description: '' }); touched(); drawMenu();
      var boxes = $('menuCourses').querySelectorAll('[data-field="name"][data-course="' + b.dataset.add + '"]'); boxes[boxes.length - 1].focus();
    } else if ('remove' in b.dataset) { menu[b.dataset.course].splice(Number(b.dataset.index), 1); touched(); drawMenu(); }
  });
  $('meetingForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var open = $('mOpen').checked, tidy = {}, repeated = '';
    COURSES.forEach(function (c) {
      tidy[c.menu] = menu[c.menu].map(function (d) { return { name: d.name.trim(), description: (d.description || '').trim() }; }).filter(function (d) { return d.name; });
      var names = tidy[c.menu].map(function (d) { return d.name.toLowerCase(); });
      if (new Set(names).size !== names.length) repeated = c.one.toLowerCase();
    });
    if (repeated) return problem('meetingProblem', 'The same ' + repeated + ' is listed twice.');
    if ($('mCloses').value && $('mCloses').value > $('mDate').value) return problem('meetingProblem', 'The reply-by date is after the meeting itself.');
    if (open && (!$('mTime').value || !tidy.mains.length)) return problem('meetingProblem', 'Before opening RSVPs, add a start time and at least one main course.');
    busy($('saveMeeting'), 'Saving…', async function () {
      try {
        var id = meetingId;
        await saveEvents(site.events.map(function (ev) {
          return ev.id !== id ? ev : Object.assign({}, ev, {
            title: $('mTitle').value.trim(), date: $('mDate').value, time: fromBox($('mTime').value), location: $('mPlace').value.trim(), description: $('mNotes').value.trim(),
            booking: { open: open, closes: $('mCloses').value, cost: Number($('mCost').value) || 0, menu: tidy }
          });
        }));
        drawMeeting(); say('Meeting saved.');
      } catch (err) { problem('meetingProblem', err.message); }
    });
  });
  $('meetingPicker').addEventListener('change', async function () {
    var wanted = this.value;
    if (await okToLeave()) choose(wanted); else this.value = meetingId;
  });
  function choose(id) {
    meetingId = id;
    ['meetingPicker', 'rsvpPicker', 'planPicker'].forEach(function (p) { $(p).value = id; });
    drawMeeting();
  }
  $('addMeeting').addEventListener('click', async function () { if (await okToLeave()) openEvent(null, 'meeting'); });

  /* ===== 5. RSVPs ===== */
  async function loadReplies() {
    var id = meetingId;
    replies = []; $('rsvpBody').hidden = true;
    if (!id) { $('rsvpStatus').textContent = 'Add a Lodge meeting to the calendar first.'; return; }
    $('rsvpStatus').textContent = 'Loading replies…';
    try {
      var data = await call('getReplies', { meetingId: id });
      if (id !== meetingId) return; // another meeting was chosen while this one was loading
      replies = data.replies; $('rsvpStatus').textContent = ''; $('rsvpBody').hidden = false; drawReplies();
    } catch (err) { $('rsvpStatus').textContent = err.message; }
  }
  // One entry for everybody eating, guests included
  function diners() {
    var out = [];
    replies.forEach(function (r) {
      if (r.dining !== 'dining') return;
      out.push({ key: r.id, host: r.id, name: r.name, menu: r.memberMenu || {}, dietary: r.dietary });
      (r.guests || []).forEach(function (g) { out.push({ key: r.id + ':' + g.id, host: r.id, short: g.name, name: g.name + ' (guest of ' + r.name + ')', menu: g.menu || {}, dietary: g.dietary }); });
    });
    return out;
  }
  function onMenu(course, name) { return booking(current()).menu[course.menu].some(function (d) { return d.name === name; }); }
  function menuWords(m) { return COURSES.map(function (c) { return m && m[c.choice]; }).filter(Boolean).join(' · ') || 'No choices yet'; }

  function drawReplies() {
    replies.sort(function (a, b) { return a.name.localeCompare(b.name); });
    var here = replies.filter(function (r) { return r.attendance === 'attending'; }), eating = diners(), e = current(), b = booking(e);
    var guests = here.reduce(function (n, r) { return n + (r.guests || []).length; }, 0);
    $('rsvpState').textContent = longDate(e.date) + '. ' + (b.open ? 'RSVPs are open' + (b.closes ? ', reply by ' + shortDate(b.closes) : '') + '.' : 'RSVPs are closed.');
    $('counts').innerHTML = [['Attending', here.length + guests], ['Members', here.length], ['Guests', guests], ['Dining', eating.length], ['Apologies', replies.length - here.length]]
      .map(function (x) { return '<div class="count"><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>'; }).join('');

    $('kitchen').innerHTML = eating.length ? COURSES.map(function (c) {
      var tally = {}, missing = 0;
      booking(e).menu[c.menu].forEach(function (d) { tally[d.name] = 0; });
      eating.forEach(function (d) { var pick = d.menu[c.choice]; if (pick) tally[pick] = (tally[pick] || 0) + 1; else missing++; });
      var names = Object.keys(tally); if (!names.length) return '';
      return '<div><h4>' + c.one + '</h4><ul>' + names.map(function (n) {
        return '<li><span>' + esc(n) + (onMenu(c, n) ? '' : ' <em>(no longer on the menu)</em>') + '</span><b>' + tally[n] + '</b></li>';
      }).join('') + (missing && c.menu !== 'secondCourse' ? '<li class="warn"><span>Not chosen yet</span><b>' + missing + '</b></li>' : '') + '</ul></div>';
    }).join('') : '<p class="hint">Nobody is down to dine yet.</p>';
    var needs = eating.filter(function (d) { return d.dietary; });
    $('dietary').innerHTML = needs.length ? '<ul>' + needs.map(function (d) { return '<li><b>' + esc(d.name) + ':</b> ' + esc(d.dietary) + '</li>'; }).join('') + '</ul>' : '<p class="hint">None given.</p>';

    $('replyRows').innerHTML = replies.length ? replies.map(function (r) {
      var coming = r.attendance === 'attending', eat = r.dining === 'dining';
      var detail = !coming ? (r.apologies ? '“' + esc(r.apologies) + '”' : 'No message') : !eat ? 'Meeting only' :
        esc(menuWords(r.memberMenu)) + (r.guests || []).map(function (g) { return '<br><b>Guest: ' + esc(g.name) + '</b> ' + esc(menuWords(g.menu)); }).join('');
      return '<tr><th scope="row">' + esc(r.name) + '</th><td><span class="tag ' + (coming ? 'yes' : 'no') + '">' + (!coming ? 'Apologies' : eat ? 'Dining' : 'Attending') + '</span></td><td>' + detail + '</td><td>' + esc(PAYMENT[r.paymentMethod] || '') +
        '</td><td class="act"><button type="button" class="link" data-edit="' + esc(r.id) + '" aria-label="Edit ' + esc(r.name) + '">Edit</button> <button type="button" class="link danger" data-delete="' + esc(r.id) + '" aria-label="Delete ' + esc(r.name) + '">Delete</button></td></tr>';
    }).join('') : '<tr><td colspan="5" class="hint">No replies yet. Use “Add a reply” for anyone who tells you by phone or email.</td></tr>';
    $('clearReplies').hidden = !(replies.length && e.date < todayKey());
  }
  $('rsvpPicker').addEventListener('change', function () { choose(this.value); loadReplies(); });
  $('refreshReplies').addEventListener('click', loadReplies);
  $('printReplies').addEventListener('click', function () { window.print(); });
  $('clearReplies').addEventListener('click', async function () {
    if (!(await ask('Delete all replies for this meeting?', 'This permanently deletes ' + replies.length + ' replies, including dietary details. Download the list first if you need a record.', 'Delete all replies'))) return;
    try { await call('clearReplies', { meetingId: meetingId }); say('All replies for this meeting have been deleted.'); loadReplies(); } catch (err) { say(err.message, true); }
  });
  $('downloadReplies').addEventListener('click', function () {
    // A leading = + - or @ could run as a formula in Excel, so it is made plain text
    var cell = function (v) { v = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    var rows = [['Name', 'Guest of', 'Attending', 'Dining'].concat(COURSES.map(function (c) { return c.one; }), ['Dietary', 'Payment', 'Apologies'])];
    replies.forEach(function (r) {
      var pick = function (m) { return COURSES.map(function (c) { return (m || {})[c.choice] || ''; }); };
      rows.push([r.name, '', r.attendance === 'attending' ? 'Yes' : 'No', r.dining === 'dining' ? 'Yes' : 'No'].concat(pick(r.memberMenu), [r.dietary, PAYMENT[r.paymentMethod] || '', r.apologies]));
      (r.guests || []).forEach(function (g) { rows.push([g.name, r.name, 'Yes', 'Yes'].concat(pick(g.menu), [g.dietary, '', ''])); });
    });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n')], { type: 'text/csv' }));
    a.download = 'ecgl-rsvps-' + current().date + '.csv'; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  // Adding and editing one reply
  var editing = null, guestList = [];
  function selects(prefix, chosen) {
    var m = booking(current()).menu;
    return '<div class="grid two">' + COURSES.map(function (c) {
      var names = m[c.menu].map(function (d) { return d.name; }), pick = (chosen || {})[c.choice] || '';
      if (pick && names.indexOf(pick) < 0) names.push(pick);
      if (!names.length) return '';
      return '<label>' + c.one + '<select data-' + prefix + '="' + c.choice + '"><option value="">Not chosen</option>' + names.map(function (n) {
        return '<option value="' + esc(n) + '"' + (n === pick ? ' selected' : '') + '>' + esc(n) + '</option>';
      }).join('') + '</select></label>';
    }).join('') + '</div>';
  }
  function readSelects(root, prefix) {
    var out = { starter: '', secondCourse: '', main: '', dessert: '' };
    root.querySelectorAll('[data-' + prefix + ']').forEach(function (s) { out[s.getAttribute('data-' + prefix)] = s.value; });
    return out;
  }
  function drawGuests() {
    $('guestList').innerHTML = guestList.map(function (g, i) {
      return '<fieldset class="course" data-guest="' + i + '"><legend>Guest ' + (i + 1) + '</legend><label>Name<input type="text" maxlength="120" data-gname value="' + esc(g.name) + '"></label>' + selects('gpick', g.menu) +
        '<label>Dietary needs<input type="text" maxlength="300" data-gdiet value="' + esc(g.dietary) + '"></label><button type="button" class="link danger" data-drop="' + i + '">Remove guest ' + (i + 1) + '</button></fieldset>';
    }).join('');
    $('addGuest').hidden = guestList.length >= 10;
  }
  function readGuests() {
    guestList = Array.from($('guestList').querySelectorAll('[data-guest]')).map(function (box, i) {
      return { id: guestList[i].id, name: box.querySelector('[data-gname]').value.trim(), menu: readSelects(box, 'gpick'), dietary: box.querySelector('[data-gdiet]').value.trim() };
    });
  }
  function replySections() {
    var kind = $('replyForm').elements.kind.value;
    $('apologyPart').hidden = kind !== 'apologies'; $('diningPart').hidden = kind !== 'dining';
  }
  function openReply(r) {
    editing = r; guestList = r ? JSON.parse(JSON.stringify(r.guests || [])) : [];
    $('replyTitle').textContent = r ? 'Edit reply' : 'Add a reply';
    $('rName').value = r ? r.name : ''; $('rApology').value = r ? r.apologies || '' : ''; $('rDiet').value = r ? r.dietary || '' : ''; $('rPay').value = r ? r.paymentMethod || '' : '';
    $('replyForm').elements.kind.value = !r ? 'dining' : r.attendance !== 'attending' ? 'apologies' : r.dining === 'dining' ? 'dining' : 'attending';
    $('replyMenu').innerHTML = selects('pick', r && r.memberMenu); drawGuests(); replySections(); problem('replyProblem', '');
    $('replyDialog').showModal();
  }
  $('addReply').addEventListener('click', function () { openReply(null); });
  document.querySelectorAll('input[name="kind"]').forEach(function (x) { x.addEventListener('change', replySections); });
  $('addGuest').addEventListener('click', function () { readGuests(); guestList.push({ id: newId('g'), name: '', menu: {}, dietary: '' }); drawGuests(); var n = $('guestList').querySelectorAll('[data-gname]'); n[n.length - 1].focus(); });
  $('guestList').addEventListener('click', function (e) { if (!e.target.dataset.drop) return; readGuests(); guestList.splice(Number(e.target.dataset.drop), 1); drawGuests(); });
  $('replyRows').addEventListener('click', async function (e) {
    var id = e.target.dataset.edit || e.target.dataset.delete, r = replies.find(function (x) { return x.id === id; }); if (!r) return;
    if (e.target.dataset.edit) return openReply(r);
    var extra = (r.guests || []).length ? ' Their guests are deleted too.' : '';
    if (!(await ask('Delete this reply?', 'This deletes the reply from ' + r.name + '.' + extra, 'Delete reply'))) return;
    try { await call('deleteReply', { meetingId: meetingId, id: id }); say('Reply deleted.'); loadReplies(); } catch (err) { say(err.message, true); }
  });
  $('replyForm').addEventListener('submit', function (e) {
    e.preventDefault(); readGuests();
    var kind = this.elements.kind.value, name = $('rName').value.trim(), eat = kind === 'dining';
    if (!name) return problem('replyProblem', 'Please enter a name.');
    if (eat && guestList.some(function (g) { return !g.name; })) return problem('replyProblem', 'Every guest needs a name.');
    if (replies.some(function (r) { return r !== editing && r.name.toLowerCase() === name.toLowerCase(); })) return problem('replyProblem', 'There is already a reply from ' + name + '. Edit that one instead.');
    var reply = {
      id: editing ? editing.id : newId('r'), name: name, attendance: kind === 'apologies' ? 'not-attending' : 'attending', dining: eat ? 'dining' : 'not-dining',
      apologies: kind === 'apologies' ? $('rApology').value.trim() : '', memberMenu: eat ? readSelects($('replyMenu'), 'pick') : null,
      dietary: eat ? $('rDiet').value.trim() : '', paymentMethod: eat ? $('rPay').value : '', guests: eat ? guestList : []
    };
    busy($('saveReply'), 'Saving…', async function () {
      try { await call('saveReply', { meetingId: meetingId, reply: reply }); $('replyDialog').close(); say('Reply saved.'); loadReplies(); } catch (err) { problem('replyProblem', err.message); }
    });
  });

  /* ===== 6. TABLE PLAN =====
   * Places are named T1, T2... along the top table, and S1L1, S1R1, S1F for
   * sprig 1: left place 1, right place 1, and the foot. plan.seats says who is in each.
   *
   * Lodge rules (John, 30 Dec 2026):
   *   - The two OUTER sprigs always seat someone at the foot. Sprigs between them never do.
   *   - Outer sprig on the Master's right: the Senior Warden. On his left: the Junior Warden.
   *   - Top table: the Tyler always has the end place on the Master's right, and the
   *     Immediate Past Master the place directly on the Master's left.
   * plan.officers says who holds these five offices. Whoever sits in those
   * places holds the office, however they were put there: by click, by drag or by the boxes.
   */
  var PER_TABLE = 3;     // people down each side of one 6ft table
  var TABLE_FEET = 6;
  var plan = null, people = [], held = null; // held: the person picked up, waiting for a place

  var OFFICERS = { tyler: 'Tyler', master: 'Master', ipm: 'IPM', sw: 'Senior Warden', jw: 'Junior Warden' };

  function capacity(p) { return p.top + p.sprigs * p.side * 2 + 2; } // the 2 are the Wardens
  // Always at least two sprigs. Adds another only when they would be longer than the limit.
  function workOut(p, diners) {
    var need = Math.max(0, diners + p.spare - p.top - 2);
    for (var n = 2; n <= 10; n++) {
      var side = Math.max(1, Math.ceil(need / (n * 2)));
      if (side <= p.longest || n === 10) return Object.assign({}, p, { sprigs: n, side: Math.min(side, 30) });
    }
  }
  // Sprig 1 is drawn on the left, which is the Master's right because he faces the room
  function officerSeat(p, role) {
    return { tyler: 'T1', master: 'T' + middle(p), ipm: 'T' + (middle(p) + 1), sw: 'S1F', jw: 'S' + p.sprigs + 'F' }[role];
  }
  function roleAt(id) { return Object.keys(OFFICERS).find(function (r) { return officerSeat(plan, r) === id; }); }
  // Puts the officers in their own places, and clears places that no longer exist. Gives back who was moved off.
  function settle(p) {
    var ids = places(p).map(function (x) { return x.id; }), before = Object.values(p.seats), kept = Object.keys(OFFICERS).map(function (r) { return officerSeat(p, r); });
    Object.keys(p.seats).forEach(function (s) {
      var isOfficer = Object.keys(OFFICERS).some(function (r) { return p.officers[r] === p.seats[s]; });
      if (ids.indexOf(s) < 0 || kept.indexOf(s) >= 0 || isOfficer) delete p.seats[s];
    });
    Object.keys(OFFICERS).forEach(function (r) { if (p.officers[r]) p.seats[officerSeat(p, r)] = p.officers[r]; });
    var after = Object.values(p.seats);
    return before.filter(function (k) { return after.indexOf(k) < 0; });
  }
  function places(p) {
    var out = [], i, s;
    for (s = 1; s <= p.sprigs; s++) {
      for (i = 1; i <= p.side; i++) out.push({ id: 'S' + s + 'L' + i, label: 'Sprig ' + s + ', left ' + i });
      if (s === 1) out.push({ id: 'S1F', label: 'Sprig 1, foot: Senior Warden' });
      if (s === p.sprigs) out.push({ id: 'S' + s + 'F', label: 'Sprig ' + s + ', foot: Junior Warden' });
      for (i = p.side; i >= 1; i--) out.push({ id: 'S' + s + 'R' + i, label: 'Sprig ' + s + ', right ' + i });
    }
    for (i = 1; i <= p.top; i++) out.push({ id: 'T' + i, label: 'Top table ' + i + (i === 1 ? ', end: Tyler' : i === middle(p) ? ', centre: Master' : i === middle(p) + 1 ? ': Immediate Past Master' : '') });
    return out;
  }
  function middle(p) { return Math.ceil(p.top / 2); }
  function person(key) { return people.find(function (x) { return x.key === key; }); }
  function seatOf(key) { return Object.keys(plan.seats).find(function (id) { return plan.seats[id] === key; }); }
  function tables(n) { return Math.ceil(n / PER_TABLE); }

  async function loadPlan() {
    var id = meetingId; held = null; plan = null; $('planBody').hidden = true;
    if (!id) { $('planStatus').textContent = 'Add a Lodge meeting to the calendar first.'; return; }
    $('planStatus').textContent = 'Loading the plan…';
    try {
      var data = await call('getReplies', { meetingId: id });
      if (id !== meetingId) return;
      replies = data.replies; people = diners().sort(function (a, b) { return a.name.localeCompare(b.name); });
      plan = data.plan || workOut({ top: 9, longest: 12, spare: 0, sprigs: 2, side: 1, officers: {}, seats: {} }, people.length);
      // Anyone no longer dining gives up their place
      Object.keys(plan.seats).forEach(function (s) { if (!person(plan.seats[s])) delete plan.seats[s]; });
      plan.officers = plan.officers || {};
      Object.keys(OFFICERS).forEach(function (r) {
        // A plan saved before this office had its own place: whoever is sitting there takes it
        if (plan.officers[r] === undefined) plan.officers[r] = plan.seats[officerSeat(plan, r)];
        if (!person(plan.officers[r])) plan.officers[r] = '';
      });
      settle(plan);
      $('planStatus').textContent = ''; $('planBody').hidden = false; dirty = false; drawPlan();
    } catch (err) { $('planStatus').textContent = err.message; }
  }
  function planChanged() { dirty = 'plan'; drawPlan(); }

  // Changes the tables, and tells the Secretary if anybody lost their place
  function resize(next) {
    var lost = settle(next).length;
    plan = next; planChanged();
    if (lost) say(lost + (lost === 1 ? ' person needs' : ' people need') + ' a new place, because theirs was removed.');
  }

  function seatHtml(id, label, tag) {
    var who = person(plan.seats[id]), fixed = roleAt(id), on = who && held === who.key;
    return '<button type="button" class="seat' + (who ? ' taken' : '') + (on ? ' held' : '') + (fixed ? ' fixed' : '') + '" data-seat="' + id + '"' + (who ? ' draggable="true"' : '') + ' aria-label="' + esc(label + ': ' + (who ? who.name : 'empty')) + '">' +
      (tag ? '<small>' + tag + '</small>' : '') + (who ? esc(who.short || who.name) + (who.dietary ? '&nbsp;<i title="' + esc(who.dietary) + '">*</i>' : '') : '<span class="free">' + (tag ? '' : id.replace(/^S\d+/, '')) + '</span>') + '</button>';
  }
  function drawPlan() {
    var focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.seat : '';
    var e = current(), n = people.length, room = capacity(plan), i, s, html = '';
    $('pTop').value = plan.top; $('pLongest').value = plan.longest; $('pSpare').value = plan.spare; $('pSprigs').value = plan.sprigs; $('pSide').value = plan.side;
    var need = tables(plan.side);
    $('planSummary').innerHTML = '<b>' + plan.sprigs + ' sprigs, each with ' + plan.side + (plan.side === 1 ? ' place' : ' places') + ' a side.</b> The two outer sprigs also seat a Warden at the foot. Each sprig is ' + need + (need === 1 ? ' table' : ' tables') + ' long (' + need * TABLE_FEET + ' ft). ' +
      'The top table is ' + tables(plan.top) + ' tables wide (' + tables(plan.top) * TABLE_FEET + ' ft). That is ' + (need * plan.sprigs + tables(plan.top)) + ' six-foot tables in all, with ' + room + ' places for ' + n + (n === 1 ? ' diner.' : ' diners.');
    var warn = '';
    if (room < n) warn = 'There are ' + (n - room) + ' more diners than places. Press “Work out the tables” to make room.';
    else if (plan.top < 1 + 4 * (plan.sprigs - 1)) warn = plan.sprigs + ' sprigs will be a squeeze on a top table for ' + plan.top + '. About ' + (1 + 4 * (plan.sprigs - 1)) + ' places leaves room for chairs between them.';
    $('planWarning').textContent = warn; $('planWarning').hidden = !warn;

    // The Master faces the room, so his right hand is on the left of the plan
    for (i = 1; i <= plan.top; i++) { var office = OFFICERS[roleAt('T' + i)] || ''; html += seatHtml('T' + i, 'Top table ' + i + (office && ', ' + office), office); }
    html = '<div class="top-row" style="grid-template-columns:repeat(' + plan.top + ',minmax(0,1fr))">' + html + '</div><div class="table-top"><span>Master’s right</span><b>Top table</b><span>Master’s left</span></div><div class="sprigs">';
    for (s = 1; s <= plan.sprigs; s++) {
      var left = '', right = '';
      for (i = 1; i <= plan.side; i++) { left += seatHtml('S' + s + 'L' + i, 'Sprig ' + s + ', left ' + i); right += seatHtml('S' + s + 'R' + i, 'Sprig ' + s + ', right ' + i); }
      html += '<div class="sprig" role="group" aria-label="Sprig ' + s + '"><div class="side">' + left + '</div><div class="table-side"><b>Sprig ' + s + '</b></div><div class="side">' + right + '</div>' + (s === 1 || s === plan.sprigs ? '<div class="foot">' + seatHtml('S' + s + 'F', 'Foot of sprig ' + s + ', ' + OFFICERS[s === 1 ? 'sw' : 'jw'], OFFICERS[s === 1 ? 'sw' : 'jw']) + '</div>' : '') + '</div>';
    }
    $('room').innerHTML = html + '</div>';
    $('room').style.setProperty('--room', Math.max(plan.top * 88, plan.sprigs * 262) + 'px');
    $('planHeading').textContent = e.title + ', ' + longDate(e.date);
    document.querySelectorAll('.print-title').forEach(function (x) { x.textContent = e.title; });
    document.querySelectorAll('.print-when').forEach(function (x) { x.textContent = longDate(e.date); });

    // On paper: how tall each place is, and how big its name is, so any plan fills one page without spilling over.
    // Measured in millimetres on A4. A3 is the same page enlarged.
    var fit = function (wide, tall) { return Math.max(1.6, Math.min(5, tall * 0.44, wide * 0.125)).toFixed(2); };
    var row = Math.min(18, 91 / plan.side - 1), seatWide = (Math.min(100, (277 - 5 * (plan.sprigs - 1)) / plan.sprigs) - 9.4) / 2;
    $('room').style.setProperty('--row', row.toFixed(2));
    $('room').style.setProperty('--sideType', fit(seatWide, row));
    $('room').style.setProperty('--topType', Math.min(4.4, fit(277 / plan.top - 1.2, 15)));

    Object.keys(OFFICERS).forEach(function (r) {
      $('o_' + r).innerHTML = '<option value="">Not chosen</option>' + people.map(function (x) { return '<option value="' + esc(x.key) + '"' + (plan.officers[r] === x.key ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('');
    });

    var waiting = people.filter(function (x) { return !seatOf(x.key); }), find = $('planFind').value.trim().toLowerCase();
    var shown = waiting.filter(function (x) { return x.name.toLowerCase().indexOf(find) >= 0; });
    $('waitingTitle').textContent = waiting.length ? 'Still to seat (' + waiting.length + ')' : 'Still to seat';
    $('waiting').innerHTML = shown.length ? shown.map(function (x) {
      return '<li><button type="button" class="person' + (held === x.key ? ' held' : '') + '" draggable="true" data-person="' + esc(x.key) + '" aria-pressed="' + (held === x.key) + '">' + esc(x.name) + (x.dietary ? '<small>' + esc(x.dietary) + '</small>' : '') + '</button></li>';
    }).join('') : '<li class="hint">' + (!n ? 'Nobody is down to dine yet. Add replies on the RSVPs tab.' : waiting.length ? 'No match.' : 'Everybody has a place.') + '</li>';
    $('fillSeats').disabled = !waiting.length; $('emptySeats').disabled = waiting.length === n;

    var who = held && person(held);
    $('heldText').textContent = who ? 'Now choose a place for ' + who.name + '.' : 'Choose a name, then a place. To move someone, choose them on the plan, then their new place. You can also drag.';
    $('unseat').hidden = !(who && seatOf(held)); $('letGo').hidden = !who;
    $('planUnsaved').hidden = dirty !== 'plan';

    $('seatList').innerHTML = places(plan).filter(function (x) { return plan.seats[x.id]; }).sort(function (a, b) { return (b.id[0] === 'T') - (a.id[0] === 'T'); }).map(function (x) {
      var p = person(plan.seats[x.id]);
      return '<tr><th scope="row">' + esc(x.label) + '</th><td>' + esc(p.name) + '</td><td>' + esc(menuWords(p.menu)) + '</td><td>' + esc(p.dietary) + '</td></tr>';
    }).join('');
    if (focused) { var again = $('room').querySelector('[data-seat="' + focused + '"]'); if (again) again.focus({ preventScroll: true }); }
  }

  function readOfficers() { Object.keys(OFFICERS).forEach(function (r) { plan.officers[r] = plan.seats[officerSeat(plan, r)] || ''; }); }
  // Puts someone in a place. If it is taken, the two swap.
  function seat(key, id) {
    var from = seatOf(key), other = plan.seats[id];
    if (from === id) { held = null; return drawPlan(); }
    if (from) delete plan.seats[from];
    if (other && from) plan.seats[from] = other;
    plan.seats[id] = key; held = null; readOfficers(); planChanged();
    if (other && !from) say(person(other).name + ' is back on the “Still to seat” list.');
  }
  $('room').addEventListener('click', function (e) {
    var b = e.target.closest('[data-seat]'); if (!b) return;
    if (held) return seat(held, b.dataset.seat);
    if (plan.seats[b.dataset.seat]) { held = plan.seats[b.dataset.seat]; drawPlan(); }
  });
  $('waiting').addEventListener('click', function (e) {
    var b = e.target.closest('[data-person]'); if (!b) return;
    held = held === b.dataset.person ? null : b.dataset.person; drawPlan();
    var again = Array.from($('waiting').querySelectorAll('[data-person]')).find(function (x) { return x.dataset.person === b.dataset.person; }); if (again) again.focus({ preventScroll: true });
  });
  Object.keys(OFFICERS).forEach(function (role) {
    $('o_' + role).addEventListener('change', function () {
      var key = this.value;
      Object.keys(OFFICERS).forEach(function (r) { if (key && plan.officers[r] === key) plan.officers[r] = ''; }); // nobody holds two
      plan.officers[role] = key; held = null; settle(plan); planChanged();
    });
  });
  $('planFind').addEventListener('input', function () { drawPlan(); });
  $('letGo').addEventListener('click', function () { held = null; drawPlan(); });
  $('unseat').addEventListener('click', function () { delete plan.seats[seatOf(held)]; held = null; readOfficers(); planChanged(); });

  // Dragging with a mouse. Clicking does the same job, and is what phones use.
  var dragged = null;
  $('planBody').addEventListener('dragstart', function (e) {
    var b = e.target.closest('[data-person],[data-seat]'); if (!b) return;
    dragged = b.dataset.person || plan.seats[b.dataset.seat]; e.dataTransfer.setData('text/plain', dragged); e.dataTransfer.effectAllowed = 'move';
  });
  $('planBody').addEventListener('dragover', function (e) { if (dragged && e.target.closest('[data-seat],#waitingBox')) e.preventDefault(); });
  $('planBody').addEventListener('drop', function (e) {
    var b = e.target.closest('[data-seat]'), key = dragged; if (!key) return;
    e.preventDefault(); dragged = null;
    if (b) return seat(key, b.dataset.seat);
    if (e.target.closest('#waitingBox') && seatOf(key)) { delete plan.seats[seatOf(key)]; held = null; readOfficers(); planChanged(); }
  });
  $('planBody').addEventListener('dragend', function () { dragged = null; });

  // Fills the empty places, sprigs first, keeping guests beside whoever invited them
  $('fillSeats').addEventListener('click', function () {
    // The five officers' places are left for the Secretary to fill
    var order = places(plan).map(function (x) { return x.id; }).filter(function (id) { return !roleAt(id); }), hosts = {};
    people.forEach(function (x) { if (!seatOf(x.key)) (hosts[x.host] = hosts[x.host] || []).push(x); });
    // An officer's guest goes as near to them as possible. This is the ordinary place beside each officer.
    var beside = { tyler: 'T2', master: 'T' + (middle(plan) - 1), ipm: 'T' + (middle(plan) + 2), sw: 'S1L' + plan.side, jw: 'S' + plan.sprigs + 'L' + plan.side };
    var nearest = function (id) { return order.indexOf(id && roleAt(id) ? beside[roleAt(id)] : id); };
    var empty = function (id) { return !plan.seats[id]; };
    Object.keys(hosts).sort(function (a, b) { return hosts[b].length - hosts[a].length; }).forEach(function (host) {
      var group = hosts[host].sort(function (a, b) { return a.key.length - b.key.length; }), near = nearest(seatOf(host)), start = -1, spots;
      if (near < 0) start = order.findIndex(function (_, i) { var run = order.slice(i, i + group.length); return run.length === group.length && run.every(empty); });
      if (start >= 0) spots = order.slice(start);
      else spots = order.filter(empty).sort(function (a, b) { return near < 0 ? 0 : Math.abs(order.indexOf(a) - near) - Math.abs(order.indexOf(b) - near); });
      group.forEach(function (x, i) { if (spots[i]) plan.seats[spots[i]] = x.key; });
    });
    held = null; planChanged();
    var left = people.filter(function (x) { return !seatOf(x.key); }).length;
    if (left) say(left + (left === 1 ? ' person is' : ' people are') + ' still to seat. The empty places with a title are for the officers: choose who sits there.');
  });
  $('emptySeats').addEventListener('click', async function () {
    if (!(await ask('Clear every place?', 'Everybody goes back on the “Still to seat” list. The tables stay as they are.', 'Clear places'))) return;
    plan.seats = {}; readOfficers(); held = null; planChanged();
  });

  function box(id, low, high) { return Math.min(high, Math.max(low, Math.round(Number($(id).value)) || low)); }
  $('planForm').addEventListener('submit', function (e) {
    e.preventDefault();
    resize(workOut(Object.assign({}, plan, { top: box('pTop', 3, 25), longest: box('pLongest', 1, 30), spare: box('pSpare', 0, 50) }), people.length));
  });
  // Adjusting by hand, without working it out again
  ['pSprigs', 'pSide'].forEach(function (id) {
    $(id).addEventListener('change', function () { resize(Object.assign({}, plan, { sprigs: box('pSprigs', 2, 10), side: box('pSide', 1, 30) })); });
  });
  $('savePlan').addEventListener('click', function () {
    busy(this, 'Saving…', async function () {
      try { await call('savePlan', { meetingId: meetingId, plan: plan }); dirty = false; drawPlan(); say('Table plan saved.'); } catch (err) { say(err.message, true); }
    });
  });
  $('printPlan').addEventListener('click', function () { $('printDialog').showModal(); });
  // The plan suits A3. The list alone is for handing over, so it starts on A4. Either can be changed.
  $('printForm').addEventListener('change', function (e) { if (e.target.name === 'what') this.elements.paper.value = e.target.value === 'list' ? 'A4' : 'A3'; });
  $('printForm').addEventListener('submit', function (e) {
    e.preventDefault(); $('printDialog').close();
    var what = this.elements.what.value, paper = this.elements.paper.value;
    document.body.dataset.print = what; // the page's print styles read this
    $('paper').textContent = '@page{size:' + paper + ' ' + (what === 'list' ? 'portrait' : 'landscape') + ';margin:' + (paper === 'A3' ? 14 : 10) + 'mm}:root{--u:' + (paper === 'A3' ? 1.414 : 1) + 'mm}';
    window.print();
  });
  window.addEventListener('afterprint', function () { $('paper').textContent = ''; });
  $('planPicker').addEventListener('change', async function () {
    var wanted = this.value;
    if (await okToLeave()) { choose(wanted); loadPlan(); } else this.value = meetingId;
  });

  /* ===== 7. CALENDAR ===== */
  function drawCalendar() {
    var past = $('showPast').checked, today = todayKey();
    var list = site.events.filter(function (e) { return past || e.date >= today; }).sort(byDate);
    $('eventRows').innerHTML = list.length ? list.map(function (e) {
      return '<tr><th scope="row">' + esc(shortDate(e.date)) + '</th><td><span class="dot ' + esc(TYPES[e.type] ? e.type : 'other') + '" aria-hidden="true"></span> ' + esc(e.title) + '<small>' + esc(TYPES[e.type] || TYPES.other) + '</small></td><td>' + esc(e.time || 'No time yet') + '<small>' + esc(e.location || '') + '</small></td><td class="act"><button type="button" class="link" data-edit="' + esc(e.id) + '" aria-label="Edit ' + esc(e.title + ', ' + shortDate(e.date)) + '">Edit</button> <button type="button" class="link danger" data-delete="' + esc(e.id) + '" aria-label="Delete ' + esc(e.title + ', ' + shortDate(e.date)) + '">Delete</button></td></tr>';
    }).join('') : '<tr><td colspan="4" class="hint">Nothing coming up.</td></tr>';
  }
  $('showPast').addEventListener('change', drawCalendar);
  var editingEvent = null;
  function openEvent(e, type) {
    editingEvent = e;
    $('eventTitle').textContent = e ? 'Edit event' : 'Add to the calendar';
    $('eTitle').value = e ? e.title : type === 'meeting' ? 'Lodge Meeting' : ''; $('eType').value = e ? e.type : type; $('eDate').value = e ? e.date : ''; $('eTime').value = e ? toBox(e.time) : '';
    $('ePlace').value = e ? e.location || '' : ''; $('eNotes').value = e ? e.description || '' : '';
    // A meeting can have replies attached, so it stays a meeting
    $('eType').disabled = Boolean(e && e.type === 'meeting'); $('eMeetingHint').hidden = $('eType').value !== 'meeting';
    eventDay(); problem('eventProblem', ''); $('eventDialog').showModal();
  }
  $('eType').addEventListener('change', function () { $('eMeetingHint').hidden = this.value !== 'meeting'; });
  $('addEvent').addEventListener('click', function () { openEvent(null, 'other'); });
  $('eventForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var next = Object.assign({}, editingEvent, { id: editingEvent ? editingEvent.id : newId('ev'), title: $('eTitle').value.trim(), type: $('eType').value, date: $('eDate').value, time: fromBox($('eTime').value), location: $('ePlace').value.trim(), description: $('eNotes').value.trim() });
    if (!next.title) return problem('eventProblem', 'Please give the event a title.');
    busy($('saveEvent'), 'Saving…', async function () {
      try {
        var list = editingEvent ? site.events.map(function (e) { return e.id === next.id ? next : e; }) : site.events.concat(next);
        if (next.type === 'meeting' && !editingEvent) meetingId = next.id;
        await saveEvents(list); $('eventDialog').close(); say(editingEvent ? 'Event saved.' : 'Added to the calendar.');
      } catch (err) { problem('eventProblem', err.message); }
    });
  });
  $('eventRows').addEventListener('click', async function (e) {
    var id = e.target.dataset.edit || e.target.dataset.delete, item = site.events.find(function (x) { return x.id === id; }); if (!item) return;
    if (e.target.dataset.edit) return openEvent(item);
    var warn = item.type === 'meeting' ? ' Its menu and every RSVP for it are deleted too, for good.' : '';
    if (!(await ask('Delete this event?', item.title + ', ' + longDate(item.date) + '.' + warn, 'Delete event'))) return;
    try { await saveEvents(site.events.filter(function (x) { return x.id !== id; })); say('Event deleted.'); } catch (err) { say(err.message, true); }
  });

  /* ===== 8. DOCUMENTS ===== */
  function drawDocuments() {
    var list = site.documents.slice().sort(function (a, b) { return -byDate(a, b); });
    $('documentRows').innerHTML = list.length ? list.map(function (d) {
      return '<tr><th scope="row">' + esc(d.title) + (d.description ? '<small>' + esc(d.description) + '</small>' : '') + '</th><td>' + esc(d.kind || '') + '</td><td>' + esc(d.date ? shortDate(d.date) : '') + '</td><td class="act"><a class="link" href="' + esc(d.file) + '" target="_blank" rel="noopener">Open</a> <button type="button" class="link danger" data-delete="' + esc(d.id) + '" aria-label="Delete ' + esc(d.title) + '">Delete</button></td></tr>';
    }).join('') : '<tr><td colspan="4" class="hint">No documents yet.</td></tr>';
  }
  var suggested = '';
  function suggestTitle() {
    // Offers "Summons, April 2027" until the Secretary types a title of their own
    var kind = $('dKind').value, m = current();
    var words = kind === 'Other' || !m ? '' : kind + ', ' + new Date(m.date + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    if (!$('dTitle').value || $('dTitle').value === suggested) $('dTitle').value = words;
    suggested = words;
  }
  $('dKind').addEventListener('change', suggestTitle);
  $('documentForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = this, file = $('dFile').files[0];
    if (!file) return problem('documentProblem', 'Please choose a file.');
    if (!$('dTitle').value.trim()) return problem('documentProblem', 'Please give the document a title.');
    if (file.size > MAX_PDF) return problem('documentProblem', 'That file is larger than 25 MB. Scan it at a lower quality and try again.');
    problem('documentProblem', '');
    busy($('uploadDocument'), 'Uploading…', async function () {
      try {
        if (await file.slice(0, 5).text() !== '%PDF-') throw new Error('That is not a PDF. In Word, use File, then Save As, and choose PDF.');
        var up = { id: newId('doc') };
        if (LIVE) {
          up = await call('startUpload', {});
          var sent = await fetch(up.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file }).catch(function () { return { ok: false }; });
          if (!sent.ok) throw new Error('The upload did not finish. Check your internet connection and try again.');
        }
        site = await call('finishUpload', { version: site.version, document: { id: up.id, title: $('dTitle').value.trim(), kind: $('dKind').value, date: $('dDate').value, description: $('dNotes').value.trim() } });
        form.reset(); $('dDate').value = todayKey(); docDay(); suggested = ''; suggestTitle(); drawDocuments();
        say(LIVE ? 'Uploaded. Members can open it from the Lodge calendar page now.' : 'Added to the preview list. The file itself was not sent anywhere.');
      } catch (err) { problem('documentProblem', err.message); }
    });
  });
  $('documentRows').addEventListener('click', async function (e) {
    var id = e.target.dataset.delete, d = site.documents.find(function (x) { return x.id === id; }); if (!d) return;
    if (!(await ask('Delete this document?', d.title + ' will be removed from the site for good. Keep your own copy if you need one.', 'Delete document'))) return;
    try { site = await call('deleteDocument', { version: site.version, id: id }); drawDocuments(); say('Document deleted.'); } catch (err) { say(err.message, true); }
  });

  /* ===== 9. START-UP ===== */
  document.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });
  function drawAll() { fillPicker($('meetingPicker')); fillPicker($('rsvpPicker')); fillPicker($('planPicker')); drawMeeting(); drawCalendar(); drawDocuments(); }
  async function start() {
    try {
      site = await call('getSite', {});
      if (LIVE && site.version === 0) {
        // First ever visit: carry over the calendar already in events.js
        site = await call('saveEvents', { version: 0, events: startingEvents() });
      }
      started = true; $('loading').hidden = true; $('admin').hidden = false;
      $('dDate').value = todayKey(); docDay(); drawAll(); suggestTitle(); showTab('meetings');
    } catch (err) { $('loading').textContent = err.message; }
  }
  $('previewNote').hidden = LIVE; $('signOut').hidden = !LIVE;
  if (LIVE && !sessionStorage.getItem('ecglAdminToken')) showSignIn(''); else start();
})();
