'use strict';
// Online accounts (SPEC §23.3): Higgsfield, the one place Mia talks to the Internet.
//
// - The key (« ID:SECRET », made in console.higgsfield.ai) is pasted by the user in Settings → Online accounts.
//   It is checked (a free call), then kept ENCRYPTED with Electron's safeStorage (Windows DPAPI, tied to his
//   Windows account) in %APPDATA%\Mia\data\cloud.json. It is never written in clear, never logged, never sent to
//   the window again (the window only learns « linked, since…, key …abcd »), never sent anywhere but Higgsfield.
// - The cloud executor uses it when the user clicks Run on an online Model block; the board's corner reads what the
//   account spent (GET /models/usage), only while it is linked. The watch of new models (cloudwatch.js) reads
//   Higgsfield's PUBLIC pages, without the key, once a day at most, only while the account is linked, and can be
//   turned off (Settings → Online accounts). Nothing else leaves the PC (no telemetry). Higgsfield gives no
//   balance to an API key: the « left » figure is the user’s own top-up amount minus what was spent since (`topUp`
//   in cloud.json, not a secret).
// - Hosts: console.higgsfield.ai and dash.higgsfield.ai (public pages, the watch only; MIA_HF_CONSOLE / MIA_HF_DASH
//   point them at a fake server in tests, tools/test-cloud-watch.js).
// - Hosts: api.higgsfield.ai (calls), the presigned storage URL Higgsfield gives for each upload (PUT of the
//   file, without our key), the output URLs it returns (GET). MIA_HF_BASE points the calls at a local fake
//   server in tests (tools/test-cloud.js).
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const BASE = (process.env.MIA_HF_BASE || 'https://api.higgsfield.ai').replace(/\/+$/, '');
const CHECK_ID = '00000000-0000-4000-8000-000000000000';     // a request that does not exist: 404 = key accepted

const STR = {
  fr: {
    noCrypto: 'Windows ne permet pas de chiffrer la clé sur ce compte : Mia ne la garde pas.',
    badFormat: 'La clé doit avoir la forme ID:SECRET (deux parties séparées par « : »).',
    refused: 'Higgsfield refuse cette clé : vérifie l’identifiant et le secret (console.higgsfield.ai).',
    noBalance: 'Higgsfield refuse l’accès : solde de crédits insuffisant.',
    unreachable: 'Higgsfield ne répond pas : vérifie la connexion Internet. ({msg})',
    unexpected: 'Réponse inattendue de Higgsfield ({status}).',
    notLinked: 'Relie ton compte Higgsfield dans Réglages → Comptes en ligne.',
    invalid: 'Higgsfield refuse ces réglages : {detail}',
    reused: 'Higgsfield a déjà reçu ce calcul avec d’autres réglages : relance-le.',
    blocked: 'Ce modèle est momentanément bloqué chez Higgsfield : réessaie plus tard.',
    busy: 'Trop de calculs en même temps sur ton compte Higgsfield : réessaie dans un instant.',
    queueFull: 'File Higgsfield pleine pour ton compte : rien n’a été créé ni facturé.',
    down: 'Higgsfield est indisponible pour l’instant ({status}) : réessaie plus tard.',
    notFound: 'Higgsfield ne connaît pas ce modèle pour ton compte ({detail}).',
    badAmount: 'Indique un montant en dollars, par exemple 50.',
    noPrice: 'Higgsfield a répondu sans donner de prix pour ce modèle.',
  },
  en: {
    noCrypto: 'Windows cannot encrypt the key on this account: Mia does not keep it.',
    badFormat: 'The key must look like ID:SECRET (two parts separated by “:”).',
    refused: 'Higgsfield refuses this key: check the ID and the secret (console.higgsfield.ai).',
    noBalance: 'Higgsfield refuses access: not enough credits.',
    unreachable: 'Higgsfield does not answer: check the Internet connection. ({msg})',
    unexpected: 'Unexpected answer from Higgsfield ({status}).',
    notLinked: 'Link your Higgsfield account in Settings → Online accounts.',
    invalid: 'Higgsfield refuses these settings: {detail}',
    reused: 'Higgsfield already received this job with other settings: run it again.',
    blocked: 'This model is blocked at Higgsfield for now: try again later.',
    busy: 'Too many jobs at once on your Higgsfield account: try again in a moment.',
    queueFull: 'Higgsfield queue full for your account: nothing was created or charged.',
    down: 'Higgsfield is unavailable for now ({status}): try again later.',
    notFound: 'Higgsfield does not know this model for your account ({detail}).',
    badAmount: 'Give an amount in dollars, for example 50.',
    noPrice: 'Higgsfield answered without a price for this model.',
  },
};
const DAY = 24 * 3600 * 1000;

