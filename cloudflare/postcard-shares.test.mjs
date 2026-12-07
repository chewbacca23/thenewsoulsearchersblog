import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { looksSetCookie, looksToken } from './page-looks.js';
import { fillLooksInHtml } from './page-looks.js';
import {
  handlePostcardSharesRequest,
  listPostcardSends,
  parseShareBody,
  placeFromShareRequest,
  postcardSharesListHtml,
  validateShare,
} from './postcard-shares.js';

describe('parseShareBody and validateShare', () => {
  it('trims fields and keeps a clean slug', () => {
    const fields = parseShareBody({
      slug: '  Coast-Road!!  ',
      title: '  Coast road  ',
      path: 'postcard/coast-road',
      website: '',
    });
    assert.equal(fields.slug, 'coast-road');
    assert.equal(fields.title, 'Coast road');
    assert.equal(fields.path, '/postcard/coast-road');
    assert.equal(validateShare(fields), '');
  });

  it('asks for a postcard when empty', () => {
    assert.match(validateShare(parseShareBody({})), /missing postcard/i);
  });

  it('keeps who and the card, and drops a place or email the browser claims', () => {
    const fields = parseShareBody({
      slug: 'nice',
      title: 'Nice',
      who: '  <b>Hanna</b>  ',
      card: 'The sea was gold. <script>alert(1)</script>',
      city: 'Spoof City',
      where: 'Spoof',
      email: 'secret@example.com',
    });
    assert.equal(fields.who, 'Hanna');
    assert.equal(fields.card, 'The sea was gold. alert(1)');
    assert.equal(fields.city, undefined);
    assert.equal(fields.where, undefined);
    assert.equal(fields.email, undefined);
  });
});

describe('postcardSharesListHtml', () => {
  it('shows an empty line when nothing is shared yet', () => {
    assert.match(postcardSharesListHtml([]), /no postcards sent/i);
  });

  it('lists newest rides with a date', () => {
    const html = postcardSharesListHtml([
      {
        title: 'Coast road',
        path: '/postcard/coast-road',
        at: '2026-10-15T12:00:00.000Z',
      },
    ]);
    assert.match(html, /Coast road/);
    assert.match(html, /href="\/postcard\/coast-road"/);
    assert.match(html, /15 Oct 2026|Oct/);
    assert.doesNotMatch(html, /looks-recent-meta/);
    assert.doesNotMatch(html, /postcard-sent-card/);
  });

  it('shows who, where, when, and the card, newest first', () => {
    const html = postcardSharesListHtml(
      [
        {
          title: 'Coast road',
          path: '/postcard/coast-road',
          at: '2026-10-15T12:00:00.000Z',
          who: 'Marc',
          where: 'Berlin, Germany',
          card: 'The sea was gold.',
        },
      ],
      [
        {
          who: 'Hanna',
          title: 'Cologne',
          path: '/postcard/christoph',
          card: 'A coffee.',
          at: '2026-09-12T00:00:00.000Z',
        },
      ],
    );
    const marc = html.indexOf('Marc');
    const hanna = html.indexOf('Hanna');
    assert.ok(marc >= 0 && hanna > marc);
    assert.match(html, /Berlin, Germany/);
    assert.match(html, /The sea was gold/);
    assert.match(html, /A coffee/);
    assert.match(html, /12 Sept? 2026/);
    const rows = listPostcardSends(
      [{ title: 'Later', at: '2026-11-01T00:00:00.000Z' }],
      [{ title: 'Earlier', at: '2026-01-01T00:00:00.000Z' }],
    );
    assert.equal(rows[0].title, 'Later');
    assert.equal(rows[1].title, 'Earlier');
  });
});

