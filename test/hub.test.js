// -----------------------------------------------------------------------------
// The hub against a fake middleware answering what the volkszaehler/volkszaehler
// image answered: discovery (public channels, UUIDs, groups), units, meter
// readings, states (changes only, heartbeat, stopped channels), scene events,
// errors and recovery, a channel deleted, the timer of the container, the
// connection test, the scene actions and the widget.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { CHANNEL_STATUS, TRIGGERS, WIDGET_KEY, periodRange } from '../src/hub.js';
import {
  BASE_CONFIG,
  FakeVz,
  RECORDED_AT,
  UUIDS,
  createClock,
  createDevices,
  createWorld,
  deviceId,
  lastStates,
  totalId,
  valueId,
} from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const deviceOf = (w, uuid) =>
  w.fake.discoveredDevices.find((device) => device.external_id === deviceId(w.gladys, uuid));
const shapeOf = (feature) => [feature.category, feature.type, feature.unit];

test('one device per public channel, its value and meter reading as Gladys types', async (t) => {
  const w = await world(t);
  assert.equal(w.fake.discoveredDevices.length, 10);
  const meter = deviceOf(w, UUIDS.meter);
  assert.equal(meter.name, 'Hausanschluss Bezug');
  assert.equal(meter.should_poll, false);
  assert.equal(meter.poll_frequency, undefined);
  assert.deepEqual(meter.features.map(shapeOf), [
    ['energy-sensor', 'power', 'watt'],
    ['energy-sensor', 'index', 'kilowatt-hour'],
  ]);
  assert.deepEqual(
    meter.features.map((f) => f.name),
    ['Power', 'Meter reading'],
  );
  // An S0 channel with an initial consumption has a reading, the balcony sensor none.
  assert.equal(deviceOf(w, UUIDS.s0).features.length, 2);
  assert.equal(deviceOf(w, UUIDS.balcony).features.length, 1);
  assert.deepEqual(deviceOf(w, UUIDS.gas).features.map(shapeOf), [
    ['unknown', 'unknown', 'cubic-meter-per-hour'],
    ['volume-sensor', 'decimal', 'cubicmeter'],
  ]);
  assert.deepEqual(shapeOf(deviceOf(w, UUIDS.water).features[0]), [
    'water-valve',
    'flow',
    'cubic-meter-per-hour',
  ]);
  assert.deepEqual(shapeOf(deviceOf(w, UUIDS.cellar).features[0]), [
    'temperature-sensor',
    'decimal',
    'celsius',
  ]);
  assert.deepEqual(shapeOf(deviceOf(w, UUIDS.co2).features[0]), ['co2-sensor', 'decimal', 'ppm']);
  // A power can be negative (feed-in): symmetric bounds.
  assert.equal(meter.features[0].min, -meter.features[0].max);
  // The private channel is not listed without its UUID; nothing published yet.
  assert.equal(deviceOf(w, UUIDS.private), undefined);
  assert.equal(w.fake.states.length, 0);
});

test('adding devices publishes their values and readings, converted', async (t) => {
  const w = await world(t);
  await createDevices(w);
  const states = lastStates(w);
  assert.equal(states[valueId(w.gladys, UUIDS.meter)], 1500);
  // The SML register: 12,345,928 Wh at resolution 1000.
  assert.equal(states[totalId(w.gladys, UUIDS.meter)], 12345.928);
  // S0: 1234.5 kWh initial + 5120 Wh counted since the first day.
  assert.equal(states[totalId(w.gladys, UUIDS.s0)], 1239.62);
  // Gas: 4321 m³ initial + 4.22 m³.
  assert.equal(states[totalId(w.gladys, UUIDS.gas)], 4325.22);
  // Water: 60 l/h = 0.06 m³/h.
  assert.equal(states[valueId(w.gladys, UUIDS.water)], 0.06);
  assert.equal(states[valueId(w.gladys, UUIDS.cellar)], 12);
  assert.equal(states[valueId(w.gladys, UUIDS.humidity)], 60.5);
  // No value yet: nothing published.
  assert.equal(states[valueId(w.gladys, UUIDS.empty)], undefined);
  assert.ok(w.fake.widgetRefreshes.includes(WIDGET_KEY));
  assert.ok(
    w.fake.transports.some(
      (entry) =>
        entry.device_external_id === deviceId(w.gladys, UUIDS.meter) && entry.transport === 'local',
    ),
  );
});

