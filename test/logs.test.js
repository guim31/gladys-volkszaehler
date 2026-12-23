// -----------------------------------------------------------------------------
// The logs the Gladys supervisor keeps: at the info level, only the life
// cycle. A normal reading cycle (reads, states, scene events, values sent)
// writes nothing; a failure that repeats at every read writes one line, then
// one when it heals; an API key never appears. The SDK logger writes
// debug/info with console.log, warn/error with console.error, at the level of
// LOG_LEVEL read on every line.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UUIDS, createDevices, createWorld } from './helpers/world.js';

/** The lines written at `LOG_LEVEL` from now on. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const lines = [];
  for (const stream of ['log', 'error']) {
    t.mock.method(console, stream, (...args) => lines.push(args.join(' ')));
  }
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}

async function world(t) {
  const w = await createWorld();
  t.after(() => w.app.stop());
  await createDevices(w);
  return w;
}

test('a normal cycle writes nothing: reads, states, scene events, values sent', async (t) => {
  const w = await world(t);
  const lines = captureLogs(t);
  for (let read = 0; read < 30; read += 1) {
    w.clock.advance(60_000);
    // Most channels stop after a while (scene events), the cellar keeps changing.
    w.vz.set(UUIDS.cellar, 10 + read, w.clock.now());
    await w.hub.pollNow();
    await w.fake.sceneAction('add_value', { channel: UUIDS.private, value: String(read) });
    await w.fake.sceneAction('read_consumption', {
      device: `${w.fake.discoveredDevices[0].external_id}`,
      period: 'today',
    });
  }
  assert.ok(w.fake.sceneEvents.length > 0);
  assert.deepEqual(lines, []);
});

test('an outage writes one line, its end another', async (t) => {
  const w = await world(t);
  const lines = captureLogs(t);
  w.vz.failure = 'down';
  for (let read = 0; read < 5; read += 1) {
    await w.hub.pollNow();
  }
  w.vz.failure = null;
  await w.hub.pollNow();
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines[0], /192\.0\.2\.10:8080: no answer \(ECONNREFUSED\)/);
  assert.match(lines[1], /answers again/);
});

test('Volkszähler answering again is one line; the connection test one more', async (t) => {
  const w = await world(t);
  const lines = captureLogs(t);
  await w.fake.action('test_connection', {});
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /Connection test: 10 channels/);
});
