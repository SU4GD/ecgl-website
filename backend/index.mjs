/*
 * ECGL SECRETARY'S ADMIN: the part that runs on Amazon (AWS Lambda), not in the browser.
 * NEVER upload this folder to the website bucket. See README.md for what it needs.
 *
 * Serves the login screen, the Secretary's admin page, and the members' Meeting RSVP page (dining.html).
 * They all send one kind of request: a POST containing { action: '...', ... }.
 * What it keeps, and where:
 *   - DynamoDB table (private): the calendar, the document list, every reply, and the table plans.
 *   - Website bucket: the PDFs, and members/live/site-data.js, which the members'
 *     dashboard and calendar read. Replies are NEVER written to the website bucket.
 */
import crypto from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, DeleteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const env = (name) => process.env[name] || '';
const PASS_HOURS = { member: 12, admin: 4 };   // how long a sign-in lasts
const MOST_TRIES = { member: 20, admin: 10 };  // sign-in tries for one visitor in 15 minutes
const MAX_FAILS = 10;           // wrong booking codes for one reply allowed...
const LOCK_SECONDS = 15 * 60;   // ...before a 15 minute pause
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const TYPES = ['meeting', 'loi', 'gp', 'golf', 'social', 'other'];
const COURSES = ['starters', 'secondCourse', 'mains', 'desserts'];
const CHOICES = { starters: 'starter', secondCourse: 'secondCourse', mains: 'main', desserts: 'dessert' };
const TITLES = ['Bro', 'W Bro', 'VW Bro', 'RW Bro', 'MW Bro']; // the same list is in members/service.js
const MOST_GUESTS = 6;         // with one reply
const MOST_REPLIES = 300;       // for one meeting, as a safety stop

// Kept together so the tests can swap in pretend versions
export const services = {
  ddb: DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } }),
  // WHEN_REQUIRED: otherwise Amazon's kit adds a checksum of an empty file to upload links, and uploads fail
  s3: new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' }),
  sign: (s3, command) => getSignedUrl(s3, command, { expiresIn: 300 })
};
const db = (command) => services.ddb.send(command);
const TableName = () => env('TABLE');
const Bucket = () => env('WEBSITE_BUCKET');
const now = () => Math.floor(Date.now() / 1000);

class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/* ---------- Tidying what comes in ---------- */
const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) &&
  new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const isId = (value) => typeof value === 'string' && /^[a-z0-9_-]{3,60}$/i.test(value);
const newId = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
const list = (value) => (Array.isArray(value) ? value : []);

function cleanEvent(e) {
  if (!isId(e?.id)) throw new Problem(400, 'An event is missing its reference.');
  if (!isDate(e.date)) throw new Problem(400, 'Every event needs a proper date.');
  if (!text(e.title)) throw new Problem(400, 'Every event needs a title.');
  const out = {
    id: e.id, date: e.date, title: text(e.title), type: TYPES.includes(e.type) ? e.type : 'other',
    time: text(e.time, 20), location: text(e.location, 300), description: text(e.description, 1000)
  };
  if (out.type === 'meeting' && e.booking) {
    const cost = Number(e.booking.cost);
    out.booking = {
      open: e.booking.open === true,
      closes: isDate(e.booking.closes) ? e.booking.closes : '',
      cost: Number.isFinite(cost) && cost >= 0 && cost < 10000 ? Math.round(cost * 100) / 100 : 0,
      payment: text(e.booking.payment, 500), // bank details, shown to members paying by transfer
      menu: Object.fromEntries(COURSES.map((course) => [course,
        list(e.booking.menu?.[course]).slice(0, 20)
          .map((dish) => ({ name: text(dish?.name, 120), description: text(dish?.description, 300) }))
          .filter((dish) => dish.name)]))
    };
  }
  return out;
}

function cleanMenu(menu) {
  return { starter: text(menu?.starter, 120), secondCourse: text(menu?.secondCourse, 120), main: text(menu?.main, 120), dessert: text(menu?.dessert, 120) };
}

