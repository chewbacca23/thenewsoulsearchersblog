/**
 * Spring 2027 sign-in — Freiburg to Nice.
 * POST /api/spring  { name, email, from, coming: true, note?, company? }
 * GET  /api/spring  → { ok, count } publicly. Full list only with the looks cookie.
 * DELETE /api/spring { id } with the looks cookie.
 *
 * Names and emails stay off the public page. Henrik sees who signed in.
 */

import { cleanEmail, cleanLine, deliverContact } from './contact-mail.js';

export const SPRING_LIST_KEY = 'spring:riders';
export const SPRING_STORE_LIMIT = 200;
export const MAX_SPRING_NAME = 80;
export const MAX_SPRING_NOTE = 500;
const RATE_WINDOW_SEC = 60 * 60;
const RATE_MAX = 6;

export const SPRING_STARTS = [
  'Berlin, on the train',
  'Cologne',
  'Freiburg',
  'Somewhere further south',
  'Not sure yet',
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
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
  return `spring:rate:${ip}:${cf.colo || 'xx'}`;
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

function comingYes(value) {
  return value === true || value === 'yes' || value === 'true' || value === 'on';
}

/**
 * @param {unknown} body
 */
export function parseSpringBody(body) {
  const data = body && typeof body === 'object' ? body : {};
  const from = cleanLine(data.from, 80);
  return {
    name: cleanLine(data.name, MAX_SPRING_NAME),
    email: cleanEmail(data.email).toLowerCase(),
    from: SPRING_STARTS.includes(from) ? from : '',
    note: cleanLine(data.note, MAX_SPRING_NOTE),
    coming: comingYes(data.coming),
    company: cleanLine(data.company || data.website, 80),
  };
}

/**
 * @param {{ name: string, email: string, from: string, coming: boolean }} fields
 */
export function validateSpringRider(fields) {
  if (!fields.coming) return 'Sign in only counts if you are coming with us.';
  if (!fields.name) return 'Please add your name.';
  if (!fields.email) return 'Please add a real email.';
  if (!fields.from) return 'Say where you would start from.';
  return '';
}

/**
 * @param {any} env
 */
export async function readSpringRiders(env) {
  const kv = env?.STATS;
  if (!kv || typeof kv.get !== 'function') return [];
  try {
    const raw = await kv.get(SPRING_LIST_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function kvMissing() {
  const err = new Error('Spring sign-in is not wired.');
  // @ts-expect-error code
  err.code = 'E_SPRING_KV';
  return err;
}

/**
 * @param {any} env
 * @param {{ name: string, email: string, from: string, note: string }} fields
 */
export async function saveSpringRider(env, fields) {
  const kv = env?.STATS;
  if (!kv || typeof kv.get !== 'function' || typeof kv.put !== 'function') throw kvMissing();

  const email = fields.email.toLowerCase();
  const list = await readSpringRiders(env);
  const already = list.find(
    (item) => item && String(item.email || '').toLowerCase() === email,
  );
  const at = new Date().toISOString();
  if (already) {
    already.name = fields.name || already.name;
    already.from = fields.from;
    already.note = fields.note;
    already.at = at;
    await kv.put(SPRING_LIST_KEY, JSON.stringify(list));
    return { entry: already, created: false };
  }

  const entry = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    name: fields.name,
    email,
    from: fields.from,
    note: fields.note,
    at,
  };
  const next = [entry, ...list].slice(0, SPRING_STORE_LIMIT);
  await kv.put(SPRING_LIST_KEY, JSON.stringify(next));
  return { entry, created: true };
}

/**
 * @param {any} env
 * @param {{ id?: string }} fields
 */
export async function removeSpringRider(env, fields) {
  const kv = env?.STATS;
  if (!kv || typeof kv.get !== 'function' || typeof kv.put !== 'function') throw kvMissing();
  const id = cleanLine(fields?.id, 80);
  if (!id) {
    const err = new Error('Missing rider.');
    // @ts-expect-error code
    err.code = 'E_SPRING_MISSING';
    throw err;
  }
  const list = await readSpringRiders(env);
  const next = list.filter((item) => !item || String(item.id || '') !== id);
  if (next.length === list.length) return { removed: false, count: list.length };
  await kv.put(SPRING_LIST_KEY, JSON.stringify(next));
  return { removed: true, count: next.length };
}

/**
 * @param {any} env
 * @param {{ name: string, email: string, from: string, note: string }} fields
 * @param {boolean} created
 */
export async function notifySpringRider(env, fields, created) {
  const line = created
    ? 'Signed in for the spring ride. They are coming.'
    : 'Signed in again for the spring ride. Still coming.';
  await deliverContact(env, {
    name: fields.name,
    email: fields.email,
    message: [
      'Spring 2027 — Freiburg to Nice',
      '',
      line,
      `Name: ${fields.name}`,
      `Email: ${fields.email}`,
      `Starts from: ${fields.from}`,
      fields.note ? '' : null,
      fields.note || null,
      '',
      'The list is on Looks and Members. Names stay off the public page.',
    ]
      .filter((part) => part != null)
      .join('\n'),
  });
}

async function looksAccess(request, env) {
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
export async function handleSpringRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/spring' && url.pathname !== '/api/spring/') return null;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
        'access-control-allow-headers': 'content-type',
      },
    });
  }

  if (request.method === 'GET') {
    const riders = await readSpringRiders(env);
    if (!(await looksAccess(request, env))) {
      return json({ ok: true, count: riders.length });
    }
    return json({ ok: true, private: true, count: riders.length, riders });
  }

  if (request.method === 'DELETE') {
    if (!(await looksAccess(request, env))) {
      return json({ ok: false, error: 'Private for Henrik.' }, 401);
    }
    const body = await readJson(request);
    try {
      const result = await removeSpringRider(env, { id: body?.id });
      return json({
        ok: true,
        removed: result.removed,
        count: result.count,
      });
    } catch (error) {
      const code = error && typeof error === 'object' ? error.code : '';
      if (code === 'E_SPRING_KV') {
        return json({ ok: false, error: 'Sign-in is not wired on the Worker yet.', code }, 503);
      }
      if (code === 'E_SPRING_MISSING') {
        return json({ ok: false, error: 'Pick a rider to remove.' }, 400);
      }
      console.error('spring delete failed', error);
      return json({ ok: false, error: 'Could not remove just now.' }, 502);
    }
  }

  if (request.method !== 'POST') {
    return json({ ok: false, error: 'Sign in with your name, or read the count.' }, 405);
  }

  if (!(await underRateLimit(env, clientKey(request)))) {
    return json({ ok: false, error: 'Easy, rider. Wait a little, then try again.' }, 429);
  }

  const fields = parseSpringBody(await readJson(request));
  if (fields.company) return json({ ok: true, via: 'discard' });

  const problem = validateSpringRider(fields);
  if (problem) return json({ ok: false, error: problem }, 400);

  try {
    const saved = await saveSpringRider(env, fields);
    try {
      await notifySpringRider(env, fields, saved.created);
    } catch (mailErr) {
      console.error('spring notify failed', mailErr);
    }
    return json({
      ok: true,
      created: saved.created,
      message: saved.created
        ? 'You are signed in. Your name is on the ride.'
        : 'You were already signed in. Your name is still on the ride.',
    });
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : '';
    if (code === 'E_SPRING_KV') {
      return json({ ok: false, error: 'Sign-in is not wired on the Worker yet.', code }, 503);
    }
    console.error('spring save failed', error);
    return json({ ok: false, error: 'Could not sign you in just now.' }, 502);
  }
}
