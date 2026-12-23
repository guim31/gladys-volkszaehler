// -----------------------------------------------------------------------------
// A fake Volkszähler middleware behind the HTTP seam of the client, answering
// what the volkszaehler/volkszaehler image answered (test/fixtures/volkszaehler/):
// the public channels, one entity or a group with its children, the last tuple
// of several channels (`from=now`), their raw register, the consumption since
// the first value, a consumption over a period, a value added, and the 400 with
// `{"exception"}` for an unknown UUID — which fails a request for several.
//
// `root: 'docker'` answers at the root of the address (the Docker image),
// `root: 'classic'` under /middleware.php only (an Apache install), the rest
// being an HTML page.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/volkszaehler/${name}`, import.meta.url), 'utf8'));

export const CHANNEL_LIST = fixture('channel-list.json');
export const GROUP = fixture('group.json');
export const PRIVATE = fixture('entity-private.json');
export const DATA_NOW = fixture('data-now.json');
export const DATA_RAW = fixture('data-raw.json');
export const DATA_TOTAL = fixture('data-total.json');
export const DATA_CONSUMPTION = fixture('data-consumption.json');
export const ERROR_NO_ENTITY = fixture('error-no-entity.json');
export const ERROR_GROUP_DATA = fixture('error-group-data.json');
export const ERROR_NO_CONSUMPTION = fixture('error-no-consumption.json');
export const ADD_VALUE = fixture('add-value.json');

export const BASE_URL = 'http://192.0.2.10:8080';

// The fixtures were recorded at this time (ms): every channel fresh.
export const RECORDED_AT = Math.max(
  ...DATA_NOW.data.flatMap((data) => data.tuples.map((tuple) => tuple[0])),
);

// The UUIDs of the recorded channels, by title.
const uuidOf = (title) =>
  [...CHANNEL_LIST.channels, PRIVATE.entity].find((entity) => entity.title === title).uuid;
export const UUIDS = {
  meter: uuidOf('Hausanschluss Bezug'),
  feedIn: uuidOf('Einspeisung'),
  s0: uuidOf('Waermepumpe S0'),
  balcony: uuidOf('Balkonkraftwerk'),
  cellar: uuidOf('Keller'),
  gas: uuidOf('Gaszaehler'),
  water: uuidOf('Wasser'),
  humidity: uuidOf('Keller Feuchte'),
  co2: uuidOf('CO2 Buero'),
  empty: uuidOf('Leer'),
  private: PRIVATE.entity.uuid,
  group: GROUP.entity.uuid,
};

const answer = (body, status = 200) => ({ status, body: JSON.stringify(body) });

export class FakeVz {
  constructor({ url = BASE_URL, root = 'docker', channels } = {}) {
    this.url = url;
    this.root = root === 'classic' ? `${url}/middleware.php` : url;
    /** Public channels, as listed by channel.json. */
    this.channels = structuredClone(channels ?? CHANNEL_LIST.channels);
    this.entities = new Map(
      [...this.channels, PRIVATE.entity, GROUP.entity].map((e) => [e.uuid, structuredClone(e)]),
    );
    /** By UUID: the answer to from=now (a data object). */
    this.latest = new Map(DATA_NOW.data.map((data) => [data.uuid, structuredClone(data)]));
    /** By UUID: the raw register. */
    this.registers = new Map(DATA_RAW.data.map((data) => [data.uuid, data.tuples[0][1]]));
    /** By UUID: the consumption since the first value. */
    this.sums = new Map(DATA_TOTAL.data.map((data) => [data.uuid, data.consumption]));
    /** The consumption answered for any period. */
    this.periodConsumption = DATA_CONSUMPTION.data.consumption;
    /** null, 'down', 'html', 'http500' */
    this.failure = null;
    this.requests = [];
    this.added = [];
  }

  /** A new last value of a channel, at `time` (ms), after a row at `previous`. */
  set(uuid, value, time, previous = time - 60_000) {
    this.latest.set(uuid, {
      tuples: [[time, value, 1]],
      uuid,
      from: previous,
      to: time,
      rows: 2,
    });
  }