/**
 * Seconds to wait from a 429: the Retry-After header (seconds, or an HTTP date), else the body's
 * retry_after_seconds, else 10 s; bounded to 1 s – 10 min.
 */
function retryAfter(header, bodySeconds) {
  let s = NaN;
  const h = header == null ? '' : String(header).trim();
  if (/^\d+(\.\d+)?$/.test(h)) s = Number(h);
  else if (h) {
    const at = Date.parse(h);
    if (Number.isFinite(at)) s = (at - Date.now()) / 1000;
  }
  if (!(s >= 0) && Number.isFinite(bodySeconds) && bodySeconds >= 0) s = bodySeconds;
  if (!Number.isFinite(s) || s < 0) s = 10;
  return Math.max(1, Math.min(600, Math.ceil(s)));
}
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * The service, without Electron (tests give a fake `safe`): { file (cloud.json), safe (safeStorage-like:
 * isEncryptionAvailable, encryptString, decryptString), lang() → 'fr'|'en', log?, base? }.
 */
function createService({ file, safe, lang: langFn, log, base = BASE }) {
  const safeStorage = safe;
  const lang = () => (typeof langFn === 'function' && langFn() === 'en' ? 'en' : 'fr');
  const tr = (k, vars) => String((STR[lang()] || STR.fr)[k] || STR.fr[k] || k).replace(/\{(\w+)\}/g, (_, v) => (vars && vars[v] != null ? vars[v] : ''));
  const userError = (k, vars, extra = {}) => Object.assign(new Error(tr(k, vars)), { userMessage: tr(k, vars) }, extra);

  let state = read();
  function read() {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { return {}; }
  }
  // one write at a time, always of the latest state: several prices answered together (« + Bloc » asks three at a
  // time) once left an older file behind, and the reasons Higgsfield gave were lost (28/10)
  let writing = Promise.resolve();
  function save(next) {
    state = next;
    writing = writing.catch(() => {}).then(async () => {
      const tmp = `${file}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(state, null, 1));
      await fsp.rename(tmp, file);
    });
    return writing;
  }
  /** The key in clear, only in memory and only for a call. */
  function secret() {
    const h = state.higgsfield;
    if (!h || !h.enc) return null;
    try { return safeStorage.decryptString(Buffer.from(h.enc, 'base64')); } catch { return null; }
  }
  const linked = () => !!(state.higgsfield && state.higgsfield.enc);
  const tail = (key) => String(key).split(':')[0].slice(-4);

  /** Readable error from an HTTP answer of Higgsfield (status codes of docs.higgsfield.ai/docs/concepts/errors). */
  async function failure(res) {
    let detail = '';
    let code = null;
    let bodyRetry = null;
    try {
      const j = await res.json();
      const d = j && j.detail;
      if (Array.isArray(d)) detail = d.map((x) => x.msg || JSON.stringify(x)).join(' ; ');
      else if (d && typeof d === 'object') {
        // 429 « account_queue_full »: detail = { code, message, retryable, limit, retry_after_seconds } (docs: rate-limits)
        detail = String(d.message || d.code || '');
        code = d.code ? String(d.code) : null;
        bodyRetry = Number(d.retry_after_seconds);
      } else detail = String(d || j.error || '');
      if (!code && j && typeof j.code === 'string') code = j.code;
    } catch { /* no JSON */ }
    detail = detail.slice(0, 300);
    const s = res.status;
    if (s === 429) {
      const retry = retryAfter(res.headers.get('retry-after'), bodyRetry);
      return userError(code === 'account_queue_full' ? 'queueFull' : 'busy', null, { status: s, retry, code });
    }
    if (s === 401) return userError('refused', null, { status: s });
    if (s === 403) return userError('noBalance', null, { status: s });
    if (s === 404) return userError('notFound', { detail }, { status: s });
    if (s === 400) return userError('invalid', { detail: detail || s }, { status: s });
    if (s === 422) return /idempot/i.test(detail) ? userError('reused', null, { status: s }) : userError('invalid', { detail: detail || s }, { status: s });
    if (s === 423) return userError('blocked', null, { status: s });
    if (s >= 500) return userError('down', { status: s }, { status: s, retry: 5 });
    return userError('unexpected', { status: s }, { status: s });
  }

  /** One authenticated call to the API. → parsed JSON (or null for an empty answer). */
  async function call(method, urlOrPath, body, { signal, key, headers = {} } = {}) {
    const k = key || secret();
    if (!k) throw userError('notLinked');
    const url = /^https?:\/\//.test(urlOrPath) ? urlOrPath : `${base}/${String(urlOrPath).replace(/^\/+/, '')}`;
    let res;
    try {
      res = await fetch(url, {
        method, signal,
        headers: { Authorization: `Key ${k}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      if (signal && signal.aborted) throw e;
      throw userError('unreachable', { msg: e.message });
    }
    if (!res.ok) throw await failure(res);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  /** the user’s key works? A free call: the status of a request that does not exist (404 = accepted). */
  async function check(key) {
    try {
      await call('GET', `requests/${CHECK_ID}/status`, null, { key });
      return { ok: true };
    } catch (e) {
      if (e.status === 404) return { ok: true };
      return { ok: false, error: e.userMessage || e.message };
    }
  }

  /** Upload a local file for a job → its public URL (presigned upload, the key never goes to the storage). */
  async function upload(abs, contentType, { signal } = {}) {
    const u = await call('POST', 'files/generate-upload-url', { content_type: contentType }, { signal });
    const size = (await fsp.stat(abs)).size;
    let res;
    try {
      res = await fetch(u.upload_url, {
        method: 'PUT', signal, duplex: 'half',
        headers: { 'Content-Type': contentType, 'Content-Length': String(size), ...(u.upload_headers || {}) },
        body: Readable.toWeb(fs.createReadStream(abs)),
      });
    } catch (e) {
      if (signal && signal.aborted) throw e;
      throw userError('unreachable', { msg: e.message });
    }
    if (!res.ok) throw await failure(res);
    return u.public_url;
  }

  /** Download an output (a plain URL from Higgsfield's answer, no key sent) to dst. */
  async function download(url, dst, { signal } = {}) {
    let res;
    try { res = await fetch(url, { signal }); } catch (e) {
      if (signal && signal.aborted) throw e;
      throw userError('unreachable', { msg: e.message });
    }
    if (!res.ok || !res.body) throw await failure(res);
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dst));
    return { contentType: res.headers.get('content-type') || '' };
  }

  const status = () => ({
    linked: linked(),
    provider: 'higgsfield',
    since: (state.higgsfield && state.higgsfield.since) || null,
    keyTail: (state.higgsfield && state.higgsfield.tail) || null,
    crypto: safeStorage.isEncryptionAvailable(),
  });

  /** the user pastes his key: format, encryption available, a free check, then kept encrypted. */
  async function setKey(raw) {
    const key = String(raw || '').trim();
    if (!/^[^:\s]+:[^:\s]+$/.test(key)) return { ok: false, error: tr('badFormat') };
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: tr('noCrypto') };
    const r = await check(key);
    if (!r.ok) return r;
    await save({ ...state, higgsfield: { enc: safeStorage.encryptString(key).toString('base64'), since: Date.now(), tail: tail(key) } });
    if (log) log('[cloud] Higgsfield account linked');
    return { ok: true, status: status() };
  }
  async function removeKey() {
    const next = { ...state };
    delete next.higgsfield;
    await save(next);
    if (log) log('[cloud] Higgsfield account unlinked');
    return { ok: true, status: status() };
  }
  const checkLinked = async () => (linked() ? check(null) : { ok: false, error: tr('notLinked') });

  /**
   * What the account spent between two dates: GET /models/usage, the cost of its completed generations (analytics,
   * not a billing record: Higgsfield's figures can lag a few minutes). At most 31 days per call: longer spans are
   * cut into windows just under 31 days (a whole month of 31 days, up to now, stays ONE call: with 30-day windows the
   * last evening of October needed two). → { amount, currency }
   */
  async function spent(fromMs, toMs, { signal } = {}) {
    let total = 0;
    let currency = 'USD';
    const SPAN = 31 * DAY - 2000;   // the end is rounded up to the second (+1 s): never over 31 days
    for (let a = fromMs; a < toMs; a += SPAN) {
      const b = Math.min(toMs, a + SPAN);
      for (let page = 1; page <= 20; page++) {
        // to the second (the API's precision): the start rounded down, the end up, so they never meet
        const q = new URLSearchParams({ start: iso(Math.floor(a / 1000) * 1000), end: iso(Math.ceil(b / 1000) * 1000 + (b % 1000 ? 0 : 1000)),
          timeframe: 'day', bound_to_timeframe: 'false', page: String(page), limit: '100' });
        const j = await call('GET', `models/usage?${q}`, null, { signal });
        for (const bucket of (j && j.time_series) || []) {
          for (const r of bucket.results || []) {
            total += Number(r.cost) || 0;
            if (r.currency) currency = r.currency;
          }
        }
        if (!j || !(Number(j.total) > page * (Number(j.limit) || 100))) break;
      }
    }
    return { amount: Math.round(total * 100) / 100, currency };
  }

  // the corner of the board asks often: one answer kept a minute
  let lastBudget = null;
  /**
   * The board's corner: spent this month and, from the user’s last top-up, an estimate of what is left.
   * → { linked:false } | { linked, currency, month, topUp, sinceTopUp, left, at } | { linked, error, topUp, at, last }
   */
  async function budget({ fresh = false } = {}) {
    if (!linked()) return { linked: false };
    if (!fresh && lastBudget && Date.now() - lastBudget.at < 60 * 1000) return lastBudget.value;
    const now = Date.now();
    const d = new Date(now);
    const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    const topUp = state.topUp && Number(state.topUp.amount) > 0 ? state.topUp : null;
    try {
      const month = await spent(monthStart, now);
      const since = topUp ? await spent(Math.min(topUp.at, now), now) : null;
      const value = { linked: true, currency: month.currency, month: month.amount, topUp,
        sinceTopUp: since ? since.amount : null, left: since ? Math.round((topUp.amount - since.amount) * 100) / 100 : null, at: now };
      lastBudget = { at: now, value };
      return value;
    } catch (e) {
      return { linked: true, error: e.userMessage || e.message, topUp, at: now, last: lastBudget ? lastBudget.value : null };
    }
  }

  /** The amount of the user’s last top-up, in dollars, from today (or `at`); null forgets it. */
  async function setTopUp(p) {
    const next = { ...state };
    if (p == null) delete next.topUp;
    else {
      const amount = Math.round(Number(String(p.amount).replace(',', '.')) * 100) / 100;
      if (!(amount > 0) || amount > 1e6) return { ok: false, error: tr('badAmount') };
      next.topUp = { amount, at: Number.isFinite(Number(p.at)) && Number(p.at) > 0 ? Number(p.at) : Date.now() };
    }
    await save(next);
    lastBudget = null;
    return { ok: true, topUp: next.topUp || null };
  }

  /** The price of one request before it is sent: POST /estimate/<endpoint>, the same body → USD (free). */
  async function estimate(endpoint, body, { signal } = {}) {
    // why Higgsfield gives no price, kept for the log and cloud.json (never the key, never a real file address)
    const remember = async (status, message) => {
      const why = { status, message: String(message || '').slice(0, 300), at: Date.now() };
      if (log) log(`[cloud] pas de prix pour ${endpoint} (${why.status || '?'}) : ${why.message}`);
      const errs = { ...(state.priceErrors || {}), [endpoint]: why };
      const keep = Object.fromEntries(Object.entries(errs).sort((a, b) => b[1].at - a[1].at).slice(0, 60));
      await save({ ...state, priceErrors: keep }).catch(() => {});
    };
    let j;
    try {
      j = await call('POST', `estimate/${String(endpoint).replace(/^\/+/, '')}`, body, { signal });
    } catch (e) {
      await remember(e.status || null, e.userMessage || e.message);
      throw e;
    }
    const usd = Number(j && j.usd);
    if (j && j.usd != null && Number.isFinite(usd)) return Math.round(usd * 1000) / 1000;
    // an answer without a price (28/10: Genjutsu, Seedance, Wan 3.0, Cinema Studio): kept as it came, to read it
    await remember(200, `réponse sans prix : ${JSON.stringify(j).slice(0, 260)}`);
    return null;
  }
  // « dès … $ » of « + Bloc », kept a day across restarts (engine/cloudprice.js)
  const savedPrices = () => ({ ...(state.prices || {}) });
  const savePrices = (fresh) => save({ ...state, prices: { ...(state.prices || {}), ...fresh } });

  return { linked, status, call, upload, download, setKey, removeKey, checkLinked, spent, budget, setTopUp, estimate,
    savedPrices, savePrices, base, tr };
}

