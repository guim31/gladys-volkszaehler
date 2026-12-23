// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device discovered from the real
// channel list of the volkszaehler/volkszaehler image (test/fixtures/volkszaehler/),
// plus one channel of every type the middleware defines, with and without a
// meter reading, as consumption and as production, the units a universal
// channel may carry, and a channel without title.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CHANNEL_TYPES } from '../src/vz/model.js';
import { BASE_CONFIG, CHANNEL_LIST, FakeVz, createWorld } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

const CUSTOM_UNITS = [
  'W',
  'V',
  'A',
  '°C',
  '%',
  'hPa',
  'm³/h',
  'l/h',
  'l',
  'lx',
  'ppm',
  'km/h',
  'kWh',
  '',
];

function channelList() {
  const channels = structuredClone(CHANNEL_LIST.channels);
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`;
  for (const type of Object.keys(CHANNEL_TYPES)) {
    channels.push({ uuid: uuid(), type, title: `Type ${type}`, resolution: 100, public: true });
    channels.push({
      uuid: uuid(),
      type,
      title: `Type ${type} with reading`,
      resolution: 100,
      initialconsumption: 10,
      unit: 'W',
      public: true,
    });
  }
  for (const unit of CUSTOM_UNITS) {
    channels.push({
      uuid: uuid(),
      type: 'universalsensor',
      title: `Unit ${unit}`,
      unit,
      public: true,
    });
  }
  channels.push({ uuid: uuid(), type: 'temperature', public: true });
  return channels;
}

async function discover(language, production = '') {
  const world = await createWorld({
    vz: new FakeVz({ channels: channelList() }),
    config: { ...BASE_CONFIG, language, production },
  });
  await world.app.stop();
  return world.fake.discoveredDevices;
}

test('the fixtures cover the real channels, every type, readings and custom units', async () => {
  const devices = await discover('en');
  assert.equal(
    devices.length,
    CHANNEL_LIST.channels.length + Object.keys(CHANNEL_TYPES).length * 2 + CUSTOM_UNITS.length + 1,
  );
  assert.ok(devices.filter((device) => device.features.length === 2).length >= 14);
  assert.ok(devices.some((device) => device.name === 'Temperature 00000000'));
});

const productionOf = (devices) =>
  devices
    .filter((device) => device.name.startsWith('Type power'))
    .map((device) => device.external_id.split(':').at(-1))
    .join(',');

for (const language of ['en', 'fr', 'de', 'es']) {
  test(`every discovered device follows the Gladys rules (${language})`, async () => {
    const devices = [
      ...(await discover(language)),
      ...(await discover(language, productionOf(await discover(language)))).filter((device) =>
        device.name.startsWith('Type power'),
      ),
    ];
    assert.equal(
      new Set(devices.map((device) => device.external_id)).size,
      devices.length - devices.filter((device) => device.name.startsWith('Type power')).length / 2,
      'unique device external ids',
    );

    for (const device of devices) {
      const where = device.name;

      // should_poll: true if and only if poll_frequency is provided, in ms.
      if (device.poll_frequency === undefined) {
        assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
      } else {
        assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
        assert.ok(
          table.poll_frequencies_ms.includes(device.poll_frequency),
          `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
        );
      }

      assert.ok(device.features.length > 0, `${where}: no feature`);
      const externalIds = new Set();
      const names = new Set();
      for (const feature of device.features) {
        const at = `${where} / ${feature.name}`;
        const pair = table.pairs[`${feature.category}/${feature.type}`];
        assert.ok(pair, `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`);
        assert.ok(
          pair.label_en && pair.label_fr && pair.icon,
          `${at}: couple without label or icon`,
        );

        assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
        assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
        assert.ok(
          Number.isFinite(feature.min) && Number.isFinite(feature.max),
          `${at}: finite min/max`,
        );
        assert.ok(feature.min <= feature.max, `${at}: min > max`);
        assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
        assert.equal(
          typeof feature.has_feedback,
          'boolean',
          `${at}: has_feedback must be a boolean`,
        );
        if (feature.unit !== undefined) {
          assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
          const allowed = table.units_by_category[feature.category];
          if (allowed) {
            assert.ok(
              allowed.includes(feature.unit),
              `${at}: ${feature.unit} in ${feature.category}`,
            );
          }
        }

        assert.ok(!externalIds.has(feature.external_id), `${at}: duplicate external_id`);
        externalIds.add(feature.external_id);
        assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
        names.add(feature.name);
      }
    }
  });
}