test('then only the changes, and an unchanged value again after 6 hours', async (t) => {
  const w = await world(t);
  await createDevices(w, (device) => device.external_id === deviceId(w.gladys, UUIDS.cellar));
  const sent = () => w.fake.states.length;
  const before = sent();
  w.clock.advance(30_000);
  await w.hub.pollNow();
  assert.equal(sent(), before, 'nothing changed');
  w.vz.set(UUIDS.cellar, 13.24, w.clock.now());
  await w.hub.pollNow();
  assert.equal(lastStates(w)[valueId(w.gladys, UUIDS.cellar)], 13.2);
  const after = sent();
  w.clock.advance(6 * 3600_000);
  w.vz.set(UUIDS.cellar, 13.24, w.clock.now());
  await w.hub.pollNow();
  assert.equal(sent(), after + 1, 'heartbeat');
});

test('a pulse counter falls as time passes without a pulse, and never stops', async (t) => {
  const clock = createClock(RECORDED_AT + 60_000);
  const w = await world(t, { clock });
  await createDevices(w, (device) => device.external_id === deviceId(w.gladys, UUIDS.s0));
  // 600 W at the last pulse, one minute ago: one pulse (1 Wh) per minute is 60 W at most.
  assert.equal(lastStates(w)[valueId(w.gladys, UUIDS.s0)], 60);
  clock.advance(59 * 60_000);
  await w.hub.pollNow();
  assert.equal(lastStates(w)[valueId(w.gladys, UUIDS.s0)], 1);
  // The temperatures stopped; the pulse counter did not.
  assert.ok(w.fake.sceneEvents.length > 0);
  assert.ok(!w.fake.sceneEvents.some((event) => event.data.channel_uuid === UUIDS.s0));
});

test('a stopped channel: no stale value sent, a scene event, then back', async (t) => {
  const w = await world(t);
  await createDevices(w);
  w.clock.advance(20 * 60_000);
  const before = w.fake.states.length;
  await w.hub.pollNow();
  const events = w.fake.sceneEvents.filter((e) => e.key === TRIGGERS.CHANNEL_STATUS);
  // Every channel with a value stops but the pulse counters (S0, gas, water).
  assert.equal(events.length, 6);
  const cellar = events.find((e) => e.data.channel_uuid === UUIDS.cellar);
  assert.deepEqual(cellar.data, {
    device: deviceId(w.gladys, UUIDS.cellar),
    status: CHANNEL_STATUS.STOPPED,
    channel_name: 'Keller',
    channel_uuid: UUIDS.cellar,
    status_label: 'Stopped',
    minutes: 20,
    value: 12,
  });
  // Only the pulse counters' decaying values and readings went out.
  const sent = w.fake.states.slice(before).map((s) => s.device_feature_external_id);
  assert.ok(!sent.includes(valueId(w.gladys, UUIDS.cellar)));
  w.vz.set(UUIDS.cellar, 11, w.clock.now());
  await w.hub.pollNow();
  const back = w.fake.sceneEvents.at(-1);
  assert.equal(back.data.status, CHANNEL_STATUS.RESUMED);
  assert.equal(back.data.status_label, 'Updating again');
  assert.equal(lastStates(w)[valueId(w.gladys, UUIDS.cellar)], 11);
});

test('"Never" turns the check off; a channel already stopped at the first read fires nothing', async (t) => {
  const never = await world(t, { config: { ...BASE_CONFIG, stale_after: '0' } });
  never.clock.advance(24 * 3600_000);
  await never.hub.pollNow();
  assert.equal(never.fake.sceneEvents.length, 0);
  const late = await world(t, { clock: createClock(RECORDED_AT + 3600_000) });
  await late.hub.pollNow();
  assert.equal(late.fake.sceneEvents.length, 0);
});

test('UUIDs of channels and groups: the group expanded, private channels included', async (t) => {
  const unknown = '11111111-2222-3333-4444-555555555555';
  const w = await world(t, {
    config: {
      ...BASE_CONFIG,
      channels: `${UUIDS.group}; ${UUIDS.cellar.toUpperCase()} ${unknown}`,
    },
  });
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => d.name),
    ['Hausanschluss Bezug', 'Privat', 'Keller'],
  );
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /3 channel\(s\), 1 meter reading\(s\), 1 UUID\(s\) not found/);
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('production channels: the production couples, and listed even when private', async (t) => {
  const w = await world(t, {
    config: { ...BASE_CONFIG, production: `${UUIDS.feedIn}, ${UUIDS.private}` },
  });
  assert.deepEqual(deviceOf(w, UUIDS.feedIn).features.map(shapeOf), [
    ['energy-production-sensor', 'power', 'watt'],
    ['energy-production-sensor', 'index', 'kilowatt-hour'],
  ]);
  // A temperature listed as production stays a temperature.
  assert.deepEqual(shapeOf(deviceOf(w, UUIDS.private).features[0]), [
    'temperature-sensor',
    'decimal',
    'celsius',
  ]);
  assert.equal(w.fake.discoveredDevices.length, 11);
});

