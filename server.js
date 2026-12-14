'use strict';
// Play Store style app store: no npm packages needed. Run: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUB = path.join(__dirname, 'public');
const UPL = path.join(DATA, 'uploads');
const MAX_APK = (+process.env.MAX_APK_MB || 300) * 1048576;
const MAX_LOGO = 5 * 1048576, MAX_IMG = 8 * 1048576, MAX_VID = (+process.env.MAX_VIDEO_MB || 150) * 1048576;
process.on('uncaughtException', e => console.error('uncaught:', e));
let DATA_OK = true;
try { fs.mkdirSync(UPL, { recursive: true }); fs.accessSync(DATA, fs.constants.W_OK); }
catch (e) { DATA_OK = false; console.error('WARNING: cannot write to ' + DATA + ' (' + e.message + '). Accounts will be kept in memory only. Set DATA_DIR to a writable folder.'); }

const DBF = path.join(DATA, 'db.json');
let db = { users: [], apps: [], sessions: {} };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DBF, 'utf8'))); } catch (e) {}
const save = () => {
  if (!DATA_OK) return false;
  try { const t = DBF + '.tmp'; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, DBF); return true; }
  catch (e) { console.error('save failed:', e.message); return false; }
};
// drop half-finished uploads from an earlier run
db.apps = db.apps.filter(a => a.logo && a.apk);
const recheck = a => { a.apkBad = fs.existsSync(path.join(UPL, path.basename(a.apk))) ? (checkApk(path.join(UPL, path.basename(a.apk))) || '') : 'APK file is missing on the server.'; };

db.apps.forEach(a => { a.shots = a.shots || []; a.reviews = a.reviews || []; a.tags = a.tags || []; a.version = a.version || 1; a.downloads = a.downloads || 0; a.updatedAt = a.updatedAt || a.at; });
db.apps.forEach(a => { try { recheck(a); } catch (e) {} });
save();


// ---- APK validation: stops "There was a problem parsing the package" before the file is even saved ----
function checkApk(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    if (size < 1000) return 'This file is too small to be an APK.';
    const tl = Math.min(size, 65557), tail = Buffer.alloc(tl);
    fs.readSync(fd, tail, 0, tl, size - tl);
    let e = -1;
    for (let i = tl - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) return 'This is not a valid APK (broken or incomplete file). Upload the real .apk file, not a ZIP or a half-uploaded file.';
    const cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16);
    if (cdOff === 0xffffffff || cdSize === 0xffffffff || cdOff + cdSize > size) return 'This APK file is corrupt. Build it again and upload it.';
    const cd = Buffer.alloc(cdSize); fs.readSync(fd, cd, 0, cdSize, cdOff);
    const names = new Set(); let p = 0, signedFile = false;
    while (p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50) {
      const nl = cd.readUInt16LE(p + 28), el = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
      const n = cd.toString('utf8', p + 46, p + 46 + nl); names.add(n);
      if (/^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(n)) signedFile = true;
      p += 46 + nl + el + cl;
    }
    if (names.has('BundleConfig.pb') || names.has('base/manifest/AndroidManifest.xml')) return 'This is an AAB (app bundle), not an APK. Export an APK instead.';
    if (!names.has('AndroidManifest.xml')) return 'This is not an Android APK (AndroidManifest.xml is missing). It looks like a normal ZIP. Upload the .apk file.';
    if (!names.has('classes.dex') && !names.has('resources.arsc')) return 'This APK has no app code inside. Upload the final built .apk file.';
    let v2 = false;
    if (cdOff >= 16) { const m = Buffer.alloc(16); fs.readSync(fd, m, 0, 16, cdOff - 16); v2 = m.toString('latin1') === 'APK Sig Block 42'; }
    if (!signedFile && !v2) return 'This APK is not signed, so Android cannot install it. Sign it (debug or release key) and upload again.';
    return null;
  } catch (err) { return 'Could not read this APK file.'; }
  finally { if (fd !== undefined) try { fs.closeSync(fd); } catch (e) {} }
}

const rid = n => crypto.randomBytes(n).toString('hex');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const cleanML = (s, n) => String(s || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, '').trim().slice(0, n);
const AGES = ['3+', '7+', '12+', '16+', '18+'];
function applyFields(a, b) {
  if ('name' in b) { const n = clean(b.name, 40); if (n) a.name = n; }
  if ('type' in b) a.type = b.type === 'game' ? 'game' : 'app';
  if ('category' in b) a.category = clean(b.category, 24) || 'Other';
  if ('dev' in b) a.dev = clean(b.dev, 40);
  if ('desc' in b) a.desc = cleanML(b.desc, 4000);
  if ('tags' in b) a.tags = String(Array.isArray(b.tags) ? b.tags.join(',') : b.tags || '').split(',').map(t => clean(t, 24)).filter(Boolean).slice(0, 12);
  if ('age' in b) a.age = AGES.includes(b.age) ? b.age : '3+';
  if ('notes' in b) a.notes = clean(b.notes, 80);
  if ('versionName' in b) a.versionName = clean(b.versionName, 20);
  if ('whatsNew' in b) a.whatsNew = cleanML(b.whatsNew, 1000);
}

