import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
Object.assign(process.env, { AWS_REGION: 'eu-west-2', ADMIN_USERNAME: 'Secretary', ADMIN_PASSWORD: 'correct-horse-battery', MEMBER_USERNAME: 'ECGL', MEMBER_PASSWORD: 'members-word', SESSION_SECRET: 'x'.repeat(40), TABLE: 't', WEBSITE_BUCKET: 'b' });
const { handler, services } = await import('./index.mjs');
const realSign = services.sign, realS3 = services.s3;
const { install, table, files } = await import('./fake-services.mjs');
install();

// The front door, loaded the way CloudFront does, with the real secret pasted in
const doorCode = fs.readFileSync(new URL('./front-door.js', import.meta.url), 'utf8');
const loadDoor = (code) => new Function('require', `${code}\nreturn handler;`)(createRequire(import.meta.url));
const door = loadDoor(doorCode.replace('PASTE-THE-SECRET-HERE', process.env.SESSION_SECRET));
const visit = (uri, pass, { ip = '1.2.3.4', headers = {}, at = door } = {}) => at({ viewer: { ip }, request: { method: 'GET', uri, headers, cookies: pass ? { '__Host-ecgl': { value: pass } } : {} } });

async function raw(action, details = {}, pass = '', { ip, headers = {}, method = 'POST' } = {}) {
  const { headers: h } = visit('/api', '', { ip, headers: { 'x-ecgl-visitor': { value: 'faked|faked' } } });
  return handler({ requestContext: { http: { method } }, headers: { 'content-type': 'application/json', 'x-ecgl-visitor': h['x-ecgl-visitor'].value, ...headers }, cookies: pass ? ['other=1', `__Host-ecgl=${pass}`] : [], body: JSON.stringify({ action, ...details }) });
}
async function call(...args) { const r = await raw(...args); return { status: r.statusCode, ...JSON.parse(r.body) }; }
const passFrom = async (details, more) => { const r = await raw('signIn', details, '', more); return /^__Host-ecgl=([^;]*)/.exec(r.cookies[0] || '')?.[1]; };
const ADMIN = { username: 'secretary ', password: 'correct-horse-battery' }, MEMBER = { username: 'ecgl', password: 'members-word' };
const signIn = () => passFrom(ADMIN);
const meeting = { id: 'ev_1', date: '2027-04-07', title: 'Installation', type: 'meeting', time: '5:00 PM', booking: { open: true, closes: '2027-03-30', cost: 35, menu: { mains: [{ name: 'Beef' }, { name: ' ' }] } } };
const live = () => files.get('members/live/site-data.js').body.toString();

