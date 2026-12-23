// -----------------------------------------------------------------------------
// The Volkszähler channel types (lib/Definition/EntityDefinition.json of the
// middleware) and what the integration makes of them.
//
// Three interpreters store the values differently:
//   - sensor: each row is a reading (W, °C, hPa…);
//   - impulse: each row counts the pulses of an S0 or gas meter since the row
//     before; no row means no consumption;
//   - accumulator: each row is the meter register (an SML smart meter read by
//     vzlogger): the last raw value is the meter reading itself.
// The middleware turns all of them into a rate (W, m³/h, l/h…) when asked for
// data, and integrates it into a consumption (Wh, m³, l) with `scale` and
// `resolution` (pulses or readings per unit).
//
// `kind` decides the Gladys shape (src/devices.js): electric, heat, gas,
// water and flow channels can have a meter reading feature; the others only
// their current value.
// -----------------------------------------------------------------------------

export const INTERPRETERS = Object.freeze({
  SENSOR: 'sensor',
  IMPULSE: 'impulse',
  ACCUMULATOR: 'accumulator',
});

const S = INTERPRETERS.SENSOR;
const I = INTERPRETERS.IMPULSE;
const A = INTERPRETERS.ACCUMULATOR;

/**
 * Type name -> { interpreter, kind, scale, consumption }. `unit` is the unit
 * of the value as the middleware answers it ('' for none). Types with a unit
 * chosen by the user (universal…) read it from the channel.
 */
export const CHANNEL_TYPES = Object.freeze({
  power: { interpreter: I, kind: 'electric', unit: 'W', scale: 1000, consumption: true },
  powersensor: { interpreter: S, kind: 'electric', unit: 'W', scale: 1000, consumption: true },
  'electric meter': {
    interpreter: A,
    kind: 'electric',
    unit: 'W',
    scale: 1000,
    consumption: true,
  },
  voltage: { interpreter: S, kind: 'voltage', unit: 'V' },
  current: { interpreter: S, kind: 'current', unit: 'A' },
  gas: { interpreter: I, kind: 'gas', unit: 'm³/h', consumption: true },
  'gas sensor': { interpreter: S, kind: 'gas', unit: 'm³/h', consumption: true },
  'gas meter': { interpreter: A, kind: 'gas', unit: 'm³/h', consumption: true },
  heat: { interpreter: I, kind: 'heat', unit: 'W', scale: 1000, consumption: true },
  heatsensor: { interpreter: S, kind: 'heat', unit: 'W', scale: 1000, consumption: true },
  heattotal: { interpreter: A, kind: 'heat', unit: 'W', scale: 1000, consumption: true },
  temperature: { interpreter: S, kind: 'temperature', unit: '°C' },
  water: { interpreter: I, kind: 'water', unit: 'l/h', consumption: true },
  flow: { interpreter: S, kind: 'flow', unit: 'm³/h', consumption: true },
  watertotal: { interpreter: A, kind: 'water', unit: 'l/h', consumption: true },
  filllevel: { interpreter: S, kind: 'filllevel', unit: 'l' },
  workinghours: { interpreter: I, kind: 'generic', unit: '' },
  workinghourstotal: { interpreter: A, kind: 'generic', unit: '' },
  workinghourssensor: { interpreter: S, kind: 'generic', unit: '' },
  valve: { interpreter: S, kind: 'percent', unit: '%' },
  pressure: { interpreter: S, kind: 'pressure', unit: 'hPa' },
  humidity: { interpreter: S, kind: 'humidity', unit: '%' },
  'humidity absolute': { interpreter: S, kind: 'generic', unit: 'g/m³' },
  windspeed: { interpreter: S, kind: 'windspeed', unit: 'km/h' },
  fanspeed: { interpreter: S, kind: 'generic', unit: 'u/min' },
  luminosity: { interpreter: S, kind: 'generic', unit: 'cd' },
  illumination: { interpreter: S, kind: 'illumination', unit: 'lx' },
  frequency: { interpreter: S, kind: 'generic', unit: 'Hz' },
  'co2 concentration': { interpreter: S, kind: 'co2', unit: 'ppm' },
  'particulate matter': { interpreter: S, kind: 'particulate', unit: 'µg/m³' },
  // The unit is a property of the channel, typed by the user.
  universalcounter: { interpreter: I, kind: 'custom' },
  universalsensor: { interpreter: S, kind: 'custom' },
  consumptionsensor: { interpreter: S, kind: 'custom' },
  virtualsensor: { interpreter: S, kind: 'custom' },
  virtualconsumption: { interpreter: S, kind: 'custom' },
});