describe('handlePostcardSharesRequest', () => {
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

  it('public GET only says ok', async () => {
    const res = await handlePostcardSharesRequest(
      new Request('https://thenewsoulsearchers.de/api/postcard-shares'),
      { STATS: memoryKv() },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.shares, undefined);
  });

  it('discards honeypot posts', async () => {
    const kv = memoryKv();
    const res = await handlePostcardSharesRequest(
      new Request('https://thenewsoulsearchers.de/api/postcard-shares', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          slug: 'coast-road',
          title: 'Coast road',
          website: 'http://spam.example',
        }),
      }),
      { STATS: memoryKv() },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.via, 'discard');
    assert.equal(kv._store['postcard-shares:list'], undefined);
  });

  it('saves a share on POST', async () => {
    const kv = memoryKv();
    const res = await handlePostcardSharesRequest(
      new Request('https://thenewsoulsearchers.de/api/postcard-shares', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          slug: 'coast-road',
          title: 'Coast road',
          path: '/postcard/coast-road',
        }),
      }),
      {
        STATS: kv,
        // deliverContact will fail without Resend; save should still succeed
      },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.share.slug, 'coast-road');
    assert.equal(data.share.title, 'Coast road');
    const stored = JSON.parse(kv._store['postcard-shares:list']);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].slug, 'coast-road');
  });

  it('keeps sender place on the desk and off the public reply', async () => {
    const kv = memoryKv();
    const res = await handlePostcardSharesRequest(
      new Request('https://thenewsoulsearchers.de/api/postcard-shares', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          slug: 'nice',
          title: 'Nice',
          path: '/postcard/nice',
          who: 'Hanna',
          card: 'The sea was gold.',
          city: 'Spoof City',
          where: 'Spoof',
          email: 'secret@example.com',
        }),
      }),
      { STATS: kv },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.share.title, 'Nice');
    assert.equal(data.share.who, undefined);
    assert.equal(data.share.card, undefined);
    assert.equal(data.share.where, undefined);
    assert.equal(data.share.email, undefined);
    const stored = JSON.parse(kv._store['postcard-shares:list']);
    assert.equal(stored[0].who, 'Hanna');
    assert.equal(stored[0].card, 'The sea was gold.');
    assert.equal(stored[0].city, undefined);
    assert.equal(stored[0].where, undefined);
    assert.equal(stored[0].email, undefined);
    assert.equal(JSON.stringify(stored).includes('secret@example.com'), false);
    assert.equal(JSON.stringify(stored).includes('Spoof'), false);
  });

  it('records the edge city when the request has one', async () => {
    const place = await placeFromShareRequest({
      cf: { city: 'Berlin', country: 'DE' },
      headers: { get() { return ''; } },
      url: 'https://thenewsoulsearchers.de/api/postcard-shares',
    });
    assert.equal(place.city, 'Berlin');
    assert.equal(place.country, 'DE');
    assert.equal(place.where, 'Berlin, Germany');
    assert.equal(place.ip, undefined);
  });

  it('fills the desk from live sends and the wall', () => {
    const wall = JSON.stringify([
      {
        who: 'Hanna',
        title: 'Cologne',
        path: '/postcard/christoph',
        card: 'A coffee.',
        at: '2026-09-12T00:00:00.000Z',
      },
    ]);
    const html = fillLooksInHtml(
      `<span data-postcard-shares-count>—</span>
       <ol data-postcard-shares-list><li class="empty">x</li></ol>
       <script type="application/json" data-postcard-wall-json>${wall}</script>`,
      {},
      [],
      [
        {
          title: 'Coast road',
          path: '/postcard/coast-road',
          at: '2026-10-15T12:00:00.000Z',
          who: 'Marc',
          where: 'Berlin, Germany',
          card: 'The sea was gold.',
        },
      ],
    );
    assert.match(html, /data-postcard-shares-count[^>]*>2</);
    assert.ok(html.indexOf('Marc') < html.indexOf('Hanna'));
    assert.match(html, /Berlin, Germany/);
    assert.match(html, /The sea was gold/);
    assert.match(html, /A coffee/);
  });

  it('private GET returns shares with looks cookie', async () => {
    const secret = 'test-looks-secret';
    const token = await looksToken(secret);
    const cookie = looksSetCookie(token, { secure: false }).split(';')[0];
    const list = [
      {
        id: 'a1',
        slug: 'coast-road',
        title: 'Coast road',
        path: '/postcard/coast-road',
        at: '2026-10-15T12:00:00.000Z',
      },
    ];
    const kv = memoryKv({
      'postcard-shares:list': JSON.stringify(list),
    });
    const res = await handlePostcardSharesRequest(
      new Request('https://thenewsoulsearchers.de/api/postcard-shares', {
        headers: { cookie },
      }),
      {
        STATS: kv,
        LOOKS_DESK_SECRET: secret,
      },
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.private, true);
    assert.equal(data.count, 1);
    assert.equal(data.shares[0].title, 'Coast road');
  });
});
