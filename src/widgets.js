// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `channels`.
//
// The use case: a glance at the meters and sensors of Volkszähler, and at the
// channels that stopped (vzlogger down, an optical reader fallen off the
// meter), something the device tiles of Gladys never say.
//
//   - No device chosen: two tiles (channels updating, channels stopped), then
//     one row per channel with its value, orange when it stopped.
//   - A device chosen: its current value and meter reading as live tiles
//     (bound to the device features, they follow the states without a
//     refresh), the consumption of the day, and a freshness row.
//
// The optional blocks (consumption of the day, freshness row) can be hidden
// with the `show` setting. Budget (8 components, 2 texts): at most three
// tiles and one status list of eight rows, or one text.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { FEATURES, deviceIds, displayUnit } from './devices.js';
import { WIDGET_KEY, periodRange } from './hub.js';
import { ERROR_KINDS } from './vz/client.js';
import { formatAge, formatNumber, labelled, pick } from './texts.js';

export const MAX_ROWS = 8;

// Blocks of a device view that the `show` setting can hide.
export const BLOCKS = Object.freeze(['today', 'status']);

// The consumption of the day of a device, kept this long between two widget reads.
const TODAY_TTL_MS = 60_000;

export const TEXT = {
  noServer: {
    en: 'No Volkszähler channel yet: enter the address of the middleware in the configuration.',
    fr: "Aucun canal Volkszähler pour l'instant : saisissez l'adresse du middleware dans la configuration.",
    de: 'Noch kein Volkszähler-Kanal: Gib die Adresse der Middleware in der Konfiguration ein.',
    es: 'Aún no hay ningún canal Volkszähler: introduzca la dirección del middleware en la configuración.',
  },
  gone: {
    en: 'This channel is no longer read from Volkszähler (UUID removed or deleted).',
    fr: "Ce canal n'est plus lu dans Volkszähler (UUID retiré ou supprimé).",
    de: 'Dieser Kanal wird nicht mehr aus Volkszähler gelesen (UUID entfernt oder gelöscht).',
    es: 'Este canal ya no se lee de Volkszähler (UUID quitado o eliminado).',
  },
  updating: { en: 'Updating', fr: 'À jour', de: 'Aktuell', es: 'Activos' },
  stopped: { en: 'Stopped', fr: 'Arrêtés', de: 'Gestoppt', es: 'Detenidos' },
  today: { en: 'Today', fr: "Aujourd'hui", de: 'Heute', es: 'Hoy' },
  value: { en: 'Now', fr: 'Actuel', de: 'Aktuell', es: 'Actual' },
  total: { en: 'Meter', fr: 'Index', de: 'Zählerstand', es: 'Contador' },
  stoppedFor: { en: 'stopped', fr: 'arrêté', de: 'gestoppt', es: 'detenido' },
  updated: { en: 'updated', fr: 'mis à jour', de: 'aktualisiert', es: 'actualizado' },
  ago: { en: 'ago', fr: 'il y a', de: 'vor', es: 'hace' },
  noValue: { en: 'No value yet', fr: 'Aucune valeur', de: 'Noch kein Wert', es: 'Sin valor' },
  unreachable: {
    en: 'Volkszähler unreachable',
    fr: 'Volkszähler injoignable',
    de: 'Volkszähler nicht erreichbar',
    es: 'Volkszähler inaccesible',
  },
  notFound: {
    en: 'No middleware at this address',
    fr: "Pas de middleware à l'adresse",
    de: 'Keine Middleware unter der Adresse',
    es: 'Sin middleware en la dirección',
  },
};

const text = (key, language) => pick(TEXT[key], language);

/** "updated 3 min ago", in the word order of each language. */
function age(ms, language) {
  const duration = formatAge(ms, language);
  return language === 'en'
    ? `${text('updated', language)} ${duration} ${text('ago', language)}`
    : `${text('updated', language)} ${text('ago', language)} ${duration}`;
}

/** One row for a failing server: short enough for a status row (40). */
function errorRow(kind, language) {
  return {
    label: 'Volkszähler',
    value: text(kind === ERROR_KINDS.UNREACHABLE ? 'unreachable' : 'notFound', language),
    color: WIDGET_COLORS.DANGER,
  };
}

