// -----------------------------------------------------------------------------
// The Volkszähler hub: finds the channels (the public ones, or the UUIDs of
// channels and groups typed by the user), reads their last value on a timer
// of the container (10 s to 5 min, 30 s by default) in one request for every
// channel, and turns them into devices, states, scene events and the
// connection status.
//
//   - each cycle: `from=now` for every channel (the last tuple), and the raw
//     last value of the meters that store their register (accumulator);
//   - every 5 minutes: the consumption since the first value of the channels
//     given an initial consumption (impulse, sensor), as the frontend does for
//     its "total" column, for the devices added only;
//   - every 10 minutes: the channel list again (a title changed, a channel
//     added to a group).
//
// Gladys never polls these devices (should_poll: false): one grouped read
// serves every device, and the scene events fire for every channel, added to
// Gladys or not.
//
// The 300 states per minute of Gladys: only the devices added are published,
// only what changed (rounded), and a budget of 240 states per minute on top,
// the oldest published first. An unchanged value is sent again after 6 hours,
// before the core marks it outdated, but only while its channel still
// updates: the last value of a stopped channel is never presented as fresh.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { ERROR_KINDS, VzClient } from './vz/client.js';
import {
  CONSUMPTION_UNITS,
  INTERPRETERS,
  channelsOf,
  convert,
  impulseValue,
  meterSource,
  parseChannel,
  parseLatest,
  rawReading,
  totalReading,
} from './vz/model.js';
import { hostOf, isUuid } from './config.js';
import {
  FEATURES,
  buildDevice,
  channelName,
  deviceIds,
  gladysTotal,
  gladysValue,
  parseDeviceId,
} from './devices.js';
import { createIssueLog } from './logs.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CHANNEL_STATUS_TEXT,
  CONNECTION_TEXT,
  ERROR_TEXT,
  REPORT_TEXT,
  labelled,
  pick,
  translate,
} from './texts.js';

const logger = createLogger({ name: 'volkszaehler-hub' });

export const WIDGET_KEY = 'channels';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  CHANNEL_STATUS: 'channel_status_changed',
});

export const CHANNEL_STATUS = Object.freeze({ STOPPED: 'stopped', RESUMED: 'resumed' });

// Periods of the "Read a consumption" scene action (manifest options).
export const PERIODS = Object.freeze([
  'today',
  'yesterday',
  'this_month',
  'last_month',
  'this_year',
]);

export const HUB_TIMINGS = {
  // An unchanged value is sent again after this long.
  heartbeatMs: 6 * 3600_000,
  // States sent per minute at most, below the 300 of Gladys.
  statesPerMinute: 240,
  // The meter readings computed from the whole history, at most this often.
  totalsMs: 5 * 60_000,
  // The channel list read again after this long.
  discoveryMs: 10 * 60_000,
};

// States and transports per request, at most (SDK limit).
const MAX_PER_REQUEST = 100;

const signature = (config) => JSON.stringify([config.url]);

/** The start of the day of `time`, in the local time of the container (TZ). */
function startOfDay(time) {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date;
}

/** [from, to] of a period of the scene action, in ms, local time. */
export function periodRange(period, now) {
  const day = startOfDay(now);
  switch (period) {
    case 'today':
      return [day.getTime(), now];
    case 'yesterday': {
      const before = new Date(day);
      before.setDate(before.getDate() - 1);
      return [before.getTime(), day.getTime()];
    }
    case 'this_month':
      return [new Date(day.getFullYear(), day.getMonth(), 1).getTime(), now];
    case 'last_month':
      return [
        new Date(day.getFullYear(), day.getMonth() - 1, 1).getTime(),
        new Date(day.getFullYear(), day.getMonth(), 1).getTime(),
      ];
    case 'this_year':
      return [new Date(day.getFullYear(), 0, 1).getTime(), now];
    default:
      return null;
  }
}