test('the classic install: the middleware found under /middleware.php', async (t) => {
  const vz = new FakeVz({ root: 'classic' });
  const w = await world(t, {
    vz,
    config: { ...BASE_CONFIG, url: 'http://192.0.2.10:8080/index.html' },
  });
  assert.equal(w.fake.discoveredDevices.length, 10);
  assert.equal(w.hub.client.root, 'http://192.0.2.10:8080/middleware.php');
  // The Docker image typed with /middleware.php: found at its root.
  const docker = await world(t, {
    config: { ...BASE_CONFIG, url: 'http://192.0.2.10:8080/middleware.php' },
  });
  assert.equal(docker.fake.discoveredDevices.length, 10);
});

test('errors: down, not Volkszähler, HTTP 500; then recovery', async (t) => {
  const w = await world(t);
  await createDevices(w);
  const status = () => w.fake.connectionStatus;
  for (const [failure, fr] of [
    ['down', 'Volkszähler ne répond pas (le serveur est-il allumé ?)'],
    ['html', 'Pas de middleware Volkszähler à cette adresse (chemin /middleware.php ?)'],
    ['http500', 'Pas de middleware Volkszähler à cette adresse (chemin /middleware.php ?)'],
  ]) {
    w.vz.failure = failure;
    await w.hub.pollNow();
    assert.equal(status().connected, false, failure);
    assert.equal(status().message.fr, fr, failure);
  }
  assert.ok(
    w.fake.transports.some(
      (entry) =>
        entry.device_external_id === deviceId(w.gladys, UUIDS.meter) &&
        entry.transport === 'unreachable',
    ),
  );
  w.vz.failure = null;
  await w.hub.pollNow();
  assert.equal(status().connected, true);
  assert.equal(w.fake.transports.at(-1).transport, 'local');
});

test('the configuration: missing or malformed address, no channel', async (t) => {
  const empty = await world(t, { config: {} });
  assert.equal(empty.fake.connectionStatus.message.en.startsWith('Enter the address'), true);
  assert.equal(empty.fake.discoveredDevices.length, 0);
  const bad = await world(t, { config: { url: 'ftp://192.0.2.10' } });
  assert.match(bad.fake.connectionStatus.message.en, /Address not understood/);
  const none = await world(t, { vz: new FakeVz({ channels: [] }) });
  assert.match(none.fake.connectionStatus.message.en, /No channel found/);
});

test('a channel deleted in Volkszähler: the list is read again, the others go on', async (t) => {
  const w = await world(t);
  await createDevices(w);
  w.vz.remove(UUIDS.balcony);
  w.vz.set(UUIDS.cellar, 14, w.clock.now());
  await w.hub.pollNow();
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(lastStates(w)[valueId(w.gladys, UUIDS.cellar)], 14);
  assert.equal(deviceOf(w, UUIDS.balcony), undefined);
  // Its widget says so.
  const ack = await w.fake.widgetGet(WIDGET_KEY, {
    settings: { device: deviceId(w.gladys, UUIDS.balcony) },
  });
  assert.match(ack.data.content.components[0].text, /no longer read/);
});

test('meter readings: the register each cycle, the totals every 5 minutes', async (t) => {
  const w = await world(t);
  await createDevices(w);
  const totals = () => w.vz.requests.filter((r) => r.url.includes('from=0')).length;
  const count = totals();
  w.vz.registers.set(UUIDS.meter, 12346000);
  w.vz.sums.set(UUIDS.s0, 6120);
  w.clock.advance(60_000);
  await w.hub.pollNow();
  assert.equal(totals(), count);
  assert.equal(lastStates(w)[totalId(w.gladys, UUIDS.meter)], 12346);
  assert.equal(lastStates(w)[totalId(w.gladys, UUIDS.s0)], 1239.62);
  w.clock.advance(5 * 60_000);
  await w.hub.pollNow();
  assert.equal(totals(), count + 1);
  assert.equal(lastStates(w)[totalId(w.gladys, UUIDS.s0)], 1240.62);
  // Only the added devices are totalled.
  const query = w.vz.requests.filter((r) => r.url.includes('from=0')).at(-1).url;
  assert.ok(query.includes(UUIDS.s0) && query.includes(UUIDS.gas));
});