/** The value of a view as a row text: "1,234.5 W", "stopped: 3 h", "No value yet". */
function rowValue(view, language) {
  if (view.stale) {
    return labelled(text('stoppedFor', language), formatAge(view.ageMs, language), language);
  }
  if (view.value === null) {
    return text('noValue', language);
  }
  const unit = displayUnit(view.channel);
  return `${formatNumber(view.value, language, 2)}${unit ? ` ${unit}` : ''}`.slice(0, 40);
}

function overview(hub, language) {
  const views = hub.channels.map((channel) => hub.view(channel));
  const stopped = views.filter((view) => view.stale).length;
  const valued = views.filter((view) => view.value !== null).length;
  const components = [
    {
      type: 'value',
      value: valued - stopped,
      label: text('updating', language),
      icon: 'activity',
      color: WIDGET_COLORS.SUCCESS,
    },
    {
      type: 'value',
      value: stopped,
      label: text('stopped', language),
      icon: 'alert-triangle',
      color: stopped ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
    },
  ];
  const rows = hub.error ? [errorRow(hub.error.kind, language)] : [];
  // The stopped channels first: they are the reason to look.
  const ordered = [...views.filter((view) => view.stale), ...views.filter((view) => !view.stale)];
  for (const view of ordered.slice(0, MAX_ROWS - rows.length)) {
    rows.push({
      label: view.name.slice(0, 40),
      value: rowValue(view, language),
      color: view.stale ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
    });
  }
  if (rows.length) {
    components.push({ type: 'status', items: rows });
  }
  return components;
}

async function deviceContent(hub, view, language, show) {
  const ids = deviceIds(hub.gladys, view.channel.uuid);
  const components = [
    {
      type: 'value',
      label: text('value', language),
      device_feature: ids.feature(FEATURES.VALUE),
    },
  ];
  if (view.total !== null) {
    components.push({
      type: 'value',
      label: text('total', language),
      device_feature: ids.feature(FEATURES.TOTAL),
    });
  }
  if (show.includes('today') && view.channel.consumption) {
    const today = await todayConsumption(hub, view.channel);
    if (today) {
      components.push({
        type: 'value',
        label: text('today', language),
        value: today.value,
        unit: today.unit,
        icon: 'bar-chart-2',
      });
    }
  }
  if (show.includes('status') || hub.error) {
    const rows = hub.error ? [errorRow(hub.error.kind, language)] : [];
    rows.push({
      label: view.name.slice(0, 40),
      value:
        view.stale || view.ageMs === null
          ? rowValue(view, language)
          : age(view.ageMs, language).slice(0, 40),
      color: view.stale ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
    });
    components.push({ type: 'status', items: rows });
  }
  return components;
}

/** The consumption since midnight, kept a minute; null when the middleware fails. */
async function todayConsumption(hub, channel) {
  hub.todayCache ??= new Map();
  const cache = hub.todayCache;
  const now = hub.now();
  const cached = cache.get(channel.uuid);
  if (cached && now - cached.at < TODAY_TTL_MS) {
    return cached.result;
  }
  let result = null;
  try {
    const [from, to] = periodRange('today', now);
    result = await hub.consumption(channel, from, to);
  } catch (err) {
    if (!err.kind) {
      throw err;
    }
  }
  cache.set(channel.uuid, { at: now, result });
  return result;
}

/** The `show` setting: every block when not set. */
function blocksOf(settings) {
  return Array.isArray(settings.show) ? settings.show.filter((b) => BLOCKS.includes(b)) : BLOCKS;
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(hub, { settings = {}, language = 'en' } = {}) {
      if (!hub.client || (hub.discoveredAt === 0 && !hub.error)) {
        return {
          ttl_seconds: 60,
          components: [{ type: 'text', text: text('noServer', language) }],
        };
      }
      if (settings.device) {
        const channel = hub.channelOf(settings.device);
        if (!channel) {
          return { ttl_seconds: 60, components: [{ type: 'text', text: text('gone', language) }] };
        }
        return {
          ttl_seconds: 60,
          components: await deviceContent(hub, hub.view(channel), language, blocksOf(settings)),
        };
      }
      return { ttl_seconds: 60, components: overview(hub, language) };
    },
  },
};
