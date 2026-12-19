// سرور برنامه وام و اقساط — Cloudflare Pages (حالت advanced با _worker.js)
// نیازها: ۱) اتصال دیتابیس D1 با نام DB   ۲) متغیر محرمانه APP_PASSWORD (رمز ورود شما)

const SESSION_DAYS = 30;
const MAX_BODY = 1500000;          // حدود ۱.۵ مگابایت (سقف هر ردیف D1 دو مگابایت است)
const WINDOW_MS = 15 * 60 * 1000;  // پنجره‌ی محدودیت تلاش ناموفق ورود
const MAX_FAILS_PER_IP = 5;
const MAX_FAILS_TOTAL = 30;
let schemaReady = false;

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
async function safeEqual(a, b) {
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const A = new Uint8Array(x), B = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < A.length; i++) d |= A[i] ^ B[i];
  return d === 0;
}
const secretOf = (env) => env.APP_PASSWORD + '|loan-session-v1';

async function makeToken(env) {
  const exp = String(Date.now() + SESSION_DAYS * 864e5);
  return exp + '.' + (await hmac(secretOf(env), exp));
}
async function validToken(env, token) {
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  return safeEqual(sig, await hmac(secretOf(env), exp));
}
function cookieOf(request, name) {
  const c = request.headers.get('Cookie') || '';
  for (const part of c.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}
const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
const sessionCookie = (value, maxAge) => `session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;

async function ensureSchema(db) {
  if (schemaReady) return;
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER, data TEXT NOT NULL, created_at TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS login_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT NOT NULL, ts INTEGER NOT NULL)'),
    db.prepare("INSERT OR IGNORE INTO app_state (id, version, data, updated_at) VALUES (1, 0, 'null', ?)").bind(now),
  ]);
  schemaReady = true;
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw Object.assign(new Error('حجم اطلاعات از حد مجاز بیشتر شد'), { status: 413 });
  try { return JSON.parse(text || '{}'); } catch { throw Object.assign(new Error('درخواست نامعتبر'), { status: 400 }); }
}

async function handleApi(request, env, url) {
  if (!env.DB) return json({ detail: 'دیتابیس وصل نیست: باید یک D1 Binding با نام DB بسازی' }, 500);
  if (!env.APP_PASSWORD) return json({ detail: 'رمز برنامه تنظیم نشده: متغیر APP_PASSWORD را اضافه کن' }, 500);
  await ensureSchema(env.DB);
  const db = env.DB, path = url.pathname, method = request.method;

  if (method !== 'GET' && method !== 'HEAD') {
    const origin = request.headers.get('Origin');
    if (origin) { let h = ''; try { h = new URL(origin).host; } catch {} if (h !== url.host) return json({ detail: 'درخواست نامعتبر' }, 403); }
  }

  try {
    if (path === '/api/login' && method === 'POST') {
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const since = Date.now() - WINDOW_MS;
      const mine = (await db.prepare('SELECT COUNT(*) AS c FROM login_attempts WHERE ip = ? AND ts > ?').bind(ip, since).first()).c;
      const all = (await db.prepare('SELECT COUNT(*) AS c FROM login_attempts WHERE ts > ?').bind(since).first()).c;
      if (mine >= MAX_FAILS_PER_IP || all >= MAX_FAILS_TOTAL) return json({ detail: 'تلاش‌های ناموفق زیاد بود؛ ۱۵ دقیقه بعد دوباره امتحان کن' }, 429);
      const body = await readJson(request);
      if (typeof body.password === 'string' && (await safeEqual(body.password, env.APP_PASSWORD))) {
        await db.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
        return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(await makeToken(env), SESSION_DAYS * 86400) });
      }
      await db.prepare('INSERT INTO login_attempts (ip, ts) VALUES (?, ?)').bind(ip, Date.now()).run();
      await db.prepare('DELETE FROM login_attempts WHERE ts < ?').bind(Date.now() - 864e5).run();
      return json({ detail: 'رمز اشتباه است' }, 401);
    }

    if (path === '/api/logout' && method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });

    if (!(await validToken(env, cookieOf(request, 'session')))) return json({ detail: 'نیاز به ورود' }, 401);

    if (path === '/api/me' && method === 'GET') return json({ ok: true });

    if (path === '/api/state' && method === 'GET') {
      const row = await db.prepare('SELECT version, data FROM app_state WHERE id = 1').first();
      return json({ version: row.version, data: JSON.parse(row.data) });
    }

    if (path === '/api/state' && method === 'PUT') {
      const body = await readJson(request);
      if (!Number.isInteger(body.base_version) || typeof body.data !== 'object' || body.data === null || Array.isArray(body.data))
        return json({ detail: 'درخواست نامعتبر' }, 400);
      const text = JSON.stringify(body.data);
      if (text.length > MAX_BODY) return json({ detail: 'حجم اطلاعات از حد مجاز بیشتر شد' }, 413);
      const nowIso = new Date().toISOString();
      const res = await db.prepare('UPDATE app_state SET version = version + 1, data = ?, updated_at = ? WHERE id = 1 AND version = ?')
        .bind(text, nowIso, body.base_version).run();
      if (!res.meta || !res.meta.changes) return json({ detail: 'تغییر از دستگاه دیگری رسیده', code: 'conflict' }, 409);
      const newVersion = body.base_version + 1;
      // نسخه‌ی پشتیبان خودکار روی سرور: حداکثر ساعتی یکی، ۴۰ تای آخر نگه داشته می‌شود
      const last = await db.prepare('SELECT created_at FROM snapshots ORDER BY id DESC LIMIT 1').first();
      if (!last || Date.parse(last.created_at) < Date.now() - 3600e3) {
        await db.prepare('INSERT INTO snapshots (version, data, created_at) VALUES (?, ?, ?)').bind(newVersion, text, nowIso).run();
        await db.prepare('DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 40)').run();
      }
      return json({ version: newVersion });
    }

    return json({ detail: 'پیدا نشد' }, 404);
  } catch (e) {
    return json({ detail: e.status ? e.message : 'خطای سرور' }, e.status || 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, url);
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set('X-Content-Type-Options', 'nosniff');
    out.headers.set('Referrer-Policy', 'no-referrer');
    out.headers.set('X-Frame-Options', 'DENY');
    return out;
  },
};