test('a failing totals query keeps the values going, and waits for its next turn', async (t) => {
  const w = await world(t);
  await createDevices(w);
  w.vz.failure = 'totals';
  w.clock.advance(5 * 60_000);
  w.vz.set(UUIDS.cellar, 15, w.clock.now());
  await w.hub.pollNow();
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(lastStates(w)[valueId(w.gladys, UUIDS.cellar)], 15);
  // The last reading is kept, and the heavy query is not retried at every cycle.
  assert.equal(lastStates(w)[totalId(w.gladys, UUIDS.s0)], 1239.62);
  const totals = () => w.vz.requests.filter((r) => r.url.includes('from=0&')).length;
  const count = totals();
  w.clock.advance(30_000);
  await w.hub.pollNow();
  assert.equal(totals(), count);
});

test('no total computed before the device is added, then at once', async (t) => {
  const w = await world(t);
  assert.equal(w.vz.requests.filter((r) => r.url.includes('from=0')).length, 0);
  await createDevices(w, (device) => device.external_id === deviceId(w.gladys, UUIDS.gas));
  assert.equal(lastStates(w)[totalId(w.gladys, UUIDS.gas)], 4325.22);
});

test('the container reads Volkszähler on its own timer, without onPoll', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = await world(t, { timers: true, config: { ...BASE_CONFIG, poll_interval: '60' } });
  const reads = () => w.vz.requests.filter((r) => r.url.includes('from=now&')).length;
  assert.equal(reads(), 1);
  for (let i = 0; i < 3; i += 1) {
    t.mock.timers.tick(60_000);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(reads(), 4);
});

test('Test the connection: a report, or an error in red', async (t) => {
  const w = await world(t);
  const ok = await w.fake.action('test_connection', {});
  assert.equal(ok.success, true);
  assert.equal(
    ok.data.message.fr,
    '192.0.2.10:8080 : OK, 10 canal/canaux, 4 index de compteur, canaux publics (aucun UUID saisi)',
  );
  w.vz.failure = 'down';
  const failed = await w.fake.action('test_connection', {});
  assert.equal(failed.success, false);
  assert.equal(failed.error.fr, 'Volkszähler ne répond pas (le serveur est-il allumé ?)');
});

