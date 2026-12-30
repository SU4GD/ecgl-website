import test from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env, { AWS_REGION: 'eu-west-2', ADMIN_PASSWORD: 'correct-horse-battery', SESSION_SECRET: 'x'.repeat(40), TABLE: 't', WEBSITE_BUCKET: 'b', SITE_ORIGIN: 'https://site.example' });
const { handler, services } = await import('./index.mjs');
const realSign = services.sign, realS3 = services.s3;
const { install, table, files } = await import('./fake-services.mjs');
install();

async function call(action, details = {}, token = '') {
  const r = await handler({ requestContext: { http: { method: 'POST' } }, headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...details }) });
  return { status: r.statusCode, ...JSON.parse(r.body) };
}
const signIn = async () => (await call('signIn', { password: 'correct-horse-battery' })).token;
const meeting = { id: 'ev_1', date: '2027-04-07', title: 'Installation', type: 'meeting', time: '5:00 PM', booking: { open: true, closes: '2027-03-30', cost: 35, menu: { mains: [{ name: 'Beef' }, { name: ' ' }] } } };
const live = () => files.get('members/live/site-data.js').body.toString();

test('nothing works without signing in, or with a tampered or old pass', async () => {
  for (const a of ['getSite', 'saveEvents', 'startUpload', 'finishUpload', 'deleteDocument', 'getReplies', 'saveReply', 'deleteReply', 'savePlan', 'clearReplies']) assert.equal((await call(a)).status, 401, a);
  const t = await signIn(), [r, e, s] = t.split('.');
  assert.equal((await call('getSite', {}, t)).status, 200);
  assert.equal((await call('getSite', {}, `${r}.${Number(e) + 1}.${s}`)).status, 401);
  assert.equal((await call('getSite', {}, 'admin.1.' + s)).status, 401);
  process.env.ADMIN_PASSWORD = 'a-new-password-here'; assert.equal((await call('getSite', {}, t)).status, 401); process.env.ADMIN_PASSWORD = 'correct-horse-battery';
  assert.equal((await call('constructor', {}, t)).status, 400);
});
test('an unset password lets nobody in', async () => {
  process.env.ADMIN_PASSWORD = ''; assert.equal((await call('signIn', { password: '' })).status, 500); process.env.ADMIN_PASSWORD = 'correct-horse-battery';
});
test('ten wrong passwords pause sign-in, even for the right one', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await call('signIn', { password: 'no' })).status, 403);
  assert.equal((await call('signIn', { password: 'correct-horse-battery' })).status, 429);
  table.get('LOGIN|LOGIN').resetAt = 1; assert.ok(await signIn());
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
  assert.equal((await call('saveReply', { meetingId: 'ev_nope', reply: { name: 'X' } }, t)).status, 404);
  // Table plan: kept, tidied, never shown to members, and not mistaken for a reply
  const { plan } = await call('savePlan', { meetingId: 'ev_1', plan: { top: 9, longest: 12, spare: 0, sprigs: 1, side: 4, officers: { sw: reply.id, jw: '<b>' }, seats: { T5: reply.id, S1L1: `${reply.id}:${reply.guests[0].id}`, 'bad seat': 'x', T6: '<b>' } } }, t);
  assert.equal(plan.sprigs, 2); assert.deepEqual(plan.officers, { tyler: '', master: '', ipm: '', sw: reply.id, jw: '' }); assert.deepEqual(Object.keys(plan.seats), ['T5', 'S1L1']);
  const both = await call('getReplies', { meetingId: 'ev_1' }, t); assert.equal(both.replies.length, 1); assert.deepEqual(both.plan, plan);
  const s = await call('saveEvents', { version: 1, events: [] }, t); assert.equal((await call('getReplies', { meetingId: 'ev_1' }, t)).plan, null); assert.equal(s.version, 2); assert.ok(!live().includes('Private Person'));
  assert.equal((await call('getReplies', { meetingId: 'ev_1' }, t)).replies.length, 0);
});
test('PDFs are checked, listed and deleted', async () => {
  const t = await signIn(), document = { title: 'Summons', kind: 'Summons', date: '2027-03-20' };
  const { id } = await call('startUpload', {}, t); const Key = `members/documents/${id}.pdf`;
  assert.equal((await call('finishUpload', { version: 2, document: { ...document, id } }, t)).status, 400);
  files.set(Key, { body: Buffer.from('<html>'), type: 'application/pdf' });
  assert.equal((await call('finishUpload', { version: 2, document: { ...document, id } }, t)).status, 400); assert.ok(!files.has(Key));
  files.set(Key, { body: Buffer.from('%PDF-1.7 x'), type: 'application/pdf' });
  const s = await call('finishUpload', { version: 2, document: { ...document, id } }, t); assert.equal(s.documents[0].file, `documents/${id}.pdf`); assert.ok(live().includes(id));
  await call('deleteDocument', { version: s.version, id }, t); assert.ok(!files.has(Key)); assert.ok(!live().includes(id));
});
test('the real upload link has no empty-file checksum in it', async () => {
  Object.assign(process.env, { AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b' });
  const { PutObjectCommand } = await import('@aws-sdk/client-s3');
  const url = await realSign(realS3, new PutObjectCommand({ Bucket: 'b', Key: 'k.pdf', ContentType: 'application/pdf' }));
  assert.ok(url.startsWith('https://')); assert.ok(!/checksum/i.test(url), url);
});