const send = (res, code, obj, extra) => {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extra || {}));
  res.end(JSON.stringify(obj));
};
const cookie = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]));
const me = req => {
  const t = cookie(req).sid; if (!t) return null;
  const s = db.sessions[sha(t)]; if (!s || s.exp < Date.now()) return null;
  return db.users.find(u => u.id === s.uid) || null;
};
const pub = u => u && { id: u.id, username: u.username, role: u.role };
const setSid = (req, res, uid) => {
  const t = rid(32); db.sessions[sha(t)] = { uid, exp: Date.now() + 30 * 864e5 }; save();
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return { 'Set-Cookie': `sid=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${secure}` };
};

const tries = new Map();
const ipOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const recent = req => { const now = Date.now(); const a = (tries.get(ipOf(req)) || []).filter(t => now - t < 600000); tries.set(ipOf(req), a); return a; };
const limited = req => recent(req).length >= 20;          // only FAILED attempts count
const failed = req => { recent(req).push(Date.now()); };

const readJson = req => new Promise((ok, no) => {
  let b = ''; req.on('data', c => { b += c; if (b.length > 40000) { no(new Error('Too big')); req.destroy(); } });
  req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { no(new Error('Bad JSON')); } });
});

const publicApp = a => {
  const rs = a.reviews || [], hist = [0, 0, 0, 0, 0]; let sum = 0;
  rs.forEach(r => { hist[r.stars - 1]++; sum += r.stars; });
  return { id: a.id, name: a.name, type: a.type, category: a.category, dev: a.dev || a.by, desc: a.desc || '', tags: a.tags || [], age: a.age || '3+', notes: a.notes || '',
    versionName: a.versionName || '', whatsNew: a.whatsNew || '', version: a.version || 1, updatedAt: a.updatedAt || a.at,
    logo: a.logo + '?v=' + (a.updatedAt || 0), apk: a.apk + '?v=' + (a.version || 1), size: a.size, at: a.at, by: a.by, shots: a.shots || [],
    downloads: a.downloads || 0, bad: a.apkBad || '', rating: rs.length ? +(sum / rs.length).toFixed(1) : 0, ratingCount: rs.length, hist,
    reviews: rs.slice(-30).reverse().map(r => ({ user: r.user, stars: r.stars, text: r.text, at: r.at })) };
};
let dlTimer = null;
const countDl = () => { if (dlTimer) return; dlTimer = setTimeout(() => { dlTimer = null; save(); }, 3000); };

function streamTo(req, res, file, max, after) {
  if ((+req.headers['content-length'] || 0) > max) return send(res, 413, { error: 'File is too large' });
  const tmp = file + '.part', ws = fs.createWriteStream(tmp); let n = 0, dead = false;
  const fail = (c, m) => { if (dead) return; dead = true; ws.destroy(); fs.unlink(tmp, () => {}); send(res, c, { error: m }); req.resume(); };
  req.on('data', c => { n += c.length; if (n > max) { req.unpipe(ws); fail(413, 'File is too large'); } });
  req.on('error', () => fail(400, 'Upload interrupted'));
  req.on('aborted', () => fail(400, 'Upload interrupted'));
  ws.on('error', () => fail(500, 'Could not save file'));
  ws.on('finish', () => {
    if (dead) return;
    try { after(n, fail, tmp, () => fs.renameSync(tmp, file)); } catch (e) { console.error(e); fail(500, 'Could not save file'); }
  });
  req.pipe(ws);
}

const TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
const VTYPES = { 'video/mp4': '.mp4', 'video/webm': '.webm' };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.json': 'application/json', '.apk': 'application/vnd.android.package-archive', '.mp4': 'video/mp4', '.webm': 'video/webm' };

function serveFile(req, res, file, extraHeaders) {
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    const h = Object.assign({ 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' }, extraHeaders || {});
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let s = m[1] ? +m[1] : st.size - +m[2], en = m[1] && m[2] ? +m[2] : st.size - 1;
      if (s > en || s >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      en = Math.min(en, st.size - 1);
      res.writeHead(206, Object.assign(h, { 'Content-Range': `bytes ${s}-${en}/${st.size}`, 'Content-Length': en - s + 1 }));
      return fs.createReadStream(file, { start: s, end: en }).pipe(res);
    }
    res.writeHead(200, Object.assign(h, { 'Content-Length': st.size }));
    fs.createReadStream(file).pipe(res);
  });
}