function register(ctx) {
  const { safeStorage } = require('electron');
  const svc = createService({ file: path.join(ctx.paths.data, 'cloud.json'), safe: safeStorage, lang: ctx.lang, log: ctx.log });
  ctx.ipcMain.handle('cloud:status', () => svc.status());
  ctx.ipcMain.handle('cloud:setKey', (_e, raw) => svc.setKey(raw));
  ctx.ipcMain.handle('cloud:removeKey', () => svc.removeKey());
  ctx.ipcMain.handle('cloud:check', () => svc.checkLinked());
  ctx.ipcMain.handle('cloud:budget', (_e, o) => svc.budget({ fresh: !!(o && o.fresh) }));
  ctx.ipcMain.handle('cloud:setTopUp', (_e, p) => svc.setTopUp(p));
  // prices before running (engine/cloudprice.js: the cloud executor's own request, placeholders for the media)
  let prices = null;
  const pricing = () => (prices = prices || require('./engine/cloudprice').createPrices(svc));
  ctx.ipcMain.handle('cloud:price', (_e, block) => pricing().priceOf(block));
  ctx.ipcMain.handle('cloud:fromPrices', (_e, keys) => pricing().fromPrices(Array.isArray(keys) ? keys : []));
  watchModels(ctx, svc);
  ctx.cloud = svc;
  return svc;
}

