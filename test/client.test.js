// -----------------------------------------------------------------------------
// The HTTP client against the recorded answers of the middleware: where the
// middleware is, one UUID or several, and the error kinds.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_KINDS, VzClient, middlewareRoots } from '../src/vz/client.js';
import { BASE_URL, FakeVz, UUIDS } from './helpers/fakeVz.js';

const client = (vz, url = BASE_URL) => new VzClient({ url, request: vz.request });

async function kindOf(promise) {
  try {
    await promise;
  } catch (err) {
    return err.kind;
  }
  return null;
}

test('the candidate roots of the middleware', () => {
  assert.deepEqual(middlewareRoots('http://h'), ['http://h', 'http://h/middleware.php']);
  assert.deepEqual(middlewareRoots('http://h/vz/middleware.php'), [
    'http://h/vz/middleware.php',
    'http://h/vz',
  ]);
});

test('the Docker image at its root, a classic install under /middleware.php', async () => {
  const docker = client(new FakeVz());
  assert.equal((await docker.channels()).length, 10);
  assert.equal(docker.root, BASE_URL);
  const classic = client(new FakeVz({ root: 'classic' }));
  assert.equal((await classic.channels()).length, 10);
  assert.equal(classic.root, `${BASE_URL}/middleware.php`);
});

test('one UUID answers an object, several a list: both read as a list', async () => {
  const vz = new FakeVz();
  const c = client(vz);
  assert.equal((await c.latest([UUIDS.cellar])).length, 1);
  assert.equal((await c.latest([UUIDS.cellar, UUIDS.meter])).length, 2);
  assert.deepEqual(await c.latest([]), []);
  assert.ok(
    vz.requests.at(-1).url.includes(`uuid[]=${UUIDS.cellar}&uuid[]=${UUIDS.meter}&from=now`),
  );
  assert.equal((await c.raw([UUIDS.meter]))[0].tuples[0][1], 12345928);
  assert.equal(await c.consumption(UUIDS.s0, 1, 2), 1610);
});

test('many channels: 50 UUIDs per request at most, the answers joined', async () => {
  const urls = [];
  const many = Array.from(
    { length: 120 },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  );
  const c = new VzClient({
    url: BASE_URL,
    request: async (url) => {
      urls.push(url);
      const uuids = new URLSearchParams(url.split('?')[1]).getAll('uuid[]');
      return {
        status: 200,
        body: JSON.stringify({ version: '0.3', data: uuids.map((uuid) => ({ uuid, tuples: [] })) }),
      };
    },
  });
  const list = await c.latest(many);
  assert.deepEqual(
    list.map((d) => d.uuid),
    many,
  );
  assert.equal(urls.length, 3);
  assert.ok(urls.every((url) => url.length < 4000));
});

test('a group, an unknown UUID, a channel without consumption', async () => {
  const c = client(new FakeVz());
  const group = await c.entity(UUIDS.group);
  assert.equal(group.children.length, 2);
  const unknown = '00000000-0000-0000-0000-000000000000';
  assert.equal(await kindOf(c.entity(unknown)), ERROR_KINDS.UNKNOWN_UUID);
  // One unknown UUID fails a request for several.
  assert.equal(await kindOf(c.latest([UUIDS.cellar, unknown])), ERROR_KINDS.UNKNOWN_UUID);
  assert.equal(await kindOf(c.latest([UUIDS.group])), ERROR_KINDS.REFUSED);
  assert.equal(await kindOf(c.consumption(UUIDS.cellar, 1, 2)), ERROR_KINDS.REFUSED);
});

test('no answer, an HTML page, an HTTP error', async () => {
  const vz = new FakeVz();
  vz.failure = 'down';
  assert.equal(await kindOf(client(vz).channels()), ERROR_KINDS.UNREACHABLE);
  vz.failure = 'html';
  assert.equal(await kindOf(client(vz).channels()), ERROR_KINDS.NOT_VOLKSZAEHLER);
  const http = new VzClient({
    url: BASE_URL,
    request: async () => ({ status: 503, body: '{"version":"0.3"}' }),
  });
  assert.equal(await kindOf(http.channels()), ERROR_KINDS.HTTP);
});

test('a value added: POST form, the timestamp in ms', async () => {
  const vz = new FakeVz();
  await client(vz).addValue(UUIDS.private, 21.5, 1798040939000);
  assert.deepEqual(vz.requests.at(-1), {
    url: `${BASE_URL}/data/${UUIDS.private}.json`,
    method: 'POST',
    body: 'ts=1798040939000&value=21.5',
  });
});