/** The kinds whose consumption can become a meter reading, and its Gladys unit. */
export const METER_KINDS = Object.freeze({
  // Wh from the middleware (scale 1000), shown in kWh.
  electric: { factor: 0.001, unit: 'kWh', digits: 3 },
  heat: { factor: 0.001, unit: 'kWh', digits: 3 },
  // m³ from the middleware.
  gas: { factor: 1, unit: 'm³', digits: 3 },
  flow: { factor: 1, unit: 'm³', digits: 3 },
  // Litres from the middleware, shown in m³ like a water meter.
  water: { factor: 0.001, unit: 'm³', digits: 4 },
});

/** The unit of a consumption read for a scene (litres stay litres). */
export const CONSUMPTION_UNITS = Object.freeze({
  electric: { factor: 0.001, unit: 'kWh', digits: 3 },
  heat: { factor: 0.001, unit: 'kWh', digits: 3 },
  gas: { factor: 1, unit: 'm³', digits: 3 },
  flow: { factor: 1, unit: 'm³', digits: 3 },
  water: { factor: 1, unit: 'l', digits: 1 },
});

const GROUP_TYPES = new Set(['group', 'building', 'user']);

const toNumber = (value) => {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
};

const clean = (text, max) =>
  typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/**
 * A channel of the middleware, normalized; null for a group, an unknown type
 * or an entity without UUID.
 * @returns {null | { uuid, type, title, interpreter, kind, unit, scale,
 *   resolution, initialConsumption, consumption, isPublic }}
 */
export function parseChannel(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.uuid !== 'string') {
    return null;
  }
  const definition = CHANNEL_TYPES[raw.type];
  if (!definition) {
    return null;
  }
  const resolution = toNumber(raw.resolution);
  const initial = toNumber(raw.initialconsumption);
  return {
    uuid: raw.uuid.toLowerCase(),
    type: raw.type,
    title: clean(raw.title, 100),
    interpreter: definition.interpreter,
    kind: definition.kind,
    unit: definition.kind === 'custom' ? clean(raw.unit, 10) : definition.unit,
    scale: definition.scale ?? 1,
    resolution: resolution && resolution > 0 ? resolution : 1,
    initialConsumption: initial !== null && initial >= 0 ? initial : null,
    consumption: Boolean(definition.consumption),
    isPublic: raw.public === true,
  };
}

/**
 * The channels of an entity: itself, or the channels of a group and of its
 * sub-groups (the middleware already expands them, loops cut).
 */
export function channelsOf(entity) {
  if (!entity || typeof entity !== 'object') {
    return [];
  }
  if (GROUP_TYPES.has(entity.type)) {
    return (Array.isArray(entity.children) ? entity.children : []).flatMap(channelsOf);
  }
  const channel = parseChannel(entity);
  return channel ? [channel] : [];
}

/** Whether a channel gets a meter reading, and how it is read. */
export function meterSource(channel) {
  if (!channel.consumption || !METER_KINDS[channel.kind]) {
    return null;
  }
  if (channel.interpreter === INTERPRETERS.ACCUMULATOR) {
    return 'raw';
  }
  // As in the frontend: a total only for the channels given an initial consumption.
  return channel.initialConsumption === null ? null : 'total';
}

/**
 * The last tuple of a data answer: { time (ms), value, interval (ms) | null },
 * null when the channel has no value yet.
 */
export function parseLatest(data) {
  const tuples = Array.isArray(data?.tuples) ? data.tuples : [];
  const tuple = tuples[tuples.length - 1];
  if (!Array.isArray(tuple)) {
    return null;
  }
  const time = toNumber(tuple[0]);
  const value = toNumber(tuple[1]);
  if (time === null || value === null) {
    return null;
  }
  const from = toNumber(data.from);
  const interval = from !== null && from > 0 && from < time ? time - from : null;
  return { time, value, interval };
}

/**
 * The value of an impulse channel at `now`: no pulse since the last row means
 * the rate fell below one pulse over that time, as the meter would show. The
 * last rate is kept while it is lower.
 */
export function impulseValue(channel, latest, now) {
  const elapsed = now - latest.time;
  if (elapsed <= 0) {
    return latest.value;
  }
  const bound = (3.6e6 * channel.scale) / (channel.resolution * elapsed);
  return Math.min(latest.value, bound);
}

/** The meter reading of a channel from a raw last value (accumulator). */
export function rawReading(channel, data) {
  const latest = parseLatest(data);
  if (!latest) {
    return null;
  }
  return (latest.value * channel.scale) / channel.resolution;
}

/** The meter reading from the consumption since the first value (impulse, sensor). */
export function totalReading(channel, data) {
  const consumption = toNumber(data?.consumption) ?? 0;
  return channel.scale * channel.initialConsumption + consumption;
}

/** The value of a consumption (base unit of the middleware) in a Gladys unit. */
export function convert(value, { factor, digits }) {
  const scaled = value * factor;
  const power = 10 ** digits;
  return Math.round(scaled * power) / power;
}
