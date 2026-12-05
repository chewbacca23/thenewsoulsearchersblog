import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { looksSetCookie, looksToken } from './page-looks.js';
import {
  handleStoodPlacesRequest,
  parsePathStops,
  parseStoodBody,
  validateStood,
} from './stood-places.js';

describe('parsePathStops', () => {
  it('splits comma and arrow stops', () => {
    assert.deepEqual(parsePathStops('Perth, Albany → Adelaide, Melbourne'), [
      'Perth',
      'Albany',
      'Adelaide',
      'Melbourne',
    ]);
  });
});

describe('parseStoodBody and validateStood', () => {
  it('reads place, when, and two lines', () => {
    const fields = parseStoodBody({
      place: '  Mallorca  ',
      when: '2008 – 2015',
      note: '  Salt and climbs.  ',
      detail: '  With the boys.  ',
      website: '',
    });
    assert.equal(fields.place, 'Mallorca');
    assert.equal(fields.when, '2008 – 2015');
    assert.equal(fields.note, 'Salt and climbs.');
    assert.equal(fields.detail, 'With the boys.');
    assert.equal(validateStood(fields), '');
  });

  it('accepts a ride line with two stops', () => {
    const fields = parseStoodBody({
      place: 'Perth to Melbourne',
      path: 'Perth, Esperance, Adelaide, Melbourne',
    });
    assert.equal(fields.stops.length, 4);
    assert.equal(validateStood(fields), '');
  });

  it('asks for a place name', () => {
    assert.match(validateStood(parseStoodBody({})), /place name/i);
  });
});

describe('handleStoodPlacesRequest', () => {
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

  it('public GET lists places and routes', async () => {
    const res = await handleStoodPlacesRequest(
      new Request('https://thenewsoulsearchers.de/api/stood-places'),
      {
        STATS: memoryKv({
          'stood-places:list': JSON.stringify([
            {
              id: '1',
              place: 'Mallorca',
              when: '2008-2015',
              note: 'Salt',
              detail: '',
              lat: 39.6,
              lng: 2.9,
              at: '2026-10-16T12:00:00.000Z',
            },
          ]),
          'stood-routes:list': JSON.stringify([
            {
              id: 'r1',
              title: 'Perth to Melbourne',
              points: [
                { name: 'Perth', lat: -31.95, lng: 115.86 },
                { name: 'Melbourne', lat: -37.81, lng: 144.96 },
              ],
            },
          ]),
        }),
      },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.places[0].place, 'Mallorca');
    assert.equal(data.routes[0].title, 'Perth to Melbourne');
  });

  it('refuses POST without looks cookie', async () => {
    const res = await handleStoodPlacesRequest(
      new Request('https://thenewsoulsearchers.de/api/stood-places', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ place: 'Mallorca' }),
      }),
      { STATS: memoryKv(), LOOKS_DESK_SECRET: 'secret' },
    );
    assert.equal(res.status, 401);
  });

  it('saves a place with looks cookie', async () => {
    const secret = 'test-stood-secret';
    const token = await looksToken(secret);
    const cookie = looksSetCookie(token, { secure: false }).split(';')[0];
    const kv = memoryKv();
    const res = await handleStoodPlacesRequest(
      new Request('https://thenewsoulsearchers.de/api/stood-places', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          place: 'Testville Nowhereland XYZ',
          when: '2024-01-01',
          note: 'First line',
          detail: 'Second line',
        }),
      }),
      { STATS: kv, LOOKS_DESK_SECRET: secret },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.kind, 'place');
    assert.equal(data.place.place, 'Testville Nowhereland XYZ');
  });

  it('removes a ride line with looks cookie', async () => {
    const secret = 'test-stood-secret';
    const token = await looksToken(secret);
    const cookie = looksSetCookie(token, { secure: false }).split(';')[0];
    const kv = memoryKv({
      'stood-routes:list': JSON.stringify([
        {
          id: 'ride1',
          title: 'Perth to Melbourne',
          points: [
            { name: 'Perth', lat: -31.95, lng: 115.86 },
            { name: 'Melbourne', lat: -37.81, lng: 144.96 },
          ],
        },
      ]),
    });
    const res = await handleStoodPlacesRequest(
      new Request('https://thenewsoulsearchers.de/api/stood-places', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ action: 'remove', kind: 'route', id: 'ride1' }),
      }),
      { STATS: kv, LOOKS_DESK_SECRET: secret },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.removed, true);
    assert.deepEqual(JSON.parse(kv._store['stood-routes:list']), []);
  });
});