test('nothing works without signing in, or with a tampered or old pass', async () => {
  for (const a of ['getSite', 'saveEvents', 'startUpload', 'finishUpload', 'deleteDocument', 'getReplies', 'saveReply', 'deleteReply', 'savePlan', 'clearReplies', 'sendReply', 'myReply', 'openReply', undefined]) assert.equal((await call(a)).status, 401, a);
  const t = await signIn(), [r, e, f, s] = t.split('.'), member = await passFrom(MEMBER), m = member.split('.');
  assert.equal((await call('getSite', {}, t)).status, 200);
  for (const bad of [`${r}.${Number(e) + 1}.${f}.${s}`, `admin.1.${f}.${s}`, `admin.${m[1]}.${m[2]}.${m[3]}`, `admin.${e}.${m[2]}.${s}`, 'admin', '...', `constructor.${e}.${f}.${s}`]) {
    assert.equal((await call('getSite', {}, bad)).status, 401, bad); assert.equal(visit('/members/secretary.html', bad).statusCode, 302, bad);
  }
  process.env.ADMIN_PASSWORD = 'a-new-password-here'; assert.equal((await call('getSite', {}, t)).status, 401); process.env.ADMIN_PASSWORD = 'correct-horse-battery';
  assert.equal((await call('constructor', {}, t)).status, 400);
  const real = Date.now; Date.now = () => real() + 5 * 3600e3;
  assert.equal((await call('getSite', {}, t)).status, 401); assert.equal(visit('/members/index.html', t).statusCode, 302); assert.ok(!visit('/members/index.html', member).statusCode);
  Date.now = () => real() + 13 * 3600e3; assert.equal(visit('/members/index.html', member).statusCode, 302); Date.now = real;
});
test('half set up lets nobody in', async () => {
  for (const [name, value] of [['ADMIN_PASSWORD', ''], ['MEMBER_PASSWORD', ''], ['MEMBER_USERNAME', ''], ['MEMBER_PASSWORD', 'correct-horse-battery'], ['MEMBER_USERNAME', 'SECRETARY']]) {
    const before = process.env[name], login = { username: process.env.MEMBER_USERNAME, password: value }; process.env[name] = value;
    assert.equal((await call('signIn', login)).status, 500, name); process.env[name] = before;
  }
  const empty = loadDoor(doorCode); for (const uri of ['/', '/api', '/members/index.html']) assert.equal(visit(uri, '', { at: empty }).statusCode, 503);
});
test('who can sign in, and what the cookie allows', async () => {
  const r = await raw('signIn', ADMIN); assert.equal(JSON.parse(r.body).role, 'admin'); assert.match(r.cookies[0], /; Path=\/; Secure; HttpOnly; SameSite=Lax$/); assert.ok(!r.body.includes(r.cookies[0].slice(12, 40)));
  assert.equal((await call('signIn', MEMBER)).role, 'member');
  assert.equal((await call('signIn', { admin: true, password: ADMIN.password })).role, 'admin');
  for (const bad of [{ ...MEMBER, admin: true }, { username: 'ECGL', password: ADMIN.password }, { username: 'secretary', password: MEMBER.password }, { password: ADMIN.password }, { admin: true }, {}, { username: {}, password: [] }]) {
    const no = await raw('signIn', bad); assert.equal(no.statusCode, 422, JSON.stringify(bad)); assert.deepEqual(no.cookies, []);
  }
  const out = await raw('signOut', {}, await signIn()); assert.match(out.cookies[0], /^__Host-ecgl=; .*Max-Age=0$/);
  // Another website can't use somebody's pass, and nobody can go round the front door
  const t = await signIn();
  assert.equal((await call('getSite', {}, t, { headers: { 'content-type': 'text/plain' } })).status, 405); assert.equal((await call('getSite', {}, t, { method: 'GET' })).status, 405);
  for (const v of ['', '1.2.3.4', '1.2.3.4|', '1.2.3.4|made-up']) assert.equal((await call('signIn', ADMIN, '', { headers: { 'x-ecgl-visitor': v } })).status, 400);
});
test('too many wrong passwords pause one visitor, and nobody else', async () => {
  const at = (ip) => ({ ip });
  for (let i = 0; i < 10; i++) { assert.equal((await call('signIn', { ...ADMIN, password: 'no' }, '', at('9.9.9.9'))).status, 422); await passFrom(MEMBER, at('9.9.9.9')); }
  assert.equal((await call('signIn', ADMIN, '', at('9.9.9.9'))).status, 429); assert.equal((await call('signIn', ADMIN, '', at('8.8.8.8'))).status, 200);
  for (let i = 0; i < 20; i++) await call('signIn', { ...MEMBER, password: 'no' }, '', at(`2001:db8:1:2::${i}`));
  assert.equal((await call('signIn', MEMBER, '', at('2001:db8:1:2:aaaa::1'))).status, 429); assert.equal((await call('signIn', MEMBER, '', at('2001:db8:1:3::1'))).status, 200);
  assert.ok(![...table.keys()].some((k) => k.includes('9.9.9')));
  const real = Date.now; Date.now = () => real() + 16 * 60e3; assert.equal((await call('signIn', ADMIN, '', at('9.9.9.9'))).status, 200); Date.now = real;
});
test('the front door', async () => {
  const member = await passFrom(MEMBER), admin = await signIn(), open = (u, p) => { const r = visit(u, p); return r.statusCode ? `${r.statusCode} ${r.headers.location?.value || ''}`.trim() : r.uri; };
  for (const u of ['/about.html', '/images/favicon.png', '/members/login.html', '/members/gate.js', '/members/golf.js', '/members/images/golf/a.jpg']) assert.equal(open(u), u);
  assert.equal(open('/'), '/index.html'); assert.equal(open('/members'), '302 /members/');
  assert.equal(open('/members/'), '302 /members/login.html?next=index.html'); assert.equal(open('/members/', member), '/members/index.html');
  assert.equal(open('/members/documents/doc_1.pdf'), '302 /members/login.html?next=documents%2Fdoc_1.pdf'); assert.equal(open('/members/documents/doc_1.pdf', member), '/members/documents/doc_1.pdf');
  for (const u of ['/members/events.js', '/members/live/site-data.js', '/members/service.js', '/members/login.html/x', '/members/images/other.jpg']) { assert.equal(open(u), '401'); assert.equal(open(u, member), u); }
  assert.equal(open('/members/secretary.html', member), '302 /members/login.html?next=secretary.html'); assert.equal(open('/members/secretary.html', admin), '/members/secretary.html'); assert.equal(open('/members/index.html', admin), '/members/index.html');
  assert.equal(open('/members/secretary%2ehtml', member).slice(0, 3), '302');
  // Ways round it
  for (const u of ['/%6dembers/index.html', '/%6D%65mbers/events.js', '/members%2findex.html', '/Members/index.html', '//members/index.html', '/members//index.html', '/members/images/golf/../../events.js', '/members/images/golf/%2e%2e/%2e%2e/events.js', '/x/../members/index.html', '/members/golf.js/../events.js', '/members\\events.js', '/members/%', '/members/events.js%00', '/%2fmembers/events.js']) assert.match(open(u), /^(302|400|401)/, u);
});
test('calendar saves, publishes, and refuses to overwrite a newer copy', async () => {
  const t = await signIn();
  const r = await call('saveEvents', { version: 0, events: [meeting] }, t);
  assert.equal(r.version, 1); assert.deepEqual(r.events[0].booking.menu.mains, [{ name: 'Beef', description: '' }]);
  const window = {}; new Function('window', live())(window); assert.equal(window.ECGL_EVENTS[0].title, 'Installation');
  assert.equal((await call('saveEvents', { version: 0, events: [] }, t)).status, 409);
  assert.equal((await call('saveEvents', { version: 1, events: [{ ...meeting, date: '2027-02-30' }] }, t)).status, 400);
});
test('replies are private, and go when their meeting goes', async () => {
  const t = await signIn();
  const { reply } = await call('saveReply', { meetingId: 'ev_1', reply: { name: 'Private Person', attendance: 'attending', dining: 'dining', memberMenu: { main: 'Beef' }, dietary: 'No nuts', guests: [{ name: 'Guest' }] } }, t);
  assert.equal((await call('getReplies', { meetingId: 'ev_1' }, t)).replies.length, 1);
  await call('saveReply', { meetingId: 'ev_1', reply: { ...reply, attendance: 'not-attending' } }, t);
  const after = (await call('getReplies', { meetingId: 'ev_1' }, t)).replies; assert.equal(after.length, 1); assert.equal(after[0].dietary, '');
  assert.equal((await call('saveReply', { meetingId: 'ev_nope', reply: { name: 'X' } }, t)).status, 422);
  // Table plan: kept, tidied, never shown to members, and not mistaken for a reply
  const { plan } = await call('savePlan', { meetingId: 'ev_1', plan: { top: 9, longest: 12, spare: 0, sprigs: 1, side: 4, officers: { sw: reply.id, jw: '<b>' }, seats: { T5: reply.id, S1L1: `${reply.id}:${reply.guests[0].id}`, 'bad seat': 'x', T6: '<b>' } } }, t);
  assert.equal(plan.sprigs, 2); assert.deepEqual(plan.officers, { tyler: '', master: '', ipm: '', sw: reply.id, jw: '' }); assert.deepEqual(Object.keys(plan.seats), ['T5', 'S1L1']);
  const both = await call('getReplies', { meetingId: 'ev_1' }, t); assert.equal(both.replies.length, 1); assert.deepEqual(both.plan, plan);
  const s = await call('saveEvents', { version: 1, events: [] }, t); assert.equal((await call('getReplies', { meetingId: 'ev_1' }, t)).plan, null); assert.equal(s.version, 2); assert.ok(!live().includes('Private Person'));
  assert.equal((await call('getReplies', { meetingId: 'ev_1' }, t)).replies.length, 0);
});
test('members can reply, and open or change a reply with its code, and nothing else', async () => {
  const t = await signIn(), { version } = await call('getSite', {}, t);
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const menu = { starters: [{ name: 'Soup' }], secondCourse: [{ name: 'Sorbet' }], mains: [{ name: 'Beef' }, { name: 'Fish' }], desserts: [] };
  const ev = { ...meeting, id: 'ev_m', date: day(20), booking: { open: true, closes: day(10), cost: 35, payment: 'Bank details', menu } };
  let site = await call('saveEvents', { version, events: [ev] }, t);
  const window = {}; new Function('window', live())(window); const pass = await passFrom(MEMBER); assert.ok(!live().includes('PASS'));
  assert.equal(window.ECGL_EVENTS[0].booking.payment, 'Bank details');
  const pick = { starter: 'Soup', main: 'Beef' };
  const mine = { title: 'W Bro', name: 'Kenny Knickers', attendance: 'attending', dining: 'dining', memberMenu: pick, dietary: 'No nuts', paymentMethod: 'bank-transfer', guests: [{ title: 'RW Bro', name: 'A Guest', menu: { starter: 'Soup', main: 'Fish' } }] };
  const send = (reply, code, id = 'ev_m', p = pass) => call('sendReply', { meetingId: id, reply, code }, p);
  // The pass opens the two member actions only, and is needed for both
  assert.equal((await send(mine, '', 'ev_m', '')).status, 401); for (const a of ['myReply', 'openReply']) assert.equal((await call(a, { meetingId: 'ev_m' })).status, 401);
  for (const a of ['getSite', 'getReplies', 'saveEvents', 'saveReply', 'deleteReply', 'clearReplies', 'savePlan', 'startUpload']) assert.equal((await call(a, { meetingId: 'ev_m' }, pass)).status, 401, a);
  // Checked against the menu
  assert.equal((await send({ ...mine, memberMenu: { starter: 'Soup', main: 'Lobster' } })).status, 400);
  assert.equal((await send({ ...mine, memberMenu: { main: 'Beef' } })).status, 400);
  assert.equal((await send({ ...mine, guests: [{ name: 'A Guest', menu: {} }] })).status, 400);
  assert.equal((await send({ ...mine, paymentMethod: '' })).status, 400);
  assert.equal((await send({ ...mine, guests: Array(7).fill(mine.guests[0]) })).status, 400);
  assert.equal((await send(mine, '', 'ev_none')).status, 422);
  const { reply, status } = await send(mine), { code } = reply; assert.equal(status, 200); assert.equal(reply.title, 'W Bro'); assert.equal(reply.guests[0].title, 'RW Bro'); assert.equal((await call('openReply', { meetingId: 'ev_m', name: 'W. Bro. Kenny Knickers', code: reply.code }, pass)).status, 200); assert.match(code, /^[B-Z2-9]{3}-[B-Z2-9]{3}$/);
  // Nobody can read, change or repeat somebody else's reply
  assert.equal((await send({ ...mine, name: ' kenny  KNICKERS' })).status, 409);
  assert.equal((await send({ ...mine, id: reply.id }, 'wrong')).status, 422); assert.equal((await send({ ...mine, id: reply.id })).status, 422);
  assert.equal((await call('myReply', { meetingId: 'ev_m', id: reply.id, code: 'wrong' }, pass)).reply, null);
  assert.equal((await call('myReply', { meetingId: 'ev_m', id: reply.id, code }, pass)).reply.dietary, 'No nuts');
  // On another device: name and code, however they are typed. Ten wrong codes pause it, even for the right one
  const open = (name, c) => call('openReply', { meetingId: 'ev_m', name, code: c }, pass);
  for (const [n, c] of [['Kenny Knickers', code], ['wbro kenny knickers', code.toLowerCase().replace('-', ' ')]]) assert.equal((await open(n, c)).reply.id, reply.id);
  assert.equal((await open('Somebody Else', code)).status, 422); assert.equal((await open('Kenny Knickers', '')).status, 422);
  for (let i = 0; i < 9; i++) assert.equal((await open('Kenny Knickers', 'BBB-BBB')).status, 422);
  assert.equal((await open('Kenny Knickers', code)).status, 429);
  const row = table.get(`MEETING#ev_m|REPLY#${reply.id}`); row.resetAt = 1;
  assert.equal((await open('Kenny Knickers', 'BBB-BBB')).status, 422); assert.equal(row.fails, 1);
  const again = await open('Kenny Knickers', code); assert.equal(again.status, 200); assert.ok(!('fails' in again.reply) && !('pk' in again.reply));
  const seen = (await call('getReplies', { meetingId: 'ev_m' }, t)).replies; assert.equal(seen.length, 1); assert.equal(seen[0].code, code); assert.ok(!('fails' in seen[0]));
  assert.ok(!live().includes('Kenny'));
  // Still theirs after the Secretary edits it
  await call('saveReply', { meetingId: 'ev_m', reply: { ...seen[0], dietary: 'No nuts or seeds' } }, t);
  const changed = await send({ ...mine, id: reply.id, attendance: 'not-attending', apologies: 'Away' }, code); assert.equal(changed.reply.code, code); assert.equal(changed.status, 200); assert.equal(changed.reply.id, reply.id); assert.equal(changed.reply.dietary, '');
  assert.equal((await call('getReplies', { meetingId: 'ev_m' }, t)).replies.length, 1);
  // A reply the Secretary added by hand has a code too, and can't be claimed without it
  const added = await call('saveReply', { meetingId: 'ev_m', reply: { name: 'By Phone', attendance: 'attending' } }, t);
  assert.equal((await send({ ...mine, id: added.reply.id, name: 'By Phone' }, '')).status, 422); assert.equal((await open('By Phone', added.reply.code)).status, 200);
  for (const booking of [{ ...ev.booking, open: false }, { ...ev.booking, closes: day(-2) }]) {
    site = await call('saveEvents', { version: site.version, events: [{ ...ev, booking }] }, t);
    assert.equal((await send({ ...mine, name: 'Late' })).status, 422);
  }
  await call('saveEvents', { version: site.version, events: [] }, t);
});
test('PDFs are checked, listed and deleted', async () => {
  const t = await signIn(), { version: v } = await call('getSite', {}, t), document = { title: 'Summons', kind: 'Summons', date: '2027-03-20' };
  const { id } = await call('startUpload', {}, t); const Key = `members/documents/${id}.pdf`;
  assert.equal((await call('finishUpload', { version: v, document: { ...document, id } }, t)).status, 400);
  files.set(Key, { body: Buffer.from('<html>'), type: 'application/pdf' });
  assert.equal((await call('finishUpload', { version: v, document: { ...document, id } }, t)).status, 400); assert.ok(!files.has(Key));
  files.set(Key, { body: Buffer.from('%PDF-1.7 x'), type: 'application/pdf' });
  const s = await call('finishUpload', { version: v, document: { ...document, id } }, t); assert.equal(s.documents[0].file, `documents/${id}.pdf`); assert.ok(live().includes(id));
  await call('deleteDocument', { version: s.version, id }, t); assert.ok(!files.has(Key)); assert.ok(!live().includes(id));
});
test('the real upload link has no empty-file checksum in it', async () => {
  Object.assign(process.env, { AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b' });
  const { PutObjectCommand } = await import('@aws-sdk/client-s3');
  const url = await realSign(realS3, new PutObjectCommand({ Bucket: 'b', Key: 'k.pdf', ContentType: 'application/pdf' }));
  assert.ok(url.startsWith('https://')); assert.ok(!/checksum/i.test(url), url);
});