test('Add a value to Volkszähler: a number now, refusals in red', async (t) => {
  const w = await world(t);
  const ok = await w.fake.sceneAction('add_value', { channel: UUIDS.private, value: '21,5' });
  assert.equal(ok.success, true);
  assert.deepEqual(ok.data.outputs, { sent: true });
  assert.deepEqual(w.vz.added, [{ uuid: UUIDS.private, ts: w.clock.now(), value: 21.5 }]);
  for (const [fields, fr] of [
    [{ channel: 'kitchen', value: '1' }, /n'est pas un UUID/],
    [{ channel: UUIDS.private, value: 'abc' }, /pas un nombre/],
    [{ channel: UUIDS.private }, /pas un nombre/],
    [{ channel: '11111111-2222-3333-4444-555555555555', value: '1' }, /ne connaît pas cet UUID/],
  ]) {
    const ack = await w.fake.sceneAction('add_value', fields);
    assert.equal(ack.success, false, JSON.stringify(fields));
    assert.match(ack.error.fr, fr);
  }
  assert.equal(w.vz.added.length, 1);
});

test('Read a Volkszähler consumption: kWh, m³ or litres over a period', async (t) => {
  const w = await world(t);
  await createDevices(w);
  const read = (uuid, period) =>
    w.fake.sceneAction('read_consumption', { device: deviceId(w.gladys, uuid), period });
  const electric = await read(UUIDS.s0, 'yesterday');
  assert.equal(electric.success, true);
  assert.deepEqual(electric.data.outputs, { consumption: 1.61, unit: 'kWh' });
  const [from, to] = periodRange('yesterday', w.clock.now());
  const url = w.vz.requests.at(-1).url;
  assert.ok(url.includes(`from=${from}&to=${to}&tuples=1&options=consumption`), url);
  assert.deepEqual((await read(UUIDS.gas)).data.outputs, { consumption: 1610, unit: 'm³' });
  assert.deepEqual((await read(UUIDS.water, 'this_year')).data.outputs, {
    consumption: 1610,
    unit: 'l',
  });
  for (const [uuid, period, fr] of [
    [UUIDS.cellar, 'today', /pas de consommation/],
    [UUIDS.meter, 'next_week', /Période inconnue/],
    ['nope', 'today', /Choisissez un appareil/],
  ]) {
    const ack = await w.fake.sceneAction('read_consumption', {
      device: uuid === 'nope' ? 'ext:other:device' : deviceId(w.gladys, uuid),
      period,
    });
    assert.equal(ack.success, false);
    assert.match(ack.error.fr, fr);
  }
  w.vz.failure = 'down';
  const down = await read(UUIDS.s0, 'today');
  assert.equal(down.success, false);
  assert.match(down.error.fr, /ne répond pas/);
});

test('the periods follow the local calendar', () => {
  const now = new Date(2026, 2, 15, 10, 30).getTime();
  assert.deepEqual(periodRange('today', now), [new Date(2026, 2, 15).getTime(), now]);
  assert.deepEqual(periodRange('yesterday', now), [
    new Date(2026, 2, 14).getTime(),
    new Date(2026, 2, 15).getTime(),
  ]);
  assert.deepEqual(periodRange('last_month', now), [
    new Date(2026, 1, 1).getTime(),
    new Date(2026, 2, 1).getTime(),
  ]);
  assert.deepEqual(periodRange('this_year', now), [new Date(2026, 0, 1).getTime(), now]);
  assert.equal(periodRange('soon', now), null);
});

test('the widget: overview, a device, its blocks; within the budget', async (t) => {
  const w = await world(t);
  await createDevices(w);
  w.clock.advance(20 * 60_000);
  await w.hub.pollNow();
  const ids = new Set(
    w.fake.discoveredDevices.flatMap((device) => device.features.map((f) => f.external_id)),
  );
  const check = (content) => {
    assert.deepEqual(validateWidgetContent(content).errors ?? [], []);
    for (const component of content.components) {
      if (component.device_feature) {
        assert.ok(ids.has(component.device_feature), component.device_feature);
      }
    }
  };
  const overview = (await w.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'fr' })).data
    .content;
  check(overview);
  assert.equal(overview.components[0].value, 3);
  assert.equal(overview.components[1].value, 6);
  const rows = overview.components[2].items;
  assert.equal(rows.length, 8);
  assert.equal(rows[0].label, 'Hausanschluss Bezug');
  assert.equal(rows[0].value, 'arrêté : 20 min');
  const device = deviceId(w.gladys, UUIDS.s0);
  const full = (await w.fake.widgetGet(WIDGET_KEY, { settings: { device }, language: 'de' })).data
    .content;
  check(full);
  assert.deepEqual(
    full.components.map((c) => c.label ?? c.type),
    ['Aktuell', 'Zählerstand', 'Heute', 'status'],
  );
  assert.equal(full.components[2].value, 1.61);
  assert.equal(full.components[3].items[0].value, 'aktualisiert vor 20 min');
  const bare = (
    await w.fake.widgetGet(WIDGET_KEY, { settings: { device, show: [] }, language: 'en' })
  ).data.content;
  check(bare);
  assert.equal(bare.components.length, 2);
  // The name given in Gladys, not the title in Volkszähler.
  await w.fake.deviceUpdated({ ...deviceOf(w, UUIDS.s0), name: 'Heat pump' });
  const renamed = (await w.fake.widgetGet(WIDGET_KEY, { settings: { device } })).data.content;
  assert.equal(renamed.components.at(-1).items[0].label, 'Heat pump');
});

test('the widget before any configuration', async (t) => {
  const w = await world(t, { config: {} });
  const ack = await w.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'es' });
  assert.match(ack.data.content.components[0].text, /Aún no hay ningún canal/);
});

test('a reconnection of Gladys sends everything again', async (t) => {
  const w = await world(t);
  await createDevices(w);
  const before = w.fake.states.length;
  await w.gladys.disconnect?.();
  await w.gladys.connect();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(w.fake.states.length > before);
});

test('a new configuration reads the channels again', async (t) => {
  const w = await world(t);
  await w.fake.configUpdated({ ...BASE_CONFIG, channels: UUIDS.cellar, language: 'de' });
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => [d.name, d.features[0].name]),
    [['Keller', 'Temperatur']],
  );
});
