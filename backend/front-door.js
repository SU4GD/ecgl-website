/*
 * ECGL FRONT DOOR: a CloudFront Function (runtime cloudfront-js-2.0, event type "viewer request").
 * It runs before every page is sent, and decides who may see it. Setup steps: README.md.
 *   - Everything in /members/ needs a pass, which the login screen (members/login.html) gives out.
 *   - The Secretary's admin page needs an admin pass.
 *   - /api goes to the Lambda function, with the visitor's address signed so it can't be faked.
 * SESSION_SECRET must match the Lambda setting of the same name. Paste the real one in on Amazon only:
 * NEVER save it in this repository, which is public. Until it is filled in, nobody gets in.
 */
var crypto = require('crypto');
var SESSION_SECRET = 'PASTE-THE-SECRET-HERE';

// Open without signing in: the login screen, and the golf reports the public pages show
var OPEN = ['/members/login.html', '/members/gate.js', '/members/golf.js'];
var OPEN_FOLDER = '/members/images/golf/';
var ADMIN_ONLY = ['/members/secretary.html', '/members/secretary.js'];

function sign(words) { return crypto.createHmac('sha256', SESSION_SECRET).update(words).digest('base64url'); }
function same(a, b) {
  if (a.length !== b.length) return false;
  var different = 0;
  for (var i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}
function answer(code, words, headers) {
  return { statusCode: code, statusDescription: words, headers: Object.assign({ 'cache-control': { value: 'no-store' } }, headers) };
}

// The pass reads role.expires.fingerprint.signature (made in index.mjs)
function roleOf(request) {
  var cookie = request.cookies['__Host-ecgl'], parts = cookie ? cookie.value.split('.') : [];
  if (parts.length !== 4 || !same(parts[3], sign(parts.slice(0, 3).join('.')))) return '';
  return Number(parts[1]) > Date.now() / 1000 ? parts[0] : '';
}

function handler(event) {
  var request = event.request, path;
  if (SESSION_SECRET.length < 32) return answer(503, 'Not set up yet');

  if (request.uri === '/api') {
    var ip = event.viewer.ip;
    request.headers['x-ecgl-visitor'] = { value: ip + '|' + sign('visitor|' + ip) };
    return request;
  }

  // Judge the address the way the storage will read it, so /%6dembers/ can't slip past
  try { path = decodeURIComponent(request.uri); } catch (e) { return answer(400, 'Bad request'); }
  if (/\.\.|\/\/|\\|[\x00-\x1f]/.test(path)) return answer(400, 'Bad request');
  if (path === '/members') return answer(302, 'Found', { location: { value: '/members/' } });
  if (path.slice(-1) === '/') { path += 'index.html'; request.uri += 'index.html'; }

  if (path.toLowerCase().indexOf('members') === -1 || OPEN.indexOf(path) !== -1 || path.indexOf(OPEN_FOLDER) === 0) return request;
  var role = roleOf(request);
  if (role === 'admin' || (role === 'member' && ADMIN_ONLY.indexOf(path) === -1)) return request;
  if (!/\.(html|pdf)$/.test(path)) return answer(401, 'Please sign in');
  return answer(302, 'Found', { location: { value: '/members/login.html?next=' + encodeURIComponent(path.replace('/members/', '')) } });
}
