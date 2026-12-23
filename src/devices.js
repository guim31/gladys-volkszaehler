// -----------------------------------------------------------------------------
// Volkszähler channels -> Gladys devices, proposed in the Discovery tab: one
// device per channel, named after its title, with up to two features:
//
//   - `value`: the current value (power, flow, temperature…), in the unit of
//     the channel type;
//   - `total`: the meter reading, for the electric, heat, gas and water
//     channels that have one (src/vz/model.js meterSource). An electric
//     reading is `energy-sensor/index` in kWh, the couple the energy tab of
//     Gladys 5.2+ turns into consumption and cost; a production channel
//     (listed in the configuration) uses the production couples instead.
//
// Identity: the UUID of the channel, permanent in Volkszähler.
// The units and couples are held to the core table by test/gladys-rules.test.js.
// Published with should_poll: false: the integration reads the middleware on
// its own timer (src/hub.js), one request per cycle for every channel.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORY,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';
import { METER_KINDS } from './vz/model.js';
import { FEATURE_TEXT, TYPE_TEXT, pick } from './texts.js';

export const DEVICE_TYPE = 'channel';
export const MODEL = 'Volkszähler';

/** Feature keys: permanent once published. */
export const FEATURES = Object.freeze({ VALUE: 'value', TOTAL: 'total' });

/** External ids of the device of a channel. */
export const deviceIds = (gladys, uuid) => gladys.externalIds(DEVICE_TYPE, uuid);

/** The channel UUID of a device external id, null when not ours. */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  const prefix = gladys.externalIds(DEVICE_TYPE, '').device;
  if (!externalId.startsWith(prefix)) {
    return null;
  }
  const id = externalId.slice(prefix.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ? id : null;
}

// Display bounds (the core never applies them on write). Signed values get
// symmetric bounds: a power sensor reads negative when the grid is fed.
const BIG = 1e12;

const shape = (category, type, unit, min, max, digits, extra = {}) => ({
  definition: { category, type, ...(unit ? { unit } : {}), min, max },
  digits,
  ...extra,
});

const generic = (unit, min = -BIG, max = BIG, digits = 3) =>
  shape(CATEGORY.UNKNOWN, TYPE.UNKNOWN.UNKNOWN, unit, min, max, digits);

/** The Gladys shape of the current value of each kind. */
const VALUE_SHAPES = {
  electric: shape(
    CATEGORY.ENERGY_SENSOR,
    TYPE.ENERGY_SENSOR.POWER,
    UNIT.WATT,
    -1_000_000,
    1_000_000,
    1,
  ),
  heat: generic(UNIT.WATT, -1_000_000, 1_000_000, 1),
  voltage: shape(CATEGORY.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.VOLTAGE, UNIT.VOLT, 0, 1000, 1),
  current: shape(CATEGORY.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.CURRENT, UNIT.AMPERE, -1000, 1000, 2),
  gas: generic(UNIT.CUBIC_METER_PER_HOUR, 0, 1000, 3),
  // l/h from the middleware, m³/h in Gladys.
  water: shape(CATEGORY.WATER_VALVE, TYPE.WATER_VALVE.FLOW, UNIT.CUBIC_METER_PER_HOUR, 0, 1000, 4, {
    scale: 0.001,
  }),
  flow: shape(CATEGORY.WATER_VALVE, TYPE.WATER_VALVE.FLOW, UNIT.CUBIC_METER_PER_HOUR, 0, 1000, 3),
  filllevel: shape(CATEGORY.VOLUME_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.LITER, 0, 1_000_000, 1),
  temperature: shape(CATEGORY.TEMPERATURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.CELSIUS, -60, 200, 1),
  humidity: shape(CATEGORY.HUMIDITY_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.PERCENT, 0, 100, 1),
  pressure: shape(CATEGORY.PRESSURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.HECTO_PASCAL, 0, 2000, 1),
  windspeed: shape(CATEGORY.SPEED_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.KILOMETER_PER_HOUR, 0, 500, 1),
  illumination: shape(CATEGORY.LIGHT_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.LUX, 0, 200_000, 0),
  co2: shape(CATEGORY.CO2_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.PPM, 0, 100_000, 0),
  particulate: generic(UNIT.MICROGRAM_PER_CUBIC_METER, 0, 100_000, 1),
  percent: generic(UNIT.PERCENT, 0, 100, 1),
};

/** Units the user may type on a universal channel, keyed lower case without spaces. */
const CUSTOM_SHAPES = {
  w: 'electric',
  v: 'voltage',
  a: 'current',
  '°c': 'temperature',
  c: 'temperature',
  '%': 'percent',
  hpa: 'pressure',
  'm³/h': 'flow',
  'm3/h': 'flow',
  'l/h': 'water',
  l: 'filllevel',
  lx: 'illumination',
  lux: 'illumination',
  ppm: 'co2',
  'km/h': 'windspeed',
};

