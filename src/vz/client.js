// -----------------------------------------------------------------------------
// HTTP client of the Volkszähler middleware (JSON API, no authentication).
// The middleware answers at the root of the official Docker image
// (`http://host:8080/channel.json`) and under `/middleware.php` on a classic
// install (`http://host/middleware.php/channel.json`): the client tries the
// address typed by the user, then `/middleware.php` below it, and keeps the
// first that answers like Volkszähler.
//
//   GET  channel.json                       the public channels
//   GET  entity/<uuid>.json                 one channel, or a group and its children
//   GET  data.json?uuid[]=…&from=now        the last value of several channels
//   GET  …&options=raw                      the last raw reading (meter register)
//   GET  …&from=0&tuples=1&group=day        the consumption since the first value
//   GET  data/<uuid>.json?from&to&options=consumption   the consumption of a period
//   POST data/<uuid>.json  ts=…&value=…     one value added to a channel
//
// Answers recorded on the volkszaehler/volkszaehler image (December 2026):
// test/fixtures/volkszaehler/. An error is a 400 with
// `{"exception": {"message": …}}`; several UUIDs in one request fail together.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  UNREACHABLE: 'unreachable',
  NOT_VOLKSZAEHLER: 'not_volkszaehler',
  UNKNOWN_UUID: 'unknown_uuid',
  REFUSED: 'refused',
  HTTP: 'http',
});

const TIMEOUT_MS = 15_000;

// UUIDs per data request: 44 characters each in the URL.
export const UUIDS_PER_REQUEST = 50;

export class VzError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

