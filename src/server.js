'use strict';
// Zero-dependency HTTP server: static files + JSON API.
// Starts with no .env and no keys. Optional SARVAM_API_KEY upgrades the voice.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dialog = require('./dialog');
const store = require('./store');
const reg = require('./registry');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(__dirname, '..', 'public');
const SARVAM_KEY = process.env.SARVAM_API_KEY || '';
const SARVAM_TTS_MODEL = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
const SARVAM_SPEAKER = process.env.SARVAM_TTS_SPEAKER || 'priya';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || ''; // if set, dashboard writes need it

const sessions = new Map(); // callId -> { s, at }
const SESSION_TTL_MS = 30 * 60 * 1000;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

function send(res, code, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (_) { resolve({}); } });
  });
}

function serveStatic(req, res, pathname) {
  const map = { '/': '/index.html', '/panchayat': '/panchayat.html' };
  const rel = map[pathname] || pathname;
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'not found' });
    send(res, 200, buf, TYPES[path.extname(file)] || 'application/octet-stream');
  });
}

function gc() {
  const t = Date.now();
  for (const [k, v] of sessions) if (t - v.at > SESSION_TTL_MS) sessions.delete(k);
}

// Dates are formatted on the server (in the server's time zone, IST in Docker)
// so the voice, the SMS and the dashboard always show the same day.
function dayText(iso) {
  return iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

// What the panchayat must arrange, with the rule it comes from.
function needsList(n) {
  if (!n) return [];
  const out = [];
  if (n.childrenUnder5) out.push(`${n.childrenUnder5} child(ren) under 5 coming. Count across the site: 5 or more means a woman worker is assigned to look after them (Sch. II para 4(3))`);
  if (n.nearOnly) out.push('Needs work within 5 km of the village (Sch. II para 3(5)); beyond that, +10% wage (para 3(7))');
  if (n.lightWork) out.push('Needs lighter work (older worker or disability)');
  return out;
}

function demandView(d) {
  const p = reg.getPanchayat(d.panchayat);
  return {
    ...d,
    dates: { applied: dayText(d.appliedOn), start: dayText(d.startFrom), deadline: dayText(d.deadline),
      allocatedFrom: d.allocation ? dayText(d.allocation.from) : '', claimAt: d.claim ? dayText(d.claim.at) : '' },
    panchayatName: p ? `${p.name_en} (${p.name_hi})` : d.panchayat,
    people: reg.workersByIds(d.workers).map((w) => ({ name: `${w.name_en} (${w.name_hi})`, relative: `${w.relation === 'पति' ? 'wife of' : 'child of'} ${w.relative_en}`, jobcard: w.jobcard, ekyc: w.ekyc })),
    needsList: needsList(d.needs),
    status: dialog.statusOf(d),
  };
}

function authorised(req) {
  return !ADMIN_TOKEN || req.headers['x-admin-token'] === ADMIN_TOKEN;
}

async function sarvamTts(text) {
  const r = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': SARVAM_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: String(text).slice(0, 2400), language_code: 'hi-IN', model: SARVAM_TTS_MODEL, speaker: SARVAM_SPEAKER }),
  });
  if (!r.ok) throw new Error(`Sarvam TTS ${r.status}`);
  const j = await r.json();
  return (j.audios && j.audios[0]) || null;
}

async function api(req, res, pathname) {
  gc();
  const m = req.method;

  if (m === 'GET' && pathname === '/api/health') return send(res, 200, { ok: true });

  if (m === 'GET' && pathname === '/api/config') {
    return send(res, 200, {
      sarvamVoice: Boolean(SARVAM_KEY),
      voiceNote: SARVAM_KEY ? 'Sarvam Bulbul voice' : 'SARVAM_API_KEY not set: using the browser voice',
      wageRate: dialog.WAGE_RATE,
      clockOffsetDays: store.getClockOffset(),
      today: store.now().toISOString(),
      panchayats: reg.PANCHAYATS.map((p) => ({ code: p.code, name: `${p.name_en} (${p.name_hi})` })),
      register: reg.WORKERS.map((w) => ({ name: `${w.name_en} (${w.name_hi})`, relative: `${w.relation} ${w.relative_hi}`, panchayat: w.panchayat, jobcard: w.jobcard })),
    });
  }

  if (m === 'POST' && pathname === '/api/call/start') {
    const id = crypto.randomUUID();
    sessions.set(id, { s: dialog.newSession(), at: Date.now() });
    return send(res, 200, { callId: id, ...dialog.GREETING });
  }

  const say = pathname.match(/^\/api\/call\/([\w-]+)\/say$/);
  if (m === 'POST' && say) {
    const entry = sessions.get(say[1]);
    if (!entry) return send(res, 404, { error: 'call ended, please call again' });
    const body = await readJson(req);
    entry.at = Date.now();
    const out = dialog.handle(entry.s, body.text);
    if (out.demand) out.demand = demandView(out.demand);
    return send(res, 200, { ...out, stage: entry.s.stage });
  }

  if (m === 'GET' && pathname === '/api/demands') {
    return send(res, 200, { today: store.now().toISOString(), todayText: dayText(store.now().toISOString()), clockOffsetDays: store.getClockOffset(), demands: store.list().map(demandView).reverse() });
  }

  const alloc = pathname.match(/^\/api\/demands\/(\d+)\/allocate$/);
  if (m === 'POST' && alloc) {
    if (!authorised(req)) return send(res, 401, { error: 'admin token required' });
    const body = await readJson(req);
    const d = store.allocate(alloc[1], { site: body.site });
    return d ? send(res, 200, demandView(d)) : send(res, 404, { error: 'no such request' });
  }

  if (m === 'POST' && pathname === '/api/clock') {
    if (!authorised(req)) return send(res, 401, { error: 'admin token required' });
    const body = await readJson(req);
    return send(res, 200, { clockOffsetDays: store.setClockOffset(body.offsetDays), today: store.now().toISOString() });
  }

  if (m === 'POST' && pathname === '/api/reset') {
    if (!authorised(req)) return send(res, 401, { error: 'admin token required' });
    store.reset();
    return send(res, 200, { ok: true });
  }

  if (m === 'POST' && pathname === '/api/tts') {
    if (!SARVAM_KEY) return send(res, 501, { error: 'key not set', detail: 'SARVAM_API_KEY not set; the browser voice is used instead' });
    const body = await readJson(req);
    try {
      const audio = await sarvamTts(body.text || '');
      return send(res, 200, { audio });
    } catch (e) {
      return send(res, 502, { error: e.message });
    }
  }

  return send(res, 404, { error: 'unknown endpoint' });
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname.startsWith('/api/')) {
    api(req, res, pathname).catch((e) => { console.error(e); send(res, 500, { error: 'server error' }); });
    return;
  }
  if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
  serveStatic(req, res, pathname);
});

if (require.main === module) {
  store.load();
  server.listen(PORT, () => {
    console.log(`Kaam Chahiye running on http://localhost:${PORT}  (panchayat dashboard: /panchayat)`);
    console.log(SARVAM_KEY ? 'Sarvam voice: on' : 'Sarvam voice: key not set, using browser voice');
  });
}

module.exports = { server };
