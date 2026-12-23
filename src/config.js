// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Refresh intervals offered in the configuration, in seconds.
export const POLL_INTERVALS = ['10', '30', '60', '300'];

// A channel without a new value for this long (minutes) counts as stopped; '0' never.
export const STALE_AFTER = ['0', '5', '15', '60', '360', '1440'];

export const DEFAULT_CONFIG = {
  url: '',
  channels: '',
  production: '',
  poll_interval: '30',
  stale_after: '15',
  language: 'fr',
};

// Pages of the Volkszähler frontend that may be pasted instead of its root.
const PAGE_PATH = /\/(index\.html?|index\.php|frontend(\/.*)?)$/i;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Parse the address typed by the user into a base URL: a bare host or IP
 * (`192.0.2.10`, `vz.local:8080`), the address of the frontend copied from
 * the browser (`http://192.0.2.10/index.html?uuid[]=…`), or the middleware
 * itself (`http://192.0.2.10/middleware.php`). HTTP by default; a sub-path is
 * kept. The client then finds the middleware at this address or below it.
 * @param {unknown} raw
 * @returns {string|null} `http(s)://host[:port][/path]`, null when unusable
 */
export function parseServerUrl(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.trim();
  if (!text) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  let url;
  try {
    url = new URL(hasScheme ? text : `http://${text}`);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    return null;
  }
  // Credentials in the address would end up in the logs and the messages.
  if (url.username || url.password) {
    return null;
  }
  const path = url.pathname.replace(/\/+$/, '').replace(PAGE_PATH, '').replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

/** Host and path shown to the user (no scheme). */
export const hostOf = (url) => url.replace(/^https?:\/\//, '');

/**
 * The UUIDs typed by the user (channels or groups): comma, semicolon or space
 * separated, any case, duplicates dropped. What is not a UUID is returned
 * apart, to be reported.
 */
export function parseUuids(raw) {
  const uuids = [];
  const invalid = [];
  if (typeof raw !== 'string') {
    return { uuids, invalid };
  }
  for (const part of raw.split(/[\s,;]+/)) {
    if (!part) {
      continue;
    }
    const uuid = part.toLowerCase();
    if (!UUID.test(uuid)) {
      invalid.push(part.slice(0, 40));
    } else if (!uuids.includes(uuid)) {
      uuids.push(uuid);
    }
  }
  return { uuids, invalid };
}

export const isUuid = (value) => typeof value === 'string' && UUID.test(value.trim().toLowerCase());

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');
  const pick = (key, list) => {
    const value = source[key] === undefined || source[key] === null ? '' : String(source[key]);
    return list.includes(value) ? value : DEFAULT_CONFIG[key];
  };
  const typedUrl = text('url');
  const url = parseServerUrl(typedUrl);
  const channels = parseUuids(source.channels);
  const production = parseUuids(source.production);
  return {
    url,
    urlInvalid: Boolean(typedUrl) && !url,
    channels: channels.uuids,
    production: production.uuids,
    invalidUuids: [...channels.invalid, ...production.invalid],
    pollIntervalMs: Number(pick('poll_interval', POLL_INTERVALS)) * 1000,
    staleAfterMs: Number(pick('stale_after', STALE_AFTER)) * 60_000,
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