// The same shape as a Janus booking, so the members' RSVP form can feed the same list
function cleanReply(r) {
  if (!text(r?.name)) throw new Problem(400, 'Please enter a name.');
  const attending = r.attendance === 'attending';
  const dining = attending && r.dining === 'dining';
  return {
    id: isId(r.id) ? r.id : newId('r'),
    title: TITLES.includes(r.title) ? r.title : '',
    name: text(r.name, 120),
    attendance: attending ? 'attending' : 'not-attending',
    dining: dining ? 'dining' : 'not-dining',
    apologies: attending ? '' : text(r.apologies, 500),
    memberMenu: dining ? cleanMenu(r.memberMenu) : null,
    dietary: dining ? text(r.dietary, 300) : '',
    paymentMethod: dining && ['bank-transfer', 'pay-on-day'].includes(r.paymentMethod) ? r.paymentMethod : '',
    guests: dining ? list(r.guests).slice(0, MOST_GUESTS).map((g) => {
      if (!text(g?.name)) throw new Problem(400, 'Every guest needs a name.');
      return { id: isId(g.id) ? g.id : newId('g'), title: TITLES.includes(g.title) ? g.title : '', name: text(g.name, 120), menu: cleanMenu(g.menu), dietary: text(g.dietary, 300) };
    }) : []
  };
}

/* ---------- Signing in ---------- */
/*
 * Everybody signs in on members/login.html: members with the shared login, the Secretary with their own.
 * Signing in gives the browser a pass, kept in a cookie that code on the page can't read:
 *     role.expires.fingerprint.signature
 * front-door.js checks the signature before sending any members' page. This file checks it again,
 * and the fingerprint too, so changing a password ends the passes that were given out with the old one.
 */
