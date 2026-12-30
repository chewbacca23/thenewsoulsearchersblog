/**
 * Winter warm-up kilometres. Henrik types each day. Nothing is pulled from Wahoo.
 * Days and weeks stay at zero until a number is saved. Weeks with no entries stay empty.
 *
 * GET  /api/warmup-km  → { ok, start, end, days, canEdit }
 * POST /api/warmup-km  { date, km } with the looks cookie
 */

export const WARMUP_START = '2027-01-04';
export const WARMUP_END = '2027-04-30';
export const WEEK_AIM_MIN = 300;
export const WEEK_AIM_MAX = 500;
export const MAX_DAY_KM = 400;
export const STORE_KEY = 'warmup-km:days';
export const RATE_WINDOW_SEC = 60 * 60;
export const RATE_MAX = 40;

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function clientKey(request) {
  const cf = /** @type {{ colo?: string }} */ (request.cf || {});
  const ip =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    'unknown';
  return `warmup-km:rate:${ip}:${cf.colo || 'xx'}`;
}

/**
 * @param {any} env
 * @param {string} key
 */
async function underRateLimit(env, key) {
  const kv = env?.STATS;
  if (!kv || typeof kv.get !== 'function' || typeof kv.put !== 'function') return true;
  const now = Date.now();
  let hits = [];
  try {
    const raw = await kv.get(key);
    hits = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(hits)) hits = [];
  } catch {
    hits = [];
  }
  hits = hits.filter((t) => typeof t === 'number' && now - t < RATE_WINDOW_SEC * 1000);
  if (hits.length >= RATE_MAX) return false;
  hits.push(now);
  await kv.put(key, JSON.stringify(hits), { expirationTtl: RATE_WINDOW_SEC + 60 });
  return true;
}