export class VzHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {Function} [options.request] HTTP seam (src/vz/client.js)
   * @param {boolean} [options.timers] periodic timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, request, timers = true, timings, now }) {
    this.gladys = gladys;
    this.request = request;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.signature = null;
    this.client = null;
    /** The channels found at the last discovery, in order. */
    this.channels = [];
    /** UUIDs typed by the user that Volkszähler does not know. */
    this.unknownUuids = [];
    this.discoveredAt = 0;
    /** By UUID: { latest, reading } of the last read. */
    this.readings = new Map();
    /** By UUID: the meter reading in the base unit of the middleware. */
    this.totals = new Map();
    this.totalsAt = 0;
    this.error = null;
    this.readAt = 0;
    this.polling = null;
    /** Whether each channel was stale at the last read, by UUID. */
    this.stale = new Map();
    this.published = new Map();
    this.publishedAt = new Map();
    this.sentTimes = [];
    this.transports = new Map();
    this.connection = null;
    this.discovered = null;
    this.pollTimer = null;
    this.stopped = false;
    this.issues = createIssueLog(logger);
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.published.clear();
    this.publishedAt.clear();
    this.transports.clear();
    this.connection = null;
    this.discovered = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    // A read in progress belongs to the previous configuration: let it end.
    await this.polling?.catch(() => {});
    const previous = this.config;
    this.config = config;
    if (this.signature !== signature(config)) {
      // Another server: its channels are other channels.
      this.signature = signature(config);
      this.client = config.url ? new VzClient({ url: config.url, request: this.request }) : null;
      this.channels = [];
      this.readings.clear();
      this.totals.clear();
      this.totalsAt = 0;
      this.stale.clear();
      this.error = null;
      this.readAt = 0;
    }
    if (previous && previous.staleAfterMs !== config.staleAfterMs) {
      // Another delay is another rule: the next read only records.
      this.stale.clear();
    }
    this.discoveredAt = 0;
    this.discovered = null;
    try {
      await this.pollNow({ publish: true });
    } finally {
      // Whatever the first read did, the timer keeps reading.
      this.schedulePoll();
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await this.polling?.catch(() => {});
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.client) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollNow();
        this.issues.ok('poll', 'Polling works again');
      } catch (err) {
        this.issues.fail('poll', 'error', 'Poll failed', err);
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  // --- Identities ----------------------------------------------------------------

  /** The UUIDs of the devices the user added. */
  createdUuids() {
    const ids = new Set();
    for (const device of this.gladys.devices ?? []) {
      const id = parseDeviceId(this.gladys, device.external_id);
      if (id) {
        ids.add(id);
      }
    }
    return ids;
  }

  channelOf(externalId) {
    const uuid = parseDeviceId(this.gladys, externalId);
    return uuid ? (this.channels.find((channel) => channel.uuid === uuid) ?? null) : null;
  }

  isProduction(channel) {
    return this.config.production.includes(channel.uuid);
  }

  /** Whether a channel stopped: no value for the configured delay (pulse counters never). */
  isStale(channel) {
    const latest = this.readings.get(channel.uuid)?.latest;
    if (!latest || this.config.staleAfterMs <= 0) {
      return false;
    }
    // No pulse is no consumption, not a stopped meter.
    if (channel.interpreter === INTERPRETERS.IMPULSE) {
      return false;
    }
    const threshold = Math.max(this.config.staleAfterMs, (latest.interval ?? 0) * 3);
    return this.now() - latest.time > threshold;
  }

  /** The current value of a channel as published, null when none. */
  valueOf(channel) {
    const latest = this.readings.get(channel.uuid)?.latest;
    if (!latest) {
      return null;
    }
    const value =
      channel.interpreter === INTERPRETERS.IMPULSE
        ? impulseValue(channel, latest, this.now())
        : latest.value;
    return gladysValue(channel, value);
  }

  /** The meter reading of a channel as published, null when none. */
  totalOf(channel) {
    const reading = this.totals.get(channel.uuid);
    return reading === undefined || reading === null ? null : gladysTotal(channel, reading);
  }

  // --- Devices -----------------------------------------------------------------

  discoveredDevices() {
    return this.channels.map((channel) =>
      buildDevice(this.gladys, channel, {
        language: this.config.language,
        production: this.isProduction(channel),
        withTotal: meterSource(channel) !== null,
      }),
    );
  }

  /** Publish the Discovery list when it changed (a channel added, renamed…). */
  async publishDevices({ force = false } = {}) {
    // Nothing read yet (a first read failed): keep the list Gladys has.
    if (this.discoveredAt === 0) {
      return;
    }
    const devices = this.discoveredDevices();
    const key = JSON.stringify(devices);
    if (!force && key === this.discovered) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discovered = key;
      this.issues.ok('discovery', 'Discovered devices accepted again');
    } catch (err) {
      this.issues.fail('discovery', 'warn', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the channel list again, publish it. */
  async rediscover() {
    this.discoveredAt = 0;
    await this.pollNow({ publish: true });
  }

  /** Gladys asks for a refresh (onPoll): read again unless a read is recent. */
  async pollDevice() {
    if (this.now() - this.readAt >= (this.config?.pollIntervalMs ?? 0) / 2) {
      await this.pollNow();
    }
  }

  /** The user added a device: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    const channel = this.channelOf(device.external_id);
    if (!channel) {
      return;
    }
    this.transports.delete(device.external_id);
    if (meterSource(channel) === 'total' && !this.totals.has(channel.uuid)) {
      // Its reading was not computed while it was not added. A read in
      // progress took its list of devices before: wait for it, then read again.
      await this.polling?.catch(() => {});
      this.totalsAt = 0;
      await this.poll().catch(() => {});
    }
    await this.sendStates([channel], { force: true });
    await this.publishTransports();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** The user deleted a device: forget what was sent for it. */
  onDeviceDeleted(device) {
    const id = device?.external_id;
    if (typeof id !== 'string') {
      return;
    }
    this.transports.delete(id);
    for (const map of [this.published, this.publishedAt]) {
      for (const key of [...map.keys()]) {
        if (key.startsWith(`${id}:`)) {
          map.delete(key);
        }
      }
    }
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  // --- Reading Volkszähler -----------------------------------------------------

  /** Read Volkszähler now (concurrent calls share the read), then publish. */
  async pollNow({ publish = false } = {}) {
    const changed = await this.poll();
    await this.afterChanges(changed, { publish });
  }

  poll() {
    this.polling ??= this.read().finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** The channels: the UUIDs typed (channels or groups), or the public ones. */
  async discover(client) {
    const wanted = [...new Set([...this.config.channels, ...this.config.production])];
    const found = [];
    const unknown = [];
    if (this.config.channels.length === 0) {
      found.push(...(await client.channels()).map(parseChannel).filter(Boolean));
    }
    for (const uuid of wanted) {
      try {
        found.push(...channelsOf(await client.entity(uuid)));
      } catch (err) {
        if (err.kind !== ERROR_KINDS.UNKNOWN_UUID) {
          throw err;
        }
        unknown.push(uuid);
      }
    }
    const seen = new Set();
    const channels = found.filter((channel) => !seen.has(channel.uuid) && seen.add(channel.uuid));
    if (unknown.length && JSON.stringify(unknown) !== JSON.stringify(this.unknownUuids)) {
      logger.warn(`Unknown UUID(s) in the configuration: ${unknown.join(', ')}`);
    }
    return { channels, unknown };
  }

  /** @returns {Promise<boolean>} whether the widget should be refreshed */
  async read() {
    const client = this.client;
    if (!client) {
      return false;
    }
    try {
      let rediscovered = false;
      if (this.now() - this.discoveredAt >= this.timings.discoveryMs || this.discoveredAt === 0) {
        await this.applyDiscovery(client, await this.discover(client));
        rediscovered = true;
      }
      let latest;
      try {
        latest = await client.latest(this.channels.map((channel) => channel.uuid));
      } catch (err) {
        // A channel deleted in Volkszähler fails the whole request: find them again.
        if (err.kind !== ERROR_KINDS.UNKNOWN_UUID || rediscovered) {
          throw err;
        }
        await this.applyDiscovery(client, await this.discover(client));
        latest = await client.latest(this.channels.map((channel) => channel.uuid));
      }
      await this.readMeters(client);
      if (client !== this.client) {
        return false; // reconfigured during the read
      }
      return await this.record(latest);
    } catch (err) {
      if (!err.kind) {
        throw err;
      }
      return client === this.client ? this.failed(err) : false;
    }
  }

  async applyDiscovery(client, { channels, unknown }) {
    if (client !== this.client) {
      return;
    }
    this.channels = channels;
    this.unknownUuids = unknown;
    this.discoveredAt = this.now();
    const present = new Set(channels.map((channel) => channel.uuid));
    for (const map of [this.readings, this.totals, this.stale]) {
      for (const uuid of [...map.keys()]) {
        if (!present.has(uuid)) {
          map.delete(uuid);
        }
      }
    }
  }

  /**
   * The meter readings: the raw register each cycle, the totals every few
   * minutes. A failure here keeps the last readings and never stops the
   * current values (the totals of a large database may time out).
   */
  async readMeters(client) {
    const raw = this.channels.filter((channel) => meterSource(channel) === 'raw');
    try {
      for (const data of await client.raw(raw.map((channel) => channel.uuid))) {
        const channel = raw.find((c) => c.uuid === String(data?.uuid).toLowerCase());
        if (channel) {
          this.totals.set(channel.uuid, rawReading(channel, data));
        }
      }
      this.issues.ok('registers', 'Meter registers read again');
    } catch (err) {
      if (!err.kind) {
        throw err;
      }
      this.issues.fail('registers', 'warn', `Meter registers not read: ${err.message}`);
    }
    if (this.now() - this.totalsAt < this.timings.totalsMs) {
      return;
    }
    // Set before the request: a failing heavy query waits for the next turn.
    this.totalsAt = this.now();
    const created = this.createdUuids();
    const totals = this.channels.filter(
      (channel) => meterSource(channel) === 'total' && created.has(channel.uuid),
    );
    try {
      for (const data of await client.totals(totals.map((channel) => channel.uuid))) {
        const channel = totals.find((c) => c.uuid === String(data?.uuid).toLowerCase());
        if (channel) {
          this.totals.set(channel.uuid, totalReading(channel, data));
        }
      }
      this.issues.ok('totals', 'Meter totals read again');
    } catch (err) {
      if (!err.kind) {
        throw err;
      }
      this.issues.fail('totals', 'warn', `Meter totals not read: ${err.message}`);
    }
  }

  /** Keep the last values, fire the channels that stopped or came back, publish. */
  async record(list) {
    let changed = this.error !== null || this.readAt === 0;
    if (this.error) {
      logger.info(`Volkszähler answers again (${this.channels.length} channels)`);
    } else if (this.readAt === 0) {
      logger.info(
        `Connected to Volkszähler at ${hostOf(this.client.root ?? this.config.url)}: ${this.channels.length} channels`,
      );
    }
    this.error = null;
    this.readAt = this.now();
    const byUuid = new Map(list.map((data) => [String(data?.uuid).toLowerCase(), data]));
    for (const channel of this.channels) {
      this.readings.set(channel.uuid, { latest: parseLatest(byUuid.get(channel.uuid)) });
    }
    if (await this.compareStale()) {
      changed = true;
    }
    await this.sendStates(this.channels);
    return changed;
  }

  /** Fire the channels that stopped or updated again since the last read. */
  async compareStale() {
    let changed = false;
    for (const channel of this.channels) {
      const latest = this.readings.get(channel.uuid)?.latest;
      if (!latest) {
        continue;
      }
      const stale = this.isStale(channel);
      const before = this.stale.get(channel.uuid);
      this.stale.set(channel.uuid, stale);
      if (before === undefined || before === stale) {
        continue;
      }
      changed = true;
      const status = stale ? CHANNEL_STATUS.STOPPED : CHANNEL_STATUS.RESUMED;
      logger.debug(`Channel ${channel.uuid} (${channel.title}) ${status}`);
      await this.fireEvent(TRIGGERS.CHANNEL_STATUS, {
        device: deviceIds(this.gladys, channel.uuid).device,
        status,
        channel_name: channelName(channel, this.config.language),
        channel_uuid: channel.uuid,
        status_label: pick(CHANNEL_STATUS_TEXT[status], this.config.language),
        minutes: Math.round((this.now() - latest.time) / 60_000),
        value: this.valueOf(channel),
      });
    }
    return changed;
  }

  failed(err) {
    const wasError = this.error?.kind;
    this.error = { kind: err.kind, message: err.message };
    const where = hostOf(this.config.url);
    if (wasError !== err.kind) {
      logger.warn(`Volkszähler at ${where}: ${err.message}`);
    } else {
      logger.debug(`Volkszähler at ${where}: ${err.message}`);
    }
    return wasError !== err.kind;
  }

  async fireEvent(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.issues.ok('scene', 'Scene events accepted again');
    } catch (err) {
      this.issues.fail('scene', 'warn', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Publishing to Gladys ----------------------------------------------------

  /** The states of a channel: its value while it updates, its meter reading. */
  statesOf(channel) {
    const ids = deviceIds(this.gladys, channel.uuid);
    const states = [];
    const value = this.valueOf(channel);
    if (value !== null && !this.isStale(channel)) {
      states.push({ externalId: ids.feature(FEATURES.VALUE), value });
    }
    const total = meterSource(channel) ? this.totalOf(channel) : null;
    if (total !== null) {
      states.push({ externalId: ids.feature(FEATURES.TOTAL), value: total });
    }
    return states;
  }

  /** Send the states of `channels` that are due: added, changed or heartbeat, within budget. */
  async sendStates(channels, { force = false } = {}) {
    const created = this.createdUuids();
    const now = this.now();
    const due = [];
    for (const channel of channels) {
      if (!created.has(channel.uuid)) {
        continue;
      }
      for (const { externalId, value } of this.statesOf(channel)) {
        const at = this.publishedAt.get(externalId);
        if (
          !force &&
          this.published.get(externalId) === value &&
          at !== undefined &&
          now - at < this.timings.heartbeatMs
        ) {
          continue;
        }
        due.push({ externalId, value, at: at ?? 0 });
      }
    }
    this.sentTimes = this.sentTimes.filter((time) => now - time < 60_000);
    const allowed = Math.max(0, this.timings.statesPerMinute - this.sentTimes.length);
    // The values waiting the longest first: every channel gets its turn.
    const states = due.sort((a, b) => a.at - b.at).slice(0, allowed);
    for (let at = 0; at < states.length; at += MAX_PER_REQUEST) {
      const batch = states.slice(at, at + MAX_PER_REQUEST);
      try {
        await this.gladys.publishStates(
          batch.map(({ externalId, value }) => ({
            device_feature_external_id: externalId,
            state: value,
          })),
        );
        for (const { externalId, value } of batch) {
          this.published.set(externalId, value);
          this.publishedAt.set(externalId, now);
          this.sentTimes.push(now);
        }
        this.issues.ok('states', 'States accepted again');
      } catch (err) {
        this.issues.fail('states', 'warn', `States refused: ${err.message}`);
      }
    }
  }

  async afterChanges(widgetChanged, { publish = false } = {}) {
    await this.publishDevices({ force: publish });
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (widgetChanged) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  /** The badge of the added devices: local, or unreachable. */
  async publishTransports() {
    if (this.discoveredAt === 0 || !this.config) {
      return;
    }
    const transport = this.error ? DEVICE_TRANSPORTS.UNREACHABLE : DEVICE_TRANSPORTS.LOCAL;
    const created = this.createdUuids();
    const entries = [];
    for (const channel of this.channels) {
      const externalId = deviceIds(this.gladys, channel.uuid).device;
      if (created.has(channel.uuid) && this.transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    for (let at = 0; at < entries.length; at += MAX_PER_REQUEST) {
      const batch = entries.slice(at, at + MAX_PER_REQUEST);
      try {
        await this.gladys.publishTransports(batch);
        for (const entry of batch) {
          this.transports.set(entry.external_id, entry.transport);
        }
        this.issues.ok('transports', 'Transports accepted again');
      } catch (err) {
        this.issues.fail('transports', 'warn', `Transports refused: ${err.message}`);
      }
    }
  }

  /** The status under the integration name. */
  connectionStatus() {
    const config = this.config;
    if (!config || (!config.url && !config.urlInvalid)) {
      return { connected: false, message: CONNECTION_TEXT.noUrl };
    }
    if (config.urlInvalid) {
      return { connected: false, message: CONNECTION_TEXT.invalidUrl };
    }
    if (this.error) {
      return { connected: false, message: ERROR_TEXT[this.error.kind] };
    }
    if (this.discoveredAt !== 0 && this.channels.length === 0) {
      return { connected: false, message: ACTION_TEXT.noChannel };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.issues.ok('connection', 'Connection status accepted again');
    } catch (err) {
      this.issues.fail('connection', 'warn', `Connection status refused: ${err.message}`);
    }
  }

  // --- Views (widget, report, scene actions) ------------------------------------

  /** The name of a channel: the one given in Gladys once added, else its title. */
  displayName(channel) {
    const externalId = deviceIds(this.gladys, channel.uuid).device;
    const device = (this.gladys.devices ?? []).find((d) => d.external_id === externalId);
    return device?.name || channelName(channel, this.config.language);
  }

  /** What the widget shows of a channel. */
  view(channel) {
    const latest = this.readings.get(channel.uuid)?.latest ?? null;
    return {
      channel,
      name: this.displayName(channel),
      value: this.valueOf(channel),
      total: meterSource(channel) ? this.totalOf(channel) : null,
      stale: this.isStale(channel),
      ageMs: latest ? this.now() - latest.time : null,
    };
  }

  /** "Test the connection": read everything again now, one report. */
  async testConnection() {
    this.discoveredAt = 0;
    this.totalsAt = 0;
    await this.pollNow({ publish: true });
    const status = this.connectionStatus();
    if (!status.connected) {
      throw new ActionFailure(status.message);
    }
    const stopped = this.channels.filter((channel) => this.isStale(channel)).length;
    const meters = this.channels.filter((channel) => meterSource(channel)).length;
    logger.info(`Connection test: ${this.channels.length} channels`);
    return translate(REPORT_TEXT, (text, language) =>
      labelled(
        hostOf(this.client.root ?? this.config.url),
        [
          text.ok,
          text.channels(this.channels.length),
          ...(meters ? [text.meters(meters)] : []),
          ...(stopped ? [text.stopped(stopped)] : []),
          ...(this.unknownUuids.length + this.config.invalidUuids.length
            ? [text.unknown(this.unknownUuids.length + this.config.invalidUuids.length)]
            : []),
          ...(this.config.channels.length === 0 ? [text.publicOnly] : []),
        ].join(', '),
        language,
      ),
    );
  }

  /** A failure of the middleware, as an action failure. */
  static asFailure(err) {
    if (!err.kind) {
      return err;
    }
    return new ActionFailure(
      err.kind === ERROR_KINDS.REFUSED
        ? translate(ERROR_TEXT[err.kind], (text) => `${text} (${err.message.slice(0, 80)})`)
        : ERROR_TEXT[err.kind],
    );
  }

  /** Scene action: add one value to a channel, now. */
  async addValue({ channel, value }) {
    if (!this.client) {
      throw new ActionFailure(ACTION_TEXT.noServer);
    }
    if (!isUuid(channel)) {
      throw new ActionFailure(ACTION_TEXT.badUuid);
    }
    const text = typeof value === 'number' ? String(value) : String(value ?? '').trim();
    const number = Number(text.replace(',', '.'));
    if (text === '' || !Number.isFinite(number)) {
      throw new ActionFailure(ACTION_TEXT.badValue);
    }
    const uuid = channel.trim().toLowerCase();
    try {
      await this.client.addValue(uuid, number, this.now());
    } catch (err) {
      throw VzHub.asFailure(err);
    }
    logger.debug(`Value added to the channel ${uuid}`);
    return { sent: true };
  }

  /** Consumption of a channel between two times, in the unit of a scene (kWh, m³, l). */
  async consumption(channel, from, to) {
    const unit = CONSUMPTION_UNITS[channel.kind];
    const value = await this.client.consumption(channel.uuid, from, to);
    return { value: convert(value, unit), unit: unit.unit };
  }

  /** Scene action: the consumption of a device over a period. */
  async readConsumption({ device, period }) {
    if (!this.client) {
      throw new ActionFailure(ACTION_TEXT.noServer);
    }
    const channel = typeof device === 'string' ? this.channelOf(device) : null;
    if (!channel) {
      throw new ActionFailure(ACTION_TEXT.noDevice);
    }
    if (!channel.consumption || !CONSUMPTION_UNITS[channel.kind]) {
      throw new ActionFailure(ACTION_TEXT.noConsumption);
    }
    // The core may not apply the default of a scene action field.
    const range = periodRange(period || 'today', this.now());
    if (!range) {
      throw new ActionFailure(ACTION_TEXT.badPeriod);
    }
    try {
      const { value, unit } = await this.consumption(channel, ...range);
      logger.debug(`Consumption of ${channel.uuid} (${period || 'today'}): ${value} ${unit}`);
      return { consumption: value, unit };
    } catch (err) {
      throw VzHub.asFailure(err);
    }
  }
}

export { ERROR_KINDS };