const sha = (value) => crypto.createHash('sha256').update(String(value)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const signature = (words) => crypto.createHmac('sha256', env('SESSION_SECRET')).update(words).digest('base64url');
const fingerprint = (role) => signature(`password|${role}|${env(`${role.toUpperCase()}_PASSWORD`)}`).slice(0, 16);
const cookie = (value, more = '') => `__Host-ecgl=${value}; Path=/; Secure; HttpOnly; SameSite=Lax${more}`;

function makePass(role) {
  const words = `${role}.${now() + PASS_HOURS[role] * 3600}.${fingerprint(role)}`;
  return `${words}.${signature(words)}`;
}

function roleOf(event) {
  const pass = (event.cookies || []).find((c) => c.startsWith('__Host-ecgl='))?.slice('__Host-ecgl='.length) || '';
  const [role, expires, print, given] = pass.split('.');
  const good = given && Object.hasOwn(PASS_HOURS, role) && same(given, signature(`${role}.${expires}.${print}`)) &&
    Number(expires) > now() && same(print, fingerprint(role));
  return good ? role : '';
}

// front-door.js signs the visitor's address. Without that, the request did not come through the website
function visitorOf(event) {
  const [ip, given] = String(event.headers?.['x-ecgl-visitor'] || '').split('|');
  if (!ip || !given || !same(given, signature(`visitor|${ip}`))) throw new Problem(400, 'Please use the website.');
  // One home or phone can use many of the newer, longer addresses, but they all start the same way
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}

const sameLogin = (a, b) => same(String(a).trim().toLowerCase(), b.toLowerCase());

// The box on the admin page sends a password only. The login screen sends a username too
async function signIn({ username, password, admin }, visitor) {
  const role = sameLogin(username ?? '', env('ADMIN_USERNAME')) || (admin === true && username === undefined) ? 'admin' : 'member';
  // Tries are counted before the password is checked, for each visitor and login separately,
  // so one person guessing can't lock everybody else out. The visitor's address itself is not kept
  const period = Math.floor(now() / LOCK_SECONDS);
  const Key = { pk: 'LOGIN', sk: `${role}#${signature(`tries|${visitor}`).slice(0, 22)}#${period}` };
  const { Attributes } = await db(new UpdateCommand({
    TableName: TableName(), Key, UpdateExpression: 'SET expires = :e ADD tries :one',
    ExpressionAttributeValues: { ':e': (period + 2) * LOCK_SECONDS, ':one': 1 }, ReturnValues: 'ALL_NEW'
  }));
  if (Attributes.tries > MOST_TRIES[role]) throw new Problem(429, 'Too many wrong tries. Please wait 15 minutes and try again.');
  const right = role === 'admin' ? same(password ?? '', env('ADMIN_PASSWORD'))
    : sameLogin(username ?? '', env('MEMBER_USERNAME')) && same(password ?? '', env('MEMBER_PASSWORD'));
  if (!right || (admin === true && role !== 'admin')) throw new Problem(403, 'That username or password isn\'t right. Please try again.');
  await db(new DeleteCommand({ TableName: TableName(), Key }));
  return role;
}

/* ---------- The calendar and document list ---------- */
async function getSite() {
  const { Item } = await db(new GetCommand({ TableName: TableName(), Key: { pk: 'SITE', sk: 'SITE' }, ConsistentRead: true }));
  return { version: Item?.version || 0, events: Item?.events || [], documents: Item?.documents || [] };
}

// "version" stops two open windows from silently overwriting each other's changes
async function putSite(site, version) {
  const next = { version: version + 1, events: site.events, documents: site.documents };
  try {
    await db(new PutCommand({
      TableName: TableName(),
      Item: { pk: 'SITE', sk: 'SITE', ...next, updatedAt: new Date().toISOString() },
      ConditionExpression: version === 0 ? 'attribute_not_exists(pk)' : 'version = :v',
      ...(version === 0 ? {} : { ExpressionAttributeValues: { ':v': version } })
    }));
  } catch (err) {
    if (err.name === 'ConditionalCheckFailedException') {
      throw new Problem(409, 'Something was changed in another window. Reload the page to see the latest, then make your change again.');
    }
    throw err;
  }
  await publish(next);
  return next;
}

export function siteFile(site) {
  return '/* Written by the Secretary\'s admin page. Do not edit by hand: it is replaced at every save. */\n' +
    `window.ECGL_EVENTS = ${JSON.stringify(site.events)};\nwindow.ECGL_DOCUMENTS = ${JSON.stringify(site.documents)};\n`;
}

async function publish(site) {
  try {
    await services.s3.send(new PutObjectCommand({
      Bucket: Bucket(), Key: 'members/live/site-data.js', Body: siteFile(site),
      ContentType: 'text/javascript; charset=utf-8', CacheControl: 'no-cache'
    }));
  } catch (err) {
    console.error('PUBLISH FAILED', err);
    throw new Problem(502, 'Your change was saved, but the members\' pages could not be updated. Reload this page and press Save again.');
  }
}

async function saveEvents({ version, events }) {
  const site = await getSite();
  if (site.version !== version) throw new Problem(409, 'Something was changed in another window. Reload the page to see the latest, then make your change again.');
  if (list(events).length > 500) throw new Problem(400, 'There are too many events.');
  const cleaned = list(events).map(cleanEvent);
  if (new Set(cleaned.map((e) => e.id)).size !== cleaned.length) throw new Problem(400, 'Two events share a reference.');
  const saved = await putSite({ events: cleaned, documents: site.documents }, version);
  // Replies to a deleted meeting go too: no reason to keep people's details
  for (const old of site.events) if (!cleaned.some((e) => e.id === old.id)) await clearReplies({ meetingId: old.id });
  return saved;
}

/* ---------- Documents ---------- */
const documentKey = (id) => `members/documents/${id}.pdf`;

async function startUpload() {
  const id = newId('doc');
  const uploadUrl = await services.sign(services.s3, new PutObjectCommand({ Bucket: Bucket(), Key: documentKey(id), ContentType: 'application/pdf' }));
  return { id, uploadUrl };
}

async function finishUpload({ version, document }) {
  if (!/^doc_[0-9a-f]{16}$/.test(document?.id || '')) throw new Problem(400, 'That document reference is not right.');
  if (!text(document.title) || !isDate(document.date)) throw new Problem(400, 'A document needs a title and a date.');
  const Key = documentKey(document.id);
  let file;
  try {
    file = await services.s3.send(new GetObjectCommand({ Bucket: Bucket(), Key, Range: 'bytes=0-4' }));
  } catch (err) { throw new Problem(400, 'The file did not arrive. Please try the upload again.'); }
  const size = Number((file.ContentRange || '').split('/')[1] || 0);
  const start = Buffer.from(await file.Body.transformToByteArray()).toString('latin1');
  if (start !== '%PDF-' || size > MAX_PDF_BYTES || file.ContentType !== 'application/pdf') {
    await services.s3.send(new DeleteObjectCommand({ Bucket: Bucket(), Key }));
    throw new Problem(400, 'That file is not a PDF, or it is larger than 25 MB.');
  }
  const site = await getSite();
  if (site.documents.some((d) => d.id === document.id)) return site;
  const entry = { id: document.id, title: text(document.title), kind: text(document.kind, 40), date: document.date, description: text(document.description, 500), file: `documents/${document.id}.pdf` };
  return putSite({ events: site.events, documents: [...site.documents, entry] }, version);
}

async function deleteDocument({ version, id }) {
  const site = await getSite();
  const entry = site.documents.find((d) => d.id === id);
  if (!entry) return site;
  const saved = await putSite({ events: site.events, documents: site.documents.filter((d) => d.id !== id) }, version);
  await services.s3.send(new DeleteObjectCommand({ Bucket: Bucket(), Key: documentKey(id) }));
  return saved;
}

/* ---------- Replies ---------- */
const replyKey = (meetingId, id) => ({ pk: `MEETING#${meetingId}`, sk: `REPLY#${id}` });
function needMeeting(meetingId) { if (!isId(meetingId)) throw new Problem(400, 'Please choose a meeting.'); }

async function readReplies(meetingId) {
  needMeeting(meetingId);
  const replies = [];
  let ExclusiveStartKey;
  do {
    const page = await db(new QueryCommand({ TableName: TableName(), KeyConditionExpression: 'pk = :pk AND begins_with(sk, :sk)', ExpressionAttributeValues: { ':pk': `MEETING#${meetingId}`, ':sk': 'REPLY#' }, ExclusiveStartKey }));
    replies.push(...(page.Items || []).map(({ pk, sk, ...reply }) => reply));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return replies;
}
const tidyReply = ({ pk, sk, fails, resetAt, ...reply }) => reply;

async function getReplies({ meetingId }) {
  const replies = await readReplies(meetingId);
  const saved = await db(new GetCommand({ TableName: TableName(), Key: planKey(meetingId) }));
  return { replies: replies.map(tidyReply), plan: saved.Item?.plan || null };
}
async function findReply(meetingId, id) {
  return isId(id) ? (await db(new GetCommand({ TableName: TableName(), Key: replyKey(meetingId, id), ConsistentRead: true }))).Item : undefined;
}

async function saveReply({ meetingId, reply }) {
  needMeeting(meetingId);
  const site = await getSite();
  if (!site.events.some((e) => e.id === meetingId && e.type === 'meeting')) throw new Problem(404, 'That meeting is no longer in the calendar.');
  const saved = { ...cleanReply(reply), updatedAt: new Date().toISOString() };
  // The booking code never changes, so it still works after the Secretary has edited the reply
  saved.code = (await findReply(meetingId, saved.id))?.code || newCode();
  await db(new PutCommand({ TableName: TableName(), Item: { ...replyKey(meetingId, saved.id), ...saved } }));
  return { reply: saved };
}

/* ---------- Replies sent by members ---------- */
const londonToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const sameName = (a, b) => { const tidy = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return tidy(a) === tidy(b); };
// Booking codes look like K7M-4PX. No vowels, and nothing easily misread, such as 0 and O or 1 and L.
const LETTERS = 'BCDFGHJKMNPQRSTVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('').replace(/^.../, '$&-');
const plainCode = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const codeFits = (item, code) => Boolean(item?.code) && crypto.timingSafeEqual(sha(plainCode(item.code)), sha(plainCode(code)));

function checkMenu(menu, onOffer, who) {
  for (const course of COURSES) {
    const names = list(onOffer?.[course]).map((dish) => dish.name), pick = menu[CHOICES[course]];
    if (pick ? !names.includes(pick) : names.length && course !== 'secondCourse') throw new Problem(400, `Please choose from the menu for ${who}. If you can't see the right dishes, reload the page.`);
  }
}

// Changing a reply needs its booking code. Without it, a reply can't be read or changed.
async function sendReply({ meetingId, reply, code }) {
  needMeeting(meetingId);
  const event = (await getSite()).events.find((e) => e.id === meetingId), today = londonToday(), closes = event?.booking?.closes;
  if (event?.type !== 'meeting' || !event.booking?.open || event.date < today || (closes && closes < today)) throw new Problem(403, 'Replies for this meeting are closed. Please contact the Secretary.');
  if (list(reply?.guests).length > MOST_GUESTS) throw new Problem(400, `You can add up to ${MOST_GUESTS} guests here. For more, please contact the Secretary.`);
  const saved = { ...cleanReply(reply), updatedAt: new Date().toISOString() };
  if (saved.dining === 'dining') {
    checkMenu(saved.memberMenu, event.booking.menu, saved.name);
    for (const guest of saved.guests) checkMenu(guest.menu, event.booking.menu, guest.name);
    if (!saved.paymentMethod && event.booking.cost) throw new Problem(400, 'Please choose how you will pay.');
  }
  const replies = await readReplies(meetingId);
  if (reply.id) {
    const old = replies.find((r) => r.id === reply.id);
    if (!codeFits(old, code)) throw new Problem(404, 'That reply can no longer be changed here. Please contact the Secretary.');
    saved.code = old.code;
  } else {
    saved.id = newId('r');
    saved.code = newCode();
    if (replies.length >= MOST_REPLIES) throw new Problem(429, 'No more replies can be taken online. Please contact the Secretary.');
  }
  if (replies.some((r) => r.id !== saved.id && sameName(r.name, saved.name))) throw new Problem(409, `There is already a reply from ${saved.name}. To change it, use its booking code, or contact the Secretary.`);
  await db(new PutCommand({ TableName: TableName(), Item: { ...replyKey(meetingId, saved.id), ...saved } }));
  return { reply: saved };
}

// For the device a reply was sent from, which remembers the reply's long reference as well as its code
async function myReply({ meetingId, id, code }) {
  needMeeting(meetingId);
  const item = await findReply(meetingId, id);
  return { reply: codeFits(item, code) ? tidyReply(item) : null };
}

// For any other device: the member types their name and booking code
async function openReply({ meetingId, name, code }) {
  needMeeting(meetingId);
  const typed = text(name).replace(/^((v|r|m)?\.?\s*w\.?\s*b(ro)?|bro)[.\s]+/i, '');
  const found = (await readReplies(meetingId)).filter((r) => sameName(r.name, typed) || sameName(r.name, name));
  if (found.some((r) => r.fails >= MAX_FAILS && r.resetAt > now())) throw new Problem(429, 'Too many tries. Please wait 15 minutes, or contact the Secretary.');
  const mine = found.find((r) => codeFits(r, code));
  if (mine) return { reply: tidyReply(mine) };
  for (const r of found) {
    const carryOn = r.resetAt > now();
    await db(new UpdateCommand({
      TableName: TableName(), Key: replyKey(meetingId, r.id), ConditionExpression: 'attribute_exists(pk)',
      UpdateExpression: carryOn ? 'SET resetAt = :r ADD fails :one' : 'SET resetAt = :r, fails = :one',
      ExpressionAttributeValues: { ':r': now() + LOCK_SECONDS, ':one': 1 }
    }));
  }
  throw new Problem(404, 'We can’t find a reply with that name and code. Please check both, or contact the Secretary.');
}

async function deleteReply({ meetingId, id }) {
  needMeeting(meetingId);
  if (!isId(id)) throw new Problem(400, 'Please choose a reply.');
  await db(new DeleteCommand({ TableName: TableName(), Key: replyKey(meetingId, id) }));
  return {};
}

/* ---------- Table plan for the festive board ---------- */
const planKey = (meetingId) => ({ pk: `MEETING#${meetingId}`, sk: 'PLAN' });
const isPerson = (who) => typeof who === 'string' && /^[a-z0-9_-]{3,60}(:[a-z0-9_-]{1,60})?$/i.test(who);
const whole = (value, low, high) => Math.min(high, Math.max(low, Math.round(Number(value)) || low));

// Holds references to replies, not names, so a corrected name shows on the plan straight away
async function savePlan({ meetingId, plan }) {
  needMeeting(meetingId);
  const site = await getSite();
  if (!site.events.some((e) => e.id === meetingId && e.type === 'meeting')) throw new Problem(404, 'That meeting is no longer in the calendar.');
  const seats = Object.entries(plan?.seats || {}).slice(0, 700)
    .filter(([seat, who]) => /^(T\d{1,2}|S\d{1,2}[LR]\d{1,2}|S\d{1,2}F)$/.test(seat) && isPerson(who));
  const saved = {
    top: whole(plan?.top, 3, 25), longest: whole(plan?.longest, 1, 30), spare: whole(plan?.spare, 0, 50),
    sprigs: whole(plan?.sprigs, 2, 10), side: whole(plan?.side, 1, 30),
    officers: Object.fromEntries(['tyler', 'master', 'ipm', 'sw', 'jw'].map((role) => [role, isPerson(plan?.officers?.[role]) ? plan.officers[role] : ''])),
    seats: Object.fromEntries(seats)
  };
  await db(new PutCommand({ TableName: TableName(), Item: { ...planKey(meetingId), plan: saved } }));
  return { plan: saved };
}

async function clearReplies({ meetingId }) {
  const replies = await readReplies(meetingId);
  for (const reply of replies) await db(new DeleteCommand({ TableName: TableName(), Key: replyKey(meetingId, reply.id) }));
  await db(new DeleteCommand({ TableName: TableName(), Key: planKey(meetingId) }));
  return { deleted: replies.length };
}

/* ---------- Front door ---------- */
const actions = { getSite, saveEvents, startUpload, finishUpload, deleteDocument, getReplies, saveReply, deleteReply, savePlan, clearReplies };
const memberActions = { sendReply, myReply, openReply };

function respond(statusCode, body, cookies = []) {
  return {
    // CloudFront swaps any 403 or 404 for the page-not-found page, which would lose our message
    statusCode: statusCode === 403 || statusCode === 404 ? 422 : statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    cookies,
    body: JSON.stringify(body)
  };
}

// Refuse to run half set up: an empty password must never let anyone in
const ready = () => env('ADMIN_PASSWORD').length >= 12 && env('MEMBER_PASSWORD').length >= 8 && env('SESSION_SECRET').length >= 32 &&
  env('ADMIN_USERNAME') && env('MEMBER_USERNAME') && env('TABLE') && env('WEBSITE_BUCKET') &&
  env('ADMIN_PASSWORD') !== env('MEMBER_PASSWORD') && !sameLogin(env('ADMIN_USERNAME'), env('MEMBER_USERNAME'));

export const handler = async (event) => {
  try {
    if (!ready()) {
      console.error('SETTINGS MISSING OR TOO SHORT: see the table in README.md');
      throw new Problem(500, 'The members\' area has not been fully set up yet.');
    }
    const visitor = visitorOf(event);
    // Only our own pages can send JSON here, so another website can't act for somebody who is signed in
    if (event.requestContext?.http?.method !== 'POST' || !/^application\/json/i.test(event.headers?.['content-type'] || '')) throw new Problem(405, 'Not available.');
    let body;
    try {
      body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body);
    } catch (err) { throw new Problem(400, 'That request could not be read.'); }
    if (body?.action === 'signIn') {
      const role = await signIn(body, visitor);
      return respond(200, { role }, [cookie(makePass(role))]);
    }
    if (body?.action === 'signOut') return respond(200, {}, [cookie('', '; Max-Age=0')]);
    const role = roleOf(event), forMembers = Object.hasOwn(memberActions, body?.action);
    if (role !== 'admin' && !(role === 'member' && forMembers)) throw new Problem(401, 'Please sign in again.');
    if (forMembers) return respond(200, await memberActions[body.action](body));
    if (!Object.hasOwn(actions, body?.action)) throw new Problem(400, 'Unknown request.');
    return respond(200, await actions[body.action](body));
  } catch (err) {
    if (err instanceof Problem) return respond(err.status, { error: err.message });
    console.error('UNEXPECTED', err);
    return respond(500, { error: 'Something went wrong. Please try again in a minute.' });
  }
};
