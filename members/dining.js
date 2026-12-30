/*
 * MEETING RSVP (used by dining.html)
 * The meeting, menu, cost and reply-by date all come from the Secretary's admin page.
 * After replying, this device remembers a private code for that reply, so the
 * member can come back and change it. Saving is done by service.js.
 */
(function () {
  'use strict';
  var service = window.ECGL_SERVICE, MINE = 'ecglMyReplies', MOST_GUESTS = 10;
  var COURSES = [
    { menu: 'starters', choice: 'starter', label: 'Starter' },
    { menu: 'secondCourse', choice: 'secondCourse', label: 'Second course', optional: true },
    { menu: 'mains', choice: 'main', label: 'Main course' },
    { menu: 'desserts', choice: 'dessert', label: 'Dessert' }
  ];
  var meetings = [], meeting = null;
  var sent = [];          // replies already sent from this device for this meeting: { reply, key }
  var editing = null;     // the one being changed
  var guestCount = 0;     // only ever goes up, so each guest's boxes keep their own names

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function longDate(k) { return new Date(k + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
  function pounds(n) { return '£' + n.toFixed(2).replace(/\.00$/, ''); }
  function picked(name) { var x = document.querySelector('input[name="' + name + '"]:checked'); return x ? x.value : ''; }
  function setPick(name, value) { document.querySelectorAll('input[name="' + name + '"]').forEach(function (x) { x.checked = x.value === value; }); }
  function call(action, details) { return service.call(action, details, window.ECGL_MEMBER_PASS); }
  function facts(rows) { return rows.filter(function (r) { return r[1]; }).map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join(''); }

  /* ===== This device's own replies ===== */
  // window.ecglMine covers browsers that block storage, until the page is closed
  function remembered() { try { return JSON.parse(localStorage.getItem(MINE)) || {}; } catch (e) { return window.ecglMine || {}; } }
  function remember() {
    var all = remembered();
    all[meeting.id] = sent.map(function (x) { return { id: x.reply.id, key: x.key }; });
    // Forget meetings that have gone
    Object.keys(all).forEach(function (id) { if (!all[id].length || !meetings.some(function (m) { return m.id === id; })) delete all[id]; });
    window.ecglMine = all;
    try { localStorage.setItem(MINE, JSON.stringify(all)); } catch (e) { /* storage blocked: the reply is still sent */ }
  }

  /* ===== The meeting ===== */
  async function openMeeting(id) {
    meeting = meetings.find(function (m) { return m.id === id; }) || null;
    sent = []; editing = null; $('form').hidden = true; $('done').hidden = true; $('closed').hidden = false;
    if (!meeting) { $('closed').textContent = 'The next meeting will appear here once it is in the Lodge calendar.'; return; }
    var b = meeting.booking || {}, open = service.takingReplies(meeting);
    $('picker').value = id; $('title').textContent = meeting.title;
    $('facts').innerHTML = facts([['Date', longDate(meeting.date)], ['Time', meeting.time], ['Place', meeting.location], ['Notes', meeting.description],
      ['Festive Board', open && b.cost ? pounds(b.cost) + ' per person' : ''], ['Reply by', open && b.closes ? longDate(b.closes) : '']]);
    $('closed').textContent = 'Loading…';
    var saved = remembered()[id] || [], failed = '';
    for (var i = 0; i < saved.length; i++) {
      try {
        var found = await call('myReply', { meetingId: id, id: saved[i].id, key: saved[i].key });
        if (found.reply) sent.push({ reply: found.reply, key: saved[i].key });
      } catch (err) { failed = err.message; }
    }
    if (!meeting || meeting.id !== id) return; // another meeting was chosen meanwhile
    if (failed) { $('closed').textContent = failed; return; }
    $('closed').hidden = open;
    $('closed').innerHTML = b.open ? 'Replies for this meeting have closed. Please contact the Secretary at <a class="inline" href="mailto:secretary@essexcgl.org.uk">secretary@essexcgl.org.uk</a>.' : 'This meeting isn’t open for replies yet. The Secretary will let you know when it is.';
    if (sent.length) showSent(); else if (open) showForm(null);
  }

  /* ===== The form ===== */
  // One set of dishes to choose from: the member's own ("me") or a guest's ("g1", "g2"...)
  function menuHtml(who, chosen) {
    return COURSES.map(function (c) {
      var dishes = ((meeting.booking || {}).menu || {})[c.menu] || []; if (!dishes.length) return '';
      var list = c.optional ? dishes.concat({ name: '', description: '' }) : dishes;
      return '<fieldset class="ask"><legend>' + c.label + '</legend><div class="options">' + list.map(function (d) {
        var on = chosen && (chosen[c.choice] || '') === d.name;
        return '<label class="option"><input type="radio" name="' + who + '-' + c.choice + '" value="' + esc(d.name) + '"' + (on ? ' checked' : '') + '><span>' + (d.name ? esc(d.name) : 'No, thank you') + (d.description ? '<small>' + esc(d.description) + '</small>' : '') + '</span></label>';
      }).join('') + '</div></fieldset>';
    }).join('');
  }
  function readMenu(who) {
    var out = {}; COURSES.forEach(function (c) { out[c.choice] = picked(who + '-' + c.choice); }); return out;
  }
  function guestBoxes() { return Array.from($('guests').children); }
  function addGuest(g) {
    var who = 'g' + (++guestCount), box = document.createElement('fieldset');
    box.className = 'guest'; box.dataset.who = who; box.dataset.id = g ? g.id : '';
    box.innerHTML = '<legend class="sr-only"></legend><div class="guest-head"><h3></h3><button type="button" class="link danger" data-remove>Remove</button></div>' +
      '<label>Guest’s full name<input type="text" maxlength="120" data-name autocomplete="off" value="' + esc(g ? g.name : '') + '"></label>' + menuHtml(who, g && g.menu) +
      '<label>Guest’s allergies and dietary needs (optional)<input type="text" maxlength="300" data-dietary autocomplete="off" value="' + esc(g ? g.dietary : '') + '"></label>';
    $('guests').appendChild(box); countGuests(); return box;
  }
  function countGuests() {
    var boxes = guestBoxes();
    boxes.forEach(function (b, i) {
      b.querySelector('legend').textContent = b.querySelector('h3').textContent = 'Guest ' + (i + 1);
      b.querySelector('[data-remove]').setAttribute('aria-label', 'Remove guest ' + (i + 1));
    });
    $('addGuest').hidden = boxes.length >= MOST_GUESTS;
    var cost = meeting.booking.cost || 0, n = boxes.length + 1;
    $('payPart').hidden = !cost;
    $('total').innerHTML = '<b>' + pounds(cost * n) + '</b> for ' + n + (n === 1 ? ' person' : ' people');
  }
  function sections() {
    var coming = picked('attendance'), eat = coming === 'attending' && picked('dining') === 'dining';
    $('apologyPart').hidden = coming !== 'not-attending'; $('diningPart').hidden = coming !== 'attending'; $('mealPart').hidden = !eat;
  }
  // Shows what's wrong right above the question it's about, or above the Send button
  function problem(message, where) {
    (where ? where.closest('.ask, label') : $('sendRow')).before($('problem'));
    $('problem').textContent = message || ''; $('problem').hidden = !message;
    document.querySelectorAll('[aria-invalid]').forEach(function (x) { x.removeAttribute('aria-invalid'); });
    if (where) { where.setAttribute('aria-invalid', 'true'); where.focus({ preventScroll: true }); where.scrollIntoView({ block: 'center' }); }
  }
  function showForm(item) {
    var r = item ? item.reply : null;
    editing = item; problem('');
    $('formTitle').textContent = r ? 'Change your reply' : 'Your reply'; $('send').textContent = r ? 'Save my changes' : 'Send my reply'; $('cancel').hidden = !sent.length;
    $('nameTitle').value = r ? r.title || '' : ''; $('name').value = r ? r.name : ''; $('apologies').value = r ? r.apologies : ''; $('dietary').value = r ? r.dietary : '';
    setPick('attendance', r ? r.attendance : ''); setPick('dining', r && r.attendance === 'attending' ? r.dining : ''); setPick('payment', r ? r.paymentMethod : '');
    $('myMenu').innerHTML = menuHtml('me', r && r.memberMenu);
    $('guests').textContent = ''; (r ? r.guests : []).forEach(addGuest); countGuests(); sections();
    $('done').hidden = true; $('form').hidden = false;
  }

  // Gives back the first thing missing as [message, box to go to], or nothing if all is well
  function missing() {
    if (!$('nameTitle').value) return ['Please choose your title.', $('nameTitle')];
    if (!$('name').value.trim()) return ['Please enter your name.', $('name')];
    var ask = function (name, message) { return picked(name) ? null : [message, document.querySelector('input[name="' + name + '"]')]; };
    var bad = ask('attendance', 'Please say whether you will be at the meeting.'); if (bad) return bad;
    if (picked('attendance') !== 'attending') return;
    bad = ask('dining', 'Please say whether you will be dining.'); if (bad) return bad;
    if (picked('dining') !== 'dining') return;
    var menuGap = function (who, whose) {
      for (var i = 0; i < COURSES.length; i++) {
        var boxes = document.getElementsByName(who + '-' + COURSES[i].choice);
        if (boxes.length && !Array.from(boxes).some(function (x) { return x.checked; })) return ['Please choose ' + whose + ' ' + COURSES[i].label.toLowerCase() + '.', boxes[0]];
      }
    };
    bad = menuGap('me', 'your'); if (bad) return bad;
    var all = guestBoxes();
    for (var i = 0; i < all.length; i++) {
      var name = all[i].querySelector('[data-name]');
      if (!name.value.trim()) return ['Please enter a name for guest ' + (i + 1) + '.', name];
      bad = menuGap(all[i].dataset.who, 'guest ' + (i + 1) + '’s'); if (bad) return bad;
    }
    if (meeting.booking.cost) return ask('payment', 'Please choose how you will pay.');
  }
  function readForm() {
    var coming = picked('attendance') === 'attending', eat = coming && picked('dining') === 'dining';
    return {
      id: editing ? editing.reply.id : '', title: $('nameTitle').value, name: $('name').value.trim(),
      attendance: coming ? 'attending' : 'not-attending', dining: eat ? 'dining' : 'not-dining', apologies: coming ? '' : $('apologies').value.trim(),
      memberMenu: eat ? readMenu('me') : null, dietary: eat ? $('dietary').value.trim() : '', paymentMethod: eat && meeting.booking.cost ? picked('payment') : '',
      guests: !eat ? [] : guestBoxes().map(function (b) {
        return { id: b.dataset.id || service.newId('g'), name: b.querySelector('[data-name]').value.trim(), menu: readMenu(b.dataset.who), dietary: b.querySelector('[data-dietary]').value.trim() };
      })
    };
  }

  /* ===== After replying ===== */
  function menuWords(m) { return COURSES.map(function (c) { return m && m[c.choice]; }).filter(Boolean).join(', '); }
  // For example KNICKERS-APR27, so the Treasurer can tell whose payment it is
  function reference(r) {
    var words = r.name.toUpperCase().normalize('NFD').replace(/[^A-Z\s-]/g, '').trim().split(/\s+/);
    return words[words.length - 1].slice(0, 12) + '-' + new Date(meeting.date + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short' }).slice(0, 3).toUpperCase() + meeting.date.slice(2, 4);
  }
  function sentHtml(item, i) {
    var r = item.reply, b = meeting.booking || {}, open = service.takingReplies(meeting), coming = r.attendance === 'attending', eat = r.dining === 'dining', n = 1 + r.guests.length;
    var rows = [['Name', (r.title ? r.title + ' ' : '') + r.name], ['Meeting', coming ? 'Attending' : 'Apologies sent'], ['Message', r.apologies], ['Festive Board', !coming ? '' : eat ? 'Dining' : 'Not dining']];
    if (eat) {
      rows.push(['Your meal', menuWords(r.memberMenu)], ['Dietary needs', r.dietary]);
      r.guests.forEach(function (g) { rows.push(['Guest', g.name + '\n' + menuWords(g.menu) + (g.dietary ? '\nDietary needs: ' + g.dietary : '')]); });
      if (b.cost) rows.push(['To pay', pounds(b.cost * n) + ' for ' + n + (n === 1 ? ' person' : ' people') + (r.paymentMethod === 'pay-on-day' ? ', on the day' : r.paymentMethod ? ', by bank transfer' : '')]);
    }
    return '<div class="box sent"><h2>' + (coming ? 'You’re on the list' : 'Your apologies have been sent') + '</h2><dl class="facts">' + facts(rows) + '</dl>' +
      (eat && b.cost && r.paymentMethod === 'bank-transfer' ? '<div class="bank"><h3>Bank transfer</h3><p>' + (b.payment ? esc(b.payment) + '\nReference: ' + esc(reference(r)) : 'The Secretary will send you the bank details.') + '</p></div>' : '') +
      (open ? '<div class="row" style="margin-top:1.2rem"><button type="button" class="action plain" data-change="' + i + '">Change this reply</button></div>' : '') + '</div>';
  }
  function showSent() {
    var open = service.takingReplies(meeting);
    $('done').innerHTML = sent.map(sentHtml).join('') + (open ? '<p class="hint" style="margin-top:1.2rem">You can change your reply from this device' + (meeting.booking.closes ? ' until ' + longDate(meeting.booking.closes) : '') + '. You won’t be sent an email, so make a note of anything you need.</p>' +
      '<button type="button" class="link" id="another">Reply for another member</button>' : '');
    $('form').hidden = true; $('done').hidden = false;
  }
  $('done').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    showForm(b.dataset.change ? sent[Number(b.dataset.change)] : null);
    $('formTitle').scrollIntoView({ block: 'center' }); $('name').focus({ preventScroll: true });
  });

  $('form').addEventListener('change', sections);
  $('form').addEventListener('input', function () { problem(''); });
  $('addGuest').addEventListener('click', function () { addGuest(null).querySelector('[data-name]').focus(); });
  $('guests').addEventListener('click', function (e) {
    var b = e.target.closest('[data-remove]'); if (!b) return;
    problem(''); b.closest('.guest').remove(); countGuests(); $('addGuest').focus();
  });
  $('cancel').addEventListener('click', showSent);
  $('form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var gap = missing(); if (gap) return problem(gap[0], gap[1]);
    problem('');
    var button = $('send'), words = button.textContent;
    button.disabled = true; button.textContent = 'Sending…';
    try {
      var data = await call('sendReply', { meetingId: meeting.id, reply: readForm(), key: editing ? editing.key : '' });
      var item = { reply: data.reply, key: data.key };
      if (editing) sent[sent.indexOf(editing)] = item; else sent.push(item);
      remember(); showSent(); $('done').focus({ preventScroll: true }); $('done').scrollIntoView({ block: 'start' });
    } catch (err) { problem(err.message); $('problem').scrollIntoView({ block: 'center' }); }
    button.disabled = false; button.textContent = words;
  });

  /* ===== Start ===== */
  async function start() {
    var events = window.ECGL_EVENTS || [];
    if (!service.LIVE) events = (await call('getSite', {})).events;
    $('previewNote').hidden = service.LIVE;
    var coming = events.filter(function (e) { return e.type === 'meeting' && e.date >= service.todayKey(); }).sort(service.byDate)
      .map(function (e) { return e.id ? e : Object.assign({ id: e.date }, e); }); // meetings typed into events.js have no reference
    // The next meeting is always shown, plus any later one already open for replies
    meetings = coming.filter(function (e, i) { return i === 0 || service.takingReplies(e); });
    $('picker').innerHTML = meetings.map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(longDate(m.date) + ', ' + m.title) + '</option>'; }).join('');
    $('pickerLabel').hidden = meetings.length < 2;
    openMeeting((meetings[0] || {}).id);
  }
  $('picker').addEventListener('change', function () { openMeeting(this.value); });
  start();
})();
