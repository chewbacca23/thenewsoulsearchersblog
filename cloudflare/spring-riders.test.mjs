import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  handleSpringRequest,
  parseSpringBody,
  SPRING_LIST_KEY,
  validateSpringRider,
} from './spring-riders.js';
import { looksSetCookie, looksToken } from './page-looks.js';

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

function post(body) {
  return new Request('https://thenewsoulsearchers.de/api/spring', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const rider = {
  name: 'Lars',
  email: 'lars@example.com',
  from: 'Cologne',
  coming: true,
  note: 'I will bring the second croissant.',
};

describe('validateSpringRider', () => {
  it('asks for a real yes', () => {
    const fields = parseSpringBody({ ...rider, coming: false });
    assert.match(validateSpringRider(fields), /coming/i);
  });

  it('keeps a clean sign-in', () => {
    const fields = parseSpringBody({ ...rider, email: ' Lars@Example.COM ' });
    assert.equal(fields.email, 'lars@example.com');
    assert.equal(validateSpringRider(fields), '');
  });
});

describe('handleSpringRequest', () => {
  it('saves a rider and hides the list from the public', async () => {
    const env = { STATS: memoryKv() };
    const saved = await handleSpringRequest(post(rider), env);
    const body = await saved.json();
    assert.equal(saved.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.created, true);

    const again = await handleSpringRequest(
      post({ ...rider, email: 'LARS@example.com', from: 'Freiburg' }),
      env,
    );
    assert.equal((await again.json()).created, false);

    const list = JSON.parse(env.STATS._store[SPRING_LIST_KEY]);
    assert.equal(list.length, 1);
    assert.equal(list[0].from, 'Freiburg');

    const pub = await handleSpringRequest(
      new Request('https://thenewsoulsearchers.de/api/spring'),
      env,
    );
    const publicBody = await pub.json();
    assert.equal(publicBody.count, 1);
    assert.equal(publicBody.riders, undefined);
  });

  it('refuses a maybe', async () => {
    const res = await handleSpringRequest(post({ ...rider, coming: false }), {
      STATS: memoryKv(),
    });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /coming/i);
  });

  it('discards a honeypot', async () => {
    const res = await handleSpringRequest(post({ ...rider, company: 'spam' }), {
      STATS: memoryKv(),
    });
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.via, 'discard');
  });

  it('shows the names only with the looks cookie', async () => {
    const secret = 'test-looks-secret';
    const token = await looksToken(secret);
    const cookie = looksSetCookie(token, { secure: false }).split(';')[0];
    const env = {
      STATS: memoryKv({
        [SPRING_LIST_KEY]: JSON.stringify([
          {
            id: 'abc',
            name: 'Lars',
            email: 'lars@example.com',
            from: 'Cologne',
            note: '',
            at: '2026-12-11T12:00:00.000Z',
          },
        ]),
      }),
      GITHUB_OAUTH_CLIENT_SECRET: secret,
    };

    const locked = await handleSpringRequest(
      new Request('https://thenewsoulsearchers.de/api/spring'),
      env,
    );
    assert.equal((await locked.json()).riders, undefined);

    const open = await handleSpringRequest(
      new Request('https://thenewsoulsearchers.de/api/spring', { headers: { cookie } }),
      env,
    );
    const data = await open.json();
    assert.equal(data.private, true);
    assert.equal(data.riders[0].email, 'lars@example.com');

    const denied = await handleSpringRequest(
      new Request('https://thenewsoulsearchers.de/api/spring', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'abc' }),
      }),
      env,
    );
    assert.equal(denied.status, 401);

    const removed = await handleSpringRequest(
      new Request('https://thenewsoulsearchers.de/api/spring', {
        method: 'DELETE',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'abc' }),
      }),
      env,
    );
    assert.equal((await removed.json()).count, 0);
  });
});
