/*
 * ECGL SECRETARY'S ADMIN: the part that runs on Amazon (AWS Lambda), not in the browser.
 * NEVER upload this folder to the website bucket. See README.md for what it needs.
 *
 * Serves two pages: the Secretary's admin page, and the members' Meeting RSVP page (dining.html).
 * Both send one kind of request: a POST containing { action: '...', ... }.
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
const TOKEN_HOURS = 4;
const MAX_FAILS = 10;           // wrong passwords (or booking codes for one reply) allowed...
const LOCK_SECONDS = 15 * 60;   // ...before a 15 minute pause
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const TYPES = ['meeting', 'loi', 'gp', 'golf', 'social', 'other'];
const COURSES = ['starters', 'secondCourse', 'mains', 'desserts'];
const CHOICES = { starters: 'starter', secondCourse: 'secondCourse', mains: 'main', desserts: 'dessert' };
const TITLES = ['Bro', 'WB', 'VWB', 'RWB'];
const MOST_GUESTS = 10;         // with one reply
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
      return { id: isId(g.id) ? g.id : newId('g'), name: text(g.name, 120), menu: cleanMenu(g.menu), dietary: text(g.dietary, 300) };
    }) : []
  };
}

/* ---------- Signing in ---------- */
const sha = (value) => crypto.createHash('sha256').update(String(value)).digest();
// Built from both settings, so changing the password signs everybody out
const signingKey = () => sha(`${env('SESSION_SECRET')}|${env('ADMIN_PASSWORD')}`);
const signature = (body) => crypto.createHmac('sha256', signingKey()).update(body).digest('base64url');

function makeToken() {
  const expires = now() + TOKEN_HOURS * 3600;
  const body = `admin.${expires}`;
  return { token: `${body}.${signature(body)}`, expires };
}

function requireSignIn(event) {
  const token = (event.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  const [role, expires, given] = token.split('.');
  const good = given && role === 'admin' && Number(expires) > now() &&
    crypto.timingSafeEqual(sha(given), sha(signature(`${role}.${expires}`)));
  if (!good) throw new Problem(401, 'Please sign in again.');
}

/*
 * The members' pass. It is written into members/live/site-data.js, which sits behind the
 * members' password, so anybody who can open the RSVP page already has it: no second sign-in.
 * All it allows is sending a reply, and opening or changing a reply with its booking code.
 */
export const memberPass = () => `member.${crypto.createHmac('sha256', sha(`member|${env('SESSION_SECRET')}`)).update('member').digest('base64url')}`;
function requireMember(event) {
  const pass = (event.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  if (!crypto.timingSafeEqual(sha(pass), sha(memberPass()))) throw new Problem(401, 'Please reload the page and try again.');
}

async function signIn({ password }) {
  const Key = { pk: 'LOGIN', sk: 'LOGIN' };
  const record = (await db(new GetCommand({ TableName: TableName(), Key, ConsistentRead: true }))).Item;
  const recent = record && record.resetAt > now() ? record.fails : 0;
  if (recent >= MAX_FAILS) throw new Problem(429, 'Too many wrong passwords. Please wait 15 minutes and try again.');
  if (!crypto.timingSafeEqual(sha(password ?? ''), sha(env('ADMIN_PASSWORD')))) {
    const resetAt = now() + LOCK_SECONDS;
    await db(recent
      ? new UpdateCommand({ TableName: TableName(), Key, UpdateExpression: 'SET resetAt = :r ADD fails :one', ExpressionAttributeValues: { ':r': resetAt, ':one': 1 } })
      : new PutCommand({ TableName: TableName(), Item: { ...Key, fails: 1, resetAt } }));
    throw new Problem(403, 'That password is not right.');
  }
  if (record) await db(new DeleteCommand({ TableName: TableName(), Key }));
  return makeToken();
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
      Bucket: Bucket(), Key: 'members/live/site-data.js', Body: `${siteFile(site)}window.ECGL_MEMBER_PASS = ${JSON.stringify(memberPass())};\n`,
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
  const typed = text(name).replace(/^(bro|wb|vwb|rwb)[.\s]+/i, '');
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

function respond(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': env('SITE_ORIGIN'),
      'Access-Control-Allow-Headers': 'content-type,authorization',
      'Access-Control-Allow-Methods': 'POST'
    },
    body: body ? JSON.stringify(body) : ''
  };
}

export const handler = async (event) => {
  try {
    const method = event.requestContext?.http?.method;
    if (method === 'OPTIONS') return respond(204);
    if (method !== 'POST') throw new Problem(405, 'Not available.');
    // Refuse to run half set up: an empty password must never let anyone in
    if (env('ADMIN_PASSWORD').length < 12 || env('SESSION_SECRET').length < 32 || !env('TABLE') || !env('WEBSITE_BUCKET')) {
      console.error('SETTINGS MISSING: check ADMIN_PASSWORD (12+ characters), SESSION_SECRET (32+), TABLE and WEBSITE_BUCKET');
      throw new Problem(500, 'The admin service has not been fully set up yet.');
    }
    let body;
    try {
      body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body);
    } catch (err) { throw new Problem(400, 'That request could not be read.'); }
    if (body?.action === 'signIn') return respond(200, await signIn(body));
    if (Object.hasOwn(memberActions, body?.action)) {
      requireMember(event);
      return respond(200, await memberActions[body.action](body));
    }
    requireSignIn(event);
    if (!Object.hasOwn(actions, body?.action)) throw new Problem(400, 'Unknown request.');
    return respond(200, await actions[body.action](body));
  } catch (err) {
    if (err instanceof Problem) return respond(err.status, { error: err.message });
    console.error('UNEXPECTED', err);
    return respond(500, { error: 'Something went wrong. Please try again in a minute.' });
  }
};
