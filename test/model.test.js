// -----------------------------------------------------------------------------
// The channel types and the values of the middleware, on the recorded answers
// (test/fixtures/volkszaehler/).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHANNEL_TYPES,
  channelsOf,
  impulseValue,
  meterSource,
  parseChannel,
  parseLatest,
  rawReading,
  totalReading,
} from '../src/vz/model.js';
import { CHANNEL_LIST, DATA_NOW, DATA_RAW, DATA_TOTAL, GROUP, UUIDS } from './helpers/fakeVz.js';

const channel = (uuid) => parseChannel(CHANNEL_LIST.channels.find((c) => c.uuid === uuid));
const dataOf = (answer, uuid) => answer.data.find((d) => d.uuid === uuid);

test('the recorded channels, normalized', () => {
  assert.deepEqual(channel(UUIDS.s0), {
    uuid: UUIDS.s0,
    type: 'power',
    title: 'Waermepumpe S0',
    interpreter: 'impulse',
    kind: 'electric',
    unit: 'W',
    scale: 1000,
    resolution: 1000,
    initialConsumption: 1234.5,
    consumption: true,
    isPublic: true,
  });
  assert.equal(channel(UUIDS.co2).unit, 'ppm', 'universal sensor: the unit of the channel');
  assert.equal(parseChannel({ uuid: 'x', type: 'group' }), null);
  assert.equal(parseChannel({ type: 'power' }), null);
});

test('a group gives its channels, private ones included', () => {
  assert.deepEqual(
    channelsOf(GROUP.entity).map((c) => c.uuid),
    [UUIDS.meter, UUIDS.private],
  );
  assert.deepEqual(
    channelsOf({ type: 'group', children: [{ type: 'group', children: [GROUP.entity] }] }).length,
    2,
  );
});

test('meter readings: the register of a meter, the total of a channel with an initial value', () => {
  assert.equal(meterSource(channel(UUIDS.meter)), 'raw');
  assert.equal(meterSource(channel(UUIDS.s0)), 'total');
  assert.equal(meterSource(channel(UUIDS.balcony)), null, 'no initial consumption');
  assert.equal(meterSource(channel(UUIDS.cellar)), null, 'a temperature');
  assert.equal(rawReading(channel(UUIDS.meter), dataOf(DATA_RAW, UUIDS.meter)), 12345928);
  assert.equal(totalReading(channel(UUIDS.s0), dataOf(DATA_TOTAL, UUIDS.s0)), 1239620);
  assert.equal(totalReading(channel(UUIDS.gas), dataOf(DATA_TOTAL, UUIDS.gas)), 4325.22);
});

test('the last tuple, its interval; none for an empty channel', () => {
  assert.deepEqual(parseLatest(dataOf(DATA_NOW, UUIDS.cellar)), {
    time: 1798040934000,
    value: 12,
    interval: 60_000,
  });
  assert.equal(parseLatest(dataOf(DATA_NOW, UUIDS.empty)), null);
  assert.equal(parseLatest(undefined), null);
});

test('a pulse counter: one pulse over the time since the last one, at most', () => {
  const s0 = channel(UUIDS.s0);
  const latest = { time: 0, value: 600, interval: 60_000 };
  assert.equal(impulseValue(s0, latest, 0), 600);
  assert.equal(impulseValue(s0, latest, 3_000), 600);
  assert.equal(impulseValue(s0, latest, 3600_000), 1);
});

test('every type of the middleware is known', () => {
  assert.equal(Object.keys(CHANNEL_TYPES).length, 35);
});