/** The default HTTP seam: fetch, with a timeout. The tests pass a fake one. */
export async function fetchRequest(url, { method = 'GET', headers = {}, body } = {}) {
  const response = await fetch(url, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { status: response.status, body: await response.text() };
}

/** The candidate roots of the middleware for an address typed by the user. */
export function middlewareRoots(url) {
  const match = url.match(/^(.*)\/middleware(\.php)?$/i);
  if (match) {
    // The Docker image answers at its root, not under /middleware.php.
    return [url, match[1]];
  }
  return [url, `${url}/middleware.php`];
}

// What a middleware answers to a path that is not one of its routes: the
// address points above or below the real root.
const WRONG_ROOT = /^(Unknown context|Missing context|Missing or invalid PATH_INFO)/i;

const uuidQuery = (uuids) => uuids.map((uuid) => `uuid[]=${encodeURIComponent(uuid)}`).join('&');

/** Data answers carry one object for one UUID, an array for several. */
const asList = (data) => (Array.isArray(data) ? data : data ? [data] : []);

export class VzClient {
  /**
   * @param {object} options
   * @param {string} options.url base URL (src/config.js parseServerUrl)
   * @param {Function} [options.request] HTTP seam: (url, { method, headers, body }) => { status, body }
   */
  constructor({ url, request = fetchRequest }) {
    this.url = url;
    this.request = request;
    /** The root that answered, once found. */
    this.root = null;
  }

  async send(root, path, { method = 'GET', body } = {}) {
    let response;
    try {
      response = await this.request(`${root}/${path}`, {
        method,
        headers: {
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        },
        body,
      });
    } catch (err) {
      // The cause carries the useful part (ECONNREFUSED, ENOTFOUND, timeout).
      const reason = err?.cause?.code ?? err?.cause?.message ?? err?.name ?? 'error';
      throw new VzError(ERROR_KINDS.UNREACHABLE, `no answer (${reason})`);
    }
    let json = null;
    try {
      json = JSON.parse(response.body);
    } catch {
      // handled below
    }
    if (json && typeof json === 'object' && json.exception) {
      const message = String(json.exception.message ?? 'error').slice(0, 200);
      const kind = /^(No entity with UUID|Invalid UUID)/i.test(message)
        ? ERROR_KINDS.UNKNOWN_UUID
        : ERROR_KINDS.REFUSED;
      throw new VzError(kind, message);
    }
    if (response.status === 404 || !json || typeof json !== 'object' || !('version' in json)) {
      // An HTML page: the frontend, another web server, a wrong sub-path.
      throw new VzError(
        ERROR_KINDS.NOT_VOLKSZAEHLER,
        `no Volkszähler middleware here (HTTP ${response.status})`,
      );
    }
    if (response.status < 200 || response.status >= 300) {
      throw new VzError(ERROR_KINDS.HTTP, `HTTP ${response.status}`);
    }
    return json;
  }

  /** A request to the middleware, found first when needed. */
  async call(path, options) {
    if (this.root) {
      return this.send(this.root, path, options);
    }
    let failure = null;
    for (const root of middlewareRoots(this.url)) {
      try {
        const json = await this.send(root, path, options);
        this.root = root;
        return json;
      } catch (err) {
        if (
          err.kind === ERROR_KINDS.UNKNOWN_UUID ||
          (err.kind === ERROR_KINDS.REFUSED && !WRONG_ROOT.test(err.message))
        ) {
          // Volkszähler answered: this root is the middleware.
          this.root = root;
          throw err;
        }
        if (err.kind === ERROR_KINDS.UNREACHABLE) {
          // Same host: the other path would not answer either.
          throw err;
        }
        failure = err;
      }
    }
    throw failure;
  }

  /** The public channels. */
  async channels() {
    const json = await this.call('channel.json');
    if (!Array.isArray(json.channels)) {
      throw new VzError(ERROR_KINDS.NOT_VOLKSZAEHLER, 'unexpected channel list');
    }
    return json.channels;
  }

  /** One entity: a channel, or a group with its children. */
  async entity(uuid) {
    const json = await this.call(`entity/${encodeURIComponent(uuid)}.json`);
    if (!json.entity || typeof json.entity !== 'object') {
      throw new VzError(ERROR_KINDS.NOT_VOLKSZAEHLER, 'unexpected entity');
    }
    return json.entity;
  }

  async data(uuids, query) {
    const list = [];
    // A URL stays well below the 8 KB of a request line (Apache, nginx).
    for (let at = 0; at < uuids.length; at += UUIDS_PER_REQUEST) {
      const chunk = uuids.slice(at, at + UUIDS_PER_REQUEST);
      const json = await this.call(`data.json?${uuidQuery(chunk)}&${query}`);
      list.push(...asList(json.data));
    }
    return list;
  }

  /** The last tuple of each channel (its power, temperature… at that time). */
  latest(uuids) {
    return this.data(uuids, 'from=now');
  }

  /** The last raw value of each channel: the register of a meter (accumulator channels). */
  raw(uuids) {
    return this.data(uuids, 'from=now&options=raw');
  }

  /**
   * The consumption since the first value, grouped by day as the frontend
   * does for its "total" column (the cheapest query on a large database).
   */
  totals(uuids) {
    return this.data(uuids, 'from=0&tuples=1&group=day');
  }

  /** The consumption of one channel between two times (ms), in its consumption unit. */
  async consumption(uuid, from, to) {
    const json = await this.call(
      `data/${encodeURIComponent(uuid)}.json?from=${Math.round(from)}&to=${Math.round(to)}&tuples=1&options=consumption`,
    );
    const data = asList(json.data)[0];
    const value = Number(data?.consumption ?? 0);
    return Number.isFinite(value) ? value : 0;
  }

  /** Add one value to a channel, at `ts` (ms). */
  async addValue(uuid, value, ts) {
    const json = await this.call(`data/${encodeURIComponent(uuid)}.json`, {
      method: 'POST',
      body: `ts=${Math.round(ts)}&value=${encodeURIComponent(String(value))}`,
    });
    if (Number(json.rows) < 1) {
      throw new VzError(ERROR_KINDS.REFUSED, 'value not written');
    }
  }
}
