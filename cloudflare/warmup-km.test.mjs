import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { looksSetCookie, looksToken } from './page-looks.js';
import {
  WARMUP_END,
  WARMUP_START,
  cleanDaysMap,
  dateInWarmup,
  handleWarmupKmRequest,
  parseKm,
  formatWeekLabel,
  warmupWeeks,
  weekHasEntries,
  weekTotal,
} from './warmup-km.js';

function memoryKv(start = {}) {
  const store = { ...start };
  return {
    async get(key) {
      return store[key] ?? null;
    },
    async put(key, value) {
      store[key] = value;
    },
    _store: store,
  };
}

describe('warmup weeks', () => {
  it('starts on Monday 4 January 2027 and ends on 30 April 2027', () => {
    const weeks = warmupWeeks();
    assert.equal(weeks[0].start, WARMUP_START);
    assert.equal(weeks[0].days.length, 7);
    assert.equal(weeks.at(-1).end, WARMUP_END);
    assert.equal(weeks.every((week) => week.days.length > 0), true);
    assert.equal(dateInWarmup('2027-01-03'), false);
    assert.equal(dateInWarmup('2027-05-01'), false);
    assert.equal(formatWeekLabel(weeks[0]), '4–10 Jan 2027');
    assert.equal(formatWeekLabel(weeks.at(-1)), '26–30 Apr 2027');
  });

  it('keeps empty weeks at zero and sums only entered days', () => {
    const week = warmupWeeks()[0].days;
    assert.equal(weekHasEntries({}, week), false);
    assert.equal(weekTotal({}, week), 0);
    const days = { '2027-01-04': 42, '2027-01-06': 18.5 };
    assert.equal(weekHasEntries(days, week), true);
    assert.equal(weekTotal(days, week), 60.5);
    assert.equal(weekTotal(days, warmupWeeks()[1].days), 0);
  });
});

describe('parseKm and cleanDaysMap', () => {
  it('accepts a rest day and refuses invented junk', () => {
    assert.equal(parseKm(0), 0);
    assert.equal(parseKm('42,5'), 42.5);
    assert.equal(parseKm(-1), null);
    assert.equal(parseKm(401), null);
    assert.equal(parseKm(''), null);
    assert.deepEqual(cleanDaysMap({ days: { '2027-01-04': 12, '2026-12-30': 99, junk: 3 } }), {
      '2027-01-04': 12,
    });
  });
});

describe('handleWarmupKmRequest', () => {
  it('public GET starts empty and cannot edit', async () => {
    const res = await handleWarmupKmRequest(
      new Request('https://thenewsoulsearchers.de/api/warmup-km'),
      { STATS: memoryKv() },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.deepEqual(data.days, {});
    assert.equal(data.canEdit, false);
    assert.equal(data.start, WARMUP_START);
  });

  it('refuses POST without looks cookie', async () => {
    const res = await handleWarmupKmRequest(
      new Request('https://thenewsoulsearchers.de/api/warmup-km', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: '2027-01-04', km: 40 }),
      }),
      { STATS: memoryKv(), LOOKS_DESK_SECRET: 'secret' },
    );
    assert.equal(res.status, 401);
  });

  it('saves a day with the looks cookie and leaves other weeks empty', async () => {
    const secret = 'test-warmup-secret';
    const token = await looksToken(secret);
    const cookie = looksSetCookie(token, { secure: false }).split(';')[0];
    const kv = memoryKv();
    const res = await handleWarmupKmRequest(
      new Request('https://thenewsoulsearchers.de/api/warmup-km', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ date: '2027-01-04', km: 42 }),
      }),
      { STATS: kv, LOOKS_DESK_SECRET: secret },
    );
    assert.equal(res.status, 200);
    const saved = await res.json();
    assert.equal(saved.ok, true);
    assert.equal(saved.km, 42);

    const listed = await handleWarmupKmRequest(
      new Request('https://thenewsoulsearchers.de/api/warmup-km', {
        headers: { cookie },
      }),
      { STATS: kv, LOOKS_DESK_SECRET: secret },
    );
    const data = await listed.json();
    assert.equal(data.canEdit, true);
    assert.equal(data.days['2027-01-04'], 42);
    assert.equal(data.days['2027-01-11'], undefined);
  });

  it('refuses a day before the warm-up starts', async () => {
    const secret = 'test-warmup-secret';
    const token = await looksToken(secret);
    const cookie = looksSetCookie(token, { secure: false }).split(';')[0];
    const res = await handleWarmupKmRequest(
      new Request('https://thenewsoulsearchers.de/api/warmup-km', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ date: '2026-12-30', km: 10 }),
      }),
      { STATS: memoryKv(), LOOKS_DESK_SECRET: secret },
    );
    assert.equal(res.status, 400);
  });
});