/** The Gladys shape of the current value of a channel, and whether it is known. */
export function valueShape(channel) {
  const kind =
    channel.kind === 'custom'
      ? CUSTOM_SHAPES[channel.unit.replace(/\s+/g, '').toLowerCase()]
      : channel.kind;
  const known = VALUE_SHAPES[kind];
  return known
    ? { ...known, kind, known: true }
    : { ...generic(undefined), kind: 'generic', known: false };
}

/** The Gladys shape of the meter reading of a channel. */
export function totalShape(channel, production = false) {
  const meter = METER_KINDS[channel.kind];
  if (channel.kind === 'electric') {
    const category = production ? CATEGORY.ENERGY_PRODUCTION_SENSOR : CATEGORY.ENERGY_SENSOR;
    const type = production ? TYPE.ENERGY_PRODUCTION_SENSOR.INDEX : TYPE.ENERGY_SENSOR.INDEX;
    return shape(category, type, UNIT.KILOWATT_HOUR, 0, BIG, meter.digits);
  }
  if (channel.kind === 'heat') {
    // Heat is not electricity: kept out of the energy tab, which would price it.
    return generic(UNIT.KILOWATT_HOUR, 0, BIG, meter.digits);
  }
  return shape(CATEGORY.VOLUME_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.CUBIC_METER, 0, BIG, meter.digits);
}

const round = (value, digits) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** The current value as published in Gladys (unit converted, rounded). */
export function gladysValue(channel, value) {
  const { scale = 1, digits } = valueShape(channel);
  const result = round(value * scale, digits);
  return Object.is(result, -0) ? 0 : result;
}

/** The meter reading as published in Gladys, from the base unit of the middleware. */
export function gladysTotal(channel, reading) {
  const meter = METER_KINDS[channel.kind];
  return round(reading * meter.factor, meter.digits);
}

/** A name for a channel without title: its type and the start of its UUID. */
export function channelName(channel, language) {
  if (channel.title) {
    return channel.title;
  }
  return `${pick(TYPE_TEXT[channel.kind] ?? TYPE_TEXT.generic, language)} ${channel.uuid.slice(0, 8)}`;
}

/**
 * The discovery payload of the device of a channel.
 * @param {object} gladys SDK client
 * @param {object} channel src/vz/model.js parseChannel
 * @param {object} options
 * @param {string} options.language language of the feature names
 * @param {boolean} [options.production] the channel measures a production
 * @param {boolean} [options.withTotal] the channel has a meter reading
 */
export function buildDevice(gladys, channel, { language, production = false, withTotal = false }) {
  const ids = deviceIds(gladys, channel.uuid);
  const value = valueShape(channel);
  let valueName = pick(TYPE_TEXT[value.kind] ?? TYPE_TEXT.generic, language);
  if (!value.known && channel.unit) {
    valueName = `${valueName} (${channel.unit})`;
  }
  const definition = { ...value.definition };
  if (production && channel.kind === 'electric') {
    definition.category = CATEGORY.ENERGY_PRODUCTION_SENSOR;
    definition.type = TYPE.ENERGY_PRODUCTION_SENSOR.POWER;
  }
  const features = [
    {
      name: valueName,
      external_id: ids.feature(FEATURES.VALUE),
      ...definition,
      read_only: true,
      has_feedback: false,
      keep_history: true,
    },
  ];
  if (withTotal) {
    features.push({
      name: pick(FEATURE_TEXT.total, language),
      external_id: ids.feature(FEATURES.TOTAL),
      ...totalShape(channel, production).definition,
      read_only: true,
      has_feedback: false,
      keep_history: true,
    });
  }
  return {
    name: channelName(channel, language).slice(0, 255),
    external_id: ids.device,
    model: MODEL,
    should_poll: false,
    features,
  };
}

// The unit shown next to a current value in the widget, by kind.
const DISPLAY_UNITS = {
  electric: 'W',
  heat: 'W',
  voltage: 'V',
  current: 'A',
  gas: 'm³/h',
  water: 'm³/h',
  flow: 'm³/h',
  filllevel: 'l',
  temperature: '°C',
  humidity: '%',
  pressure: 'hPa',
  windspeed: 'km/h',
  illumination: 'lx',
  co2: 'ppm',
  particulate: 'µg/m³',
  percent: '%',
};

/** The unit of the current value as published, for display ('' when none). */
export function displayUnit(channel) {
  const { kind, known } = valueShape(channel);
  return known ? DISPLAY_UNITS[kind] : channel.unit;
}