  /** Delete a channel in Volkszähler. */
  remove(uuid) {
    this.channels = this.channels.filter((c) => c.uuid !== uuid);
    this.entities.delete(uuid);
    this.latest.delete(uuid);
  }

  data(uuid, query) {
    const entity = this.entities.get(uuid);
    if (!entity) {
      return {
        error: answer(
          {
            ...ERROR_NO_ENTITY,
            exception: { ...ERROR_NO_ENTITY.exception, message: `No entity with UUID '${uuid}'` },
          },
          400,
        ),
      };
    }
    if (entity.type === 'group') {
      return { error: answer(ERROR_GROUP_DATA, 400) };
    }
    const latest = this.latest.get(uuid) ?? { tuples: [], uuid, from: 0, to: 0, rows: 0 };
    if (query.get('options') === 'raw') {
      const tuple = latest.tuples[0];
      return {
        data: { ...latest, tuples: tuple ? [[tuple[0], this.registers.get(uuid) ?? 0, 1]] : [] },
      };
    }
    if (query.get('options') === 'consumption') {
      if (!['power', 'powersensor', 'electric meter', 'gas', 'water'].includes(entity.type)) {
        return { error: answer(ERROR_NO_CONSUMPTION, 400) };
      }
      return { data: { ...DATA_CONSUMPTION.data, uuid, consumption: this.periodConsumption } };
    }
    if (query.get('from') === '0') {
      return { data: { ...latest, consumption: this.sums.get(uuid) ?? 0 } };
    }
    return { data: latest };
  }

  request = async (url, { method = 'GET', body } = {}) => {
    this.requests.push({ url, method, body });
    const totalsDown = this.failure === 'totals' && url.includes('from=0&');
    if (this.failure === 'down' || totalsDown || !url.startsWith(this.url)) {
      const err = new TypeError('fetch failed');
      err.cause = { code: 'ECONNREFUSED' };
      throw err;
    }
    if (this.failure === 'http500') {
      return { status: 500, body: 'Internal Server Error' };
    }
    const html = { status: 404, body: '<!doctype html><title>Not Found</title>' };
    if (this.failure === 'html' || !url.startsWith(`${this.root}/`)) {
      return html;
    }
    const [path, search = ''] = url.slice(this.root.length + 1).split('?');
    if (path.startsWith('middleware.php')) {
      // The Docker image takes the first path segment for a route.
      return answer(
        {
          version: '0.3',
          exception: { message: "Unknown context: 'middleware.php'", type: 'Exception', code: 0 },
        },
        400,
      );
    }
    const query = new URLSearchParams(search);
    if (path === 'channel.json') {
      return answer({ version: '0.3', channels: this.channels });
    }
    let match = path.match(/^entity\/([^/]+)\.json$/);
    if (match) {
      const entity = this.entities.get(match[1]);
      return entity
        ? answer({ version: '0.3', entity })
        : answer(
            {
              ...ERROR_NO_ENTITY,
              exception: {
                ...ERROR_NO_ENTITY.exception,
                message: `No entity with UUID '${match[1]}'`,
              },
            },
            400,
          );
    }
    if (path === 'data.json') {
      const list = [];
      for (const uuid of query.getAll('uuid[]')) {
        const { data, error } = this.data(uuid, query);
        if (error) {
          return error;
        }
        list.push(data);
      }
      return answer({ version: '0.3', data: list.length === 1 ? list[0] : list });
    }
    match = path.match(/^data\/([^/]+)\.json$/);
    if (match && method === 'POST') {
      const entity = this.entities.get(match[1]);
      if (!entity) {
        return answer(ERROR_NO_ENTITY, 400);
      }
      const form = new URLSearchParams(body);
      this.added.push({
        uuid: match[1],
        ts: Number(form.get('ts')),
        value: Number(form.get('value')),
      });
      return answer(ADD_VALUE);
    }
    if (match) {
      const { data, error } = this.data(match[1], query);
      return error ?? answer({ version: '0.3', data });
    }
    return html;
  };
}