/** Berlin calendar day as YYYY-MM-DD. */
export function berlinYmd(ms = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((part) => part.type === type)?.value || '01';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * @param {string} ymd
 * @param {number} days
 */
export function addDays(ymd, days) {
  const [year, month, day] = String(ymd).split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

/**
 * @param {unknown} raw
 * @returns {string}
 */
export function cleanYmd(raw) {
  const value = String(raw || '').trim();
  if (!YMD.test(value)) return '';
  const [year, month, day] = value.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.toISOString().slice(0, 10) !== value) return '';
  return value;
}

/**
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseKm(raw) {
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  if (value < 0 || value > MAX_DAY_KM) return null;
  return Math.round(value * 10) / 10;
}

/**
 * @param {string} ymd
 */
export function dateInWarmup(ymd) {
  return Boolean(ymd) && ymd >= WARMUP_START && ymd <= WARMUP_END;
}

/**
 * Monday weeks from 4 Jan 2027 through 30 Apr 2027. Last week is short.
 * @returns {{ start: string, end: string, days: string[] }[]}
 */
export function warmupWeeks() {
  const weeks = [];
  let cursor = WARMUP_START;
  while (cursor <= WARMUP_END) {
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const day = addDays(cursor, i);
      if (day > WARMUP_END) break;
      days.push(day);
    }
    weeks.push({ start: days[0], end: days[days.length - 1], days });
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

/**
 * @param {string} ymd
 * @param {Intl.DateTimeFormatOptions} [options]
 */
export function formatUtcDate(ymd, options = { day: 'numeric', month: 'short' }) {
  const [year, month, day] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/**
 * @param {string} ymd
 */
export function formatDayLabel(ymd) {
  return formatUtcDate(ymd, { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * @param {{ start: string, end: string }} week
 */
export function formatWeekLabel(week) {
  const start = formatUtcDate(week.start);
  const end = formatUtcDate(week.end);
  const year = week.end.slice(0, 4);
  if (week.start === week.end) return `${start} ${year}`;
  if (week.start.slice(5, 7) === week.end.slice(5, 7)) {
    return `${Number(week.start.slice(8, 10))}–${end} ${year}`;
  }
  return `${start} – ${end} ${year}`;
}

/**
 * @param {Record<string, number>} days
 * @param {string[]} weekDays
 */
export function weekHasEntries(days, weekDays) {
  return weekDays.some((day) => Object.prototype.hasOwnProperty.call(days, day));
}

/**
 * Unentered days count as 0 once the week has any entry.
 * @param {Record<string, number>} days
 * @param {string[]} weekDays
 */
export function weekTotal(days, weekDays) {
  if (!weekHasEntries(days, weekDays)) return 0;
  return weekDays.reduce((sum, day) => {
    const value = days[day];
    return sum + (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  }, 0);
}

/**
 * @param {unknown} raw
 * @returns {Record<string, number>}
 */
export function cleanDaysMap(raw) {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? /** @type {Record<string, unknown>} */ (raw).days &&
        typeof /** @type {Record<string, unknown>} */ (raw).days === 'object'
        ? /** @type {Record<string, unknown>} */ (/** @type {Record<string, unknown>} */ (raw).days)
        : /** @type {Record<string, unknown>} */ (raw)
      : {};
  /** @type {Record<string, number>} */
  const days = {};
  for (const [key, value] of Object.entries(source || {})) {
    const date = cleanYmd(key);
    const km = parseKm(value);
    if (!dateInWarmup(date) || km === null) continue;
    days[date] = km;
  }
  return days;
}

/**
 * @param {any} env
 * @returns {Promise<Record<string, number>>}
 */
export async function readWarmupDays(env) {
  const kv = env?.STATS;
  if (!kv || typeof kv.get !== 'function') return {};
  try {
    const raw = await kv.get(STORE_KEY);
    if (!raw) return {};
    return cleanDaysMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

/**
 * @param {any} env
 * @param {string} date
 * @param {number} km
 */
export async function saveWarmupDay(env, date, km) {
  const kv = env?.STATS;
  if (!kv || typeof kv.get !== 'function' || typeof kv.put !== 'function') {
    const error = new Error('Warm-up kilometres are not wired on the Worker yet.');
    error.code = 'E_WARMUP_KV';
    throw error;
  }
  const days = await readWarmupDays(env);
  days[date] = km;
  await kv.put(
    STORE_KEY,
    JSON.stringify({
      days,
      updatedAt: new Date().toISOString(),
    }),
  );
  return days;
}

async function requestCanEdit(request, env) {
  try {
    const { requestHasLooksAccess } = await import('./page-looks.js');
    return await requestHasLooksAccess(request, env);
  } catch {
    return false;
  }
}

/**
 * @param {Request} request
 * @param {any} env
 */
export async function handleWarmupKmRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/warmup-km' && url.pathname !== '/api/warmup-km/') {
    return null;
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        allow: 'GET, POST, OPTIONS',
      },
    });
  }

  if (request.method === 'GET') {
    const days = await readWarmupDays(env);
    return json({
      ok: true,
      start: WARMUP_START,
      end: WARMUP_END,
      aimMin: WEEK_AIM_MIN,
      aimMax: WEEK_AIM_MAX,
      days,
      canEdit: await requestCanEdit(request, env),
    });
  }

  if (request.method !== 'POST') {
    return json({ ok: false, error: 'POST that day’s kilometres.' }, 405);
  }

  if (!(await requestCanEdit(request, env))) {
    return json(
      {
        ok: false,
        error: 'Open Looks once while signed in, then you can add kilometres here.',
        code: 'E_LOOKS',
      },
      401,
    );
  }

  if (!(await underRateLimit(env, clientKey(request)))) {
    return json({ ok: false, error: 'Easy, rider. Wait a little, then try again.' }, 429);
  }

  const body = await readJson(request);
  const date = cleanYmd(body?.date);
  const km = parseKm(body?.km);
  if (!dateInWarmup(date)) {
    return json(
      { ok: false, error: 'Pick a day from 4 January 2027 through 30 April 2027.' },
      400,
    );
  }
  if (km === null) {
    return json({ ok: false, error: 'Type the kilometres for that day, from 0 to 400.' }, 400);
  }

  try {
    const days = await saveWarmupDay(env, date, km);
    return json({ ok: true, date, km, days });
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : '';
    if (code === 'E_WARMUP_KV') {
      return json(
        { ok: false, error: 'Warm-up kilometres are not wired on the Worker yet.', code },
        503,
      );
    }
    console.error('warmup km save failed', error);
    return json({ ok: false, error: 'Could not save that day just now.' }, 502);
  }
}