/**
 * The watch of new online models (SPEC §23.8, electron/cloudwatch.js): Higgsfield's public pages, once a day at
 * most, only while the account is linked and the watch is on. The window gets the merged catalog (cloud:catalog),
 * what the watch found (cloud:watch, and the event of the same name), and installs or ignores with one click.
 */
function watchModels(ctx, svc) {
  const route = require('./engine/route');
  const { createWatch } = require('./cloudwatch');
  const log = (m) => { try { (ctx.log || console.log)(m); } catch { /* no log */ } };
  const changed = (brief) => { route.reload(); ctx.send && ctx.send('cloud:watch', brief); };
  const watch = createWatch({ dir: ctx.paths.data, builtin: route.builtin, lang: ctx.lang, log, onChange: changed });
  route.setExtra(() => watch.extra());
  svc.watch = watch;
  svc.markTried = (family, workflow) => { if (watch.tried(family, workflow)) changed(watch.state()); };
  ctx.ipcMain.handle('cloud:catalog', () => route.catalogs().cloud);
  ctx.ipcMain.handle('cloud:watch', () => ({ ...watch.state(), linked: svc.linked() }));
  ctx.ipcMain.handle('cloud:watchCheck', async () => {
    if (!svc.linked()) return { ...watch.state(), linked: false };
    return { ...(await watch.check({ force: true })), linked: true };
  });
  ctx.ipcMain.handle('cloud:watchInstall', (_e, keys) => watch.install(Array.isArray(keys) ? keys : null));
  ctx.ipcMain.handle('cloud:watchIgnore', (_e, keys) => watch.ignore(Array.isArray(keys) ? keys : []));
  ctx.ipcMain.handle('cloud:watchSet', (_e, o) => watch.setOff(!!(o && o.off)));
  // a first look a little after start (the window first), then every hour: due() says whether a day went by
  const first = Number(process.env.MIA_WATCH_DELAY_MS) || 60e3;
  const tick = () => { if (svc.linked() && watch.due()) watch.check().catch(() => {}); };
  const t1 = setTimeout(tick, first);
  const t2 = setInterval(tick, 3600e3);
  if (t1.unref) t1.unref();
  if (t2.unref) t2.unref();
}

module.exports = { register, createService, retryAfter };
