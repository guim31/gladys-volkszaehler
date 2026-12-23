// -----------------------------------------------------------------------------
// The configuration as typed by the user: the address in every form it is
// copied in, the UUIDs (channels or groups), the selects, the defaults.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseServerUrl, parseUuids } from '../src/config.js';

test('the address: bare host, port, frontend page or middleware', () => {
  assert.equal(parseServerUrl('192.0.2.10'), 'http://192.0.2.10');
  assert.equal(parseServerUrl(' vz.local:8080/ '), 'http://vz.local:8080');
  assert.equal(parseServerUrl('http://192.0.2.10/index.html?uuid[]=abc'), 'http://192.0.2.10');
  assert.equal(parseServerUrl('https://example.com/vz/frontend/'), 'https://example.com/vz');
  assert.equal(
    parseServerUrl('http://192.0.2.10/volkszaehler.org/htdocs/middleware.php'),
    'http://192.0.2.10/volkszaehler.org/htdocs/middleware.php',
  );
  for (const bad of [
    '',
    '   ',
    'ftp://192.0.2.10',
    'http://user:secret@192.0.2.10',
    'http://',
    42,
  ]) {
    assert.equal(parseServerUrl(bad), null, String(bad));
  }
});

test('the UUIDs: any separator and case, duplicates dropped, the rest reported', () => {
  const a = '78bec1cc-7e55-4616-a876-52f49fecc269';
  const b = '695112f1-ac6e-4e23-9397-74b6417bdef5';
  assert.deepEqual(parseUuids(`${a},${b.toUpperCase()}; ${a}\n nope`), {
    uuids: [a, b],
    invalid: ['nope'],
  });
  assert.deepEqual(parseUuids(undefined), { uuids: [], invalid: [] });
});

test('normalized configuration: defaults, selects, invalid address flagged', () => {
  const config = normalizeConfig({});
  assert.deepEqual(config, {
    url: null,
    urlInvalid: false,
    channels: [],
    production: [],
    invalidUuids: [],
    pollIntervalMs: 30_000,
    staleAfterMs: 15 * 60_000,
    language: 'fr',
  });
  assert.equal(DEFAULT_CONFIG.language, 'fr');
  const typed = normalizeConfig({
    url: 'ftp://x',
    poll_interval: 10,
    stale_after: '1440',
    language: 'de',
    production: 'x',
  });
  assert.equal(typed.urlInvalid, true);
  assert.equal(typed.pollIntervalMs, 10_000);
  assert.equal(typed.staleAfterMs, 1440 * 60_000);
  assert.equal(typed.language, 'de');
  assert.deepEqual(typed.invalidUuids, ['x']);
  assert.equal(normalizeConfig({ poll_interval: '7', language: 'it' }).pollIntervalMs, 30_000);
  assert.equal(normalizeConfig(null).language, 'fr');
});