async function api(req, res, u) {
  const p = u.pathname, m = req.method;
  if (m !== 'GET' && req.headers.origin) {
    let oh = ''; try { oh = new URL(req.headers.origin).host; } catch (e) {}
    const hh = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (oh && hh && oh !== hh) return send(res, 403, { error: 'Blocked request (origin mismatch)' });
  }
  if (p === '/api/health') return send(res, 200, { ok: true, users: db.users.length, diskWritable: DATA_OK });
  const user = me(req);

  if (p === '/api/me' && m === 'GET') return send(res, 200, { user: pub(user) });
  if (p === '/api/apps' && m === 'GET') return send(res, 200, { apps: db.apps.filter(a => a.logo && a.apk).map(publicApp) });

  if (p === '/api/register' && m === 'POST') {
    if (limited(req)) return send(res, 429, { error: 'Too many tries. Wait a few minutes.' });
    const b = await readJson(req), name = clean(b.username, 30), pw = String(b.password || '');
    if (!/^[A-Za-z0-9_.@-]{3,30}$/.test(name)) { failed(req); return send(res, 400, { error: 'Username: 3 to 30 letters, numbers, . _ @ or -' }); }
    if (pw.length < 6 || pw.length > 100) { failed(req); return send(res, 400, { error: 'Password must be at least 6 characters' }); }
    if (db.users.some(x => x.username.toLowerCase() === name.toLowerCase())) { failed(req); return send(res, 409, { error: 'That username is taken' }); }
    const salt = rid(16), first = db.users.length === 0;
    const nu = { id: rid(8), username: name, salt, hash: hashPw(pw, salt), role: first ? 'admin' : 'user', at: Date.now() };
    db.users.push(nu);
    if (!save() && DATA_OK) { db.users.pop(); return send(res, 500, { error: 'Server could not save the account (disk error). Check DATA_DIR and permissions.' }); }
    return send(res, 200, { user: pub(nu), first }, setSid(req, res, nu.id));
  }
  if (p === '/api/login' && m === 'POST') {
    if (limited(req)) return send(res, 429, { error: 'Too many tries. Wait a few minutes.' });
    const b = await readJson(req), name = String(b.username || '').trim().toLowerCase();
    const x = db.users.find(v => v.username.toLowerCase() === name);
    const ok = x && crypto.timingSafeEqual(Buffer.from(hashPw(String(b.password || ''), x.salt), 'hex'), Buffer.from(x.hash, 'hex'));
    if (!ok) { failed(req); return send(res, 401, { error: x ? 'Wrong password' : 'No account with that username. Tap "Create account" first.' }); }
    return send(res, 200, { user: pub(x) }, setSid(req, res, x.id));
  }
  if (p === '/api/logout' && m === 'POST') {
    const t = cookie(req).sid; if (t) { delete db.sessions[sha(t)]; save(); }
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' });
  }

  if (!user) return send(res, 401, { error: 'Please sign in' });

  // any signed-in user can review
  const rv = /^\/api\/apps\/([a-f0-9]{24})\/review$/.exec(p);
  if (rv && m === 'POST') {
    const a = db.apps.find(x => x.id === rv[1]);
    if (!a) return send(res, 404, { error: 'App not found' });
    const b = await readJson(req), stars = Math.round(+b.stars);
    if (!(stars >= 1 && stars <= 5)) return send(res, 400, { error: 'Choose 1 to 5 stars' });
    const text = cleanML(b.text, 500); a.reviews = a.reviews || [];
    const old = a.reviews.find(r => r.uid === user.id);
    if (old) Object.assign(old, { stars, text, at: Date.now(), user: user.username }); else a.reviews.push({ uid: user.id, user: user.username, stars, text, at: Date.now() });
    save(); return send(res, 200, { ok: true });
  }

  // everything below is admin only
  if (user.role !== 'admin') return send(res, 403, { error: 'Only the admin can do this' });

  if (p === '/api/apps' && m === 'POST') {
    const b = await readJson(req);
    const a = { id: rid(12), name: '', type: 'app', category: 'Other', dev: user.username, desc: '', tags: [], age: '3+', notes: '', versionName: '', whatsNew: '',
      logo: null, apk: null, size: 0, version: 0, shots: [], reviews: [], downloads: 0, at: Date.now(), updatedAt: Date.now(), by: user.username };
    applyFields(a, b);
    if (!a.name) return send(res, 400, { error: 'App name is required' });
    db.apps.push(a); save();
    return send(res, 200, { id: a.id });
  }
  const mm = /^\/api\/apps\/([a-f0-9]{24})(?:\/(logo|apk|shot)(?:\/([a-f0-9]{8}))?)?$/.exec(p);
  if (mm) {
    const a = db.apps.find(x => x.id === mm[1]);
    if (!a) return send(res, 404, { error: 'App not found' });
    const rmFile = f => f && fs.unlink(path.join(UPL, path.basename(String(f).split('?')[0])), () => {});
    if (!mm[2]) {
      if (m === 'DELETE') {
        [a.logo, a.apk, ...(a.shots || []).map(x => x.url)].forEach(rmFile);
        db.apps = db.apps.filter(x => x !== a); save();
        return send(res, 200, { ok: true });
      }
      if (m === 'PATCH') {
        const b = await readJson(req); applyFields(a, b); a.updatedAt = Date.now(); save();
        return send(res, 200, { ok: true });
      }
    }
    if (mm[2] === 'shot' && mm[3] && m === 'DELETE') {
      const sh = (a.shots || []).find(x => x.id === mm[3]);
      if (!sh) return send(res, 404, { error: 'Not found' });
      a.shots = a.shots.filter(x => x !== sh); rmFile(sh.url); save();
      return send(res, 200, { ok: true });
    }
    const ct = (req.headers['content-type'] || '').split(';')[0];
    if (m === 'PUT' && mm[2] === 'logo') {
      const ext = TYPES[ct];
      if (!ext) return send(res, 400, { error: 'Logo must be PNG, JPG, WEBP or GIF' });
      const name = a.id + ext;
      return streamTo(req, res, path.join(UPL, name), MAX_LOGO, (n, fail, tmp, commit) => {
        if (n < 100) return fail(400, 'This image file is empty or broken');
        commit(); const old = a.logo; a.logo = '/files/' + name; a.updatedAt = Date.now();
        if (old && old !== a.logo) rmFile(old);
        save(); send(res, 200, { ok: true });
      });
    }
    if (m === 'PUT' && mm[2] === 'shot') {
      const img = TYPES[ct], vid = VTYPES[ct];
      if (!img && !vid) return send(res, 400, { error: 'Screenshots must be PNG, JPG, WEBP, GIF, MP4 or WEBM' });
      if ((a.shots || []).length >= 12) return send(res, 400, { error: 'Maximum 12 screenshots/videos per app' });
      const sid = rid(4), name = a.id + '-' + sid + (img || vid);
      return streamTo(req, res, path.join(UPL, name), vid ? MAX_VID : MAX_IMG, (n, fail, tmp, commit) => {
        if (n < 100) return fail(400, 'This file is empty or broken');
        commit(); a.shots = a.shots || [];
        a.shots.push({ id: sid, kind: vid ? 'video' : 'image', url: '/files/' + name });
        // videos last in the rail only if added last; keep upload order
        a.updatedAt = Date.now(); save(); send(res, 200, { ok: true, id: sid });
      });
    }
    if (m === 'PUT' && mm[2] === 'apk') {
      const name = a.id + '.apk';
      return streamTo(req, res, path.join(UPL, name), MAX_APK, (n, fail, tmp, commit) => {
        const bad = checkApk(tmp);
        if (bad) return fail(400, bad);
        commit(); a.apkBad = '';
        a.version = (a.apk ? a.version || 1 : 0) + 1;   // new APK on an existing app = new version
        a.apk = '/files/' + name; a.size = n; a.updatedAt = Date.now(); save();
        send(res, 200, { ok: true, version: a.version });
      });
    }
  }
  return send(res, 404, { error: 'Not found' });
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) return api(req, res, u).catch(e => { console.error(e); send(res, /^(Bad JSON|Too big)$/.test(e.message) ? 400 : 500, { error: e.message || 'Server error' }); });
  if (u.pathname.startsWith('/files/')) {
    const n = path.basename(u.pathname);
    if (!/^[a-f0-9]{24}(-[a-f0-9]{8})?\.(apk|png|jpg|webp|gif|mp4|webm)$/.test(n)) { res.writeHead(404); return res.end('Not found'); }
    const a = db.apps.find(x => n.startsWith(x.id));
    const isApk = n.endsWith('.apk');
    if (isApk && a && !req.headers.range) { a.downloads = (a.downloads || 0) + 1; countDl(); }
    const dl = isApk && a ? { 'Content-Disposition': `attachment; filename="${(a.name.replace(/[^\w.-]+/g, '_') || 'app')}_v${String(a.versionName || a.version || 1).replace(/[^\w.-]+/g, '_')}.apk"`, 'Cache-Control': 'no-cache' } : { 'Cache-Control': 'public, max-age=86400' };
    return serveFile(req, res, path.join(UPL, n), dl);
  }
  let rel = decodeURIComponent(u.pathname); if (rel.endsWith('/')) rel += 'index.html';
  const f = path.normalize(path.join(PUB, rel));
  if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  serveFile(req, res, f, { 'Cache-Control': 'no-cache' });
}).listen(PORT, () => console.log('Store running on http://localhost:' + PORT));
