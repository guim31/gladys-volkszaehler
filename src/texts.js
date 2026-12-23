// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// feature names, connection status, errors, the "Test the connection" report,
// scene event variables and scene action errors. Four languages, the four of
// the Gladys interface; German says "du", Spanish "usted". test/i18n.test.js
// checks every table.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './vz/client.js';

export const LANGUAGE_FALLBACK = 'en';

/**
 * An action failure: Gladys shows in red what a handler throws, in green what
 * it returns. The message is the multi-language object.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// The name of the current value feature, by kind of channel (src/vz/model.js).
export const TYPE_TEXT = {
  electric: { en: 'Power', fr: 'Puissance', de: 'Leistung', es: 'Potencia' },
  heat: {
    en: 'Heat output',
    fr: 'Puissance thermique',
    de: 'Wärmeleistung',
    es: 'Potencia térmica',
  },
  voltage: { en: 'Voltage', fr: 'Tension', de: 'Spannung', es: 'Tensión' },
  current: { en: 'Current', fr: 'Courant', de: 'Strom', es: 'Corriente' },
  gas: { en: 'Gas flow', fr: 'Débit de gaz', de: 'Gasdurchfluss', es: 'Caudal de gas' },
  water: { en: 'Water flow', fr: "Débit d'eau", de: 'Wasserdurchfluss', es: 'Caudal de agua' },
  flow: { en: 'Flow', fr: 'Débit', de: 'Durchfluss', es: 'Caudal' },
  filllevel: {
    en: 'Fill level',
    fr: 'Niveau de remplissage',
    de: 'Füllstand',
    es: 'Nivel de llenado',
  },
  temperature: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
  humidity: { en: 'Humidity', fr: 'Humidité', de: 'Luftfeuchtigkeit', es: 'Humedad' },
  pressure: { en: 'Pressure', fr: 'Pression', de: 'Luftdruck', es: 'Presión' },
  windspeed: {
    en: 'Wind speed',
    fr: 'Vitesse du vent',
    de: 'Windgeschwindigkeit',
    es: 'Velocidad del viento',
  },
  illumination: {
    en: 'Illuminance',
    fr: 'Éclairement',
    de: 'Beleuchtungsstärke',
    es: 'Iluminancia',
  },
  co2: { en: 'CO2', fr: 'CO2', de: 'CO2', es: 'CO2' },
  particulate: {
    en: 'Particulate matter',
    fr: 'Particules fines',
    de: 'Feinstaub',
    es: 'Partículas finas',
  },
  percent: { en: 'Percentage', fr: 'Pourcentage', de: 'Prozent', es: 'Porcentaje' },
  generic: { en: 'Value', fr: 'Valeur', de: 'Wert', es: 'Valor' },
};

export const FEATURE_TEXT = {
  total: {
    en: 'Meter reading',
    fr: 'Index du compteur',
    de: 'Zählerstand',
    es: 'Lectura del contador',
  },
};

export const CONNECTION_TEXT = {
  noUrl: {
    en: 'Enter the address of your Volkszähler middleware in the configuration.',
    fr: "Saisissez l'adresse de votre middleware Volkszähler dans la configuration.",
    de: 'Gib die Adresse deiner Volkszähler-Middleware in der Konfiguration ein.',
    es: 'Introduzca la dirección de su middleware Volkszähler en la configuración.',
  },
  invalidUrl: {
    en: 'Address not understood, e.g. 192.168.1.20 or http://192.168.1.20:8080',
    fr: 'Adresse incomprise, ex. 192.168.1.20 ou http://192.168.1.20:8080',
    de: 'Adresse nicht verstanden, z. B. 192.168.1.20 oder http://192.168.1.20:8080',
    es: 'Dirección no válida, p. ej. 192.168.1.20 o http://192.168.1.20:8080',
  },
};

// One short explanation per error kind of the client.
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'Volkszähler does not answer (is the server on?)',
    fr: 'Volkszähler ne répond pas (le serveur est-il allumé ?)',
    de: 'Volkszähler antwortet nicht (ist der Server an?)',
    es: 'Volkszähler no responde (¿está encendido el servidor?)',
  },
  [ERROR_KINDS.NOT_VOLKSZAEHLER]: {
    en: 'No Volkszähler middleware at this address (path /middleware.php?)',
    fr: 'Pas de middleware Volkszähler à cette adresse (chemin /middleware.php ?)',
    de: 'Keine Volkszähler-Middleware unter dieser Adresse (Pfad /middleware.php?)',
    es: 'No hay middleware Volkszähler en esta dirección (¿ruta /middleware.php?)',
  },
  [ERROR_KINDS.UNKNOWN_UUID]: {
    en: 'Volkszähler does not know this UUID',
    fr: 'Volkszähler ne connaît pas cet UUID',
    de: 'Volkszähler kennt diese UUID nicht',
    es: 'Volkszähler no conoce este UUID',
  },
  [ERROR_KINDS.REFUSED]: {
    en: 'Request refused by Volkszähler, see the logs',
    fr: 'Requête refusée par Volkszähler, voir les logs',
    de: 'Anfrage von Volkszähler abgelehnt, sieh in den Protokollen nach',
    es: 'Solicitud rechazada por Volkszähler, consulte los registros',
  },
  [ERROR_KINDS.HTTP]: {
    en: 'Unexpected answer from Volkszähler, see the logs',
    fr: 'Réponse inattendue de Volkszähler, voir les logs',
    de: 'Unerwartete Antwort von Volkszähler, sieh in den Protokollen nach',
    es: 'Respuesta inesperada de Volkszähler, consulte los registros',
  },
};

// The state of a channel, in words (scene event variable).
export const CHANNEL_STATUS_TEXT = {
  stopped: { en: 'Stopped', fr: 'Arrêté', de: 'Gestoppt', es: 'Detenido' },
  resumed: {
    en: 'Updating again',
    fr: 'De nouveau à jour',
    de: 'Wieder aktuell',
    es: 'Activo de nuevo',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    ok: 'OK',
    channels: (count) => `${count} channel(s)`,
    stopped: (count) => `${count} stopped`,
    meters: (count) => `${count} meter reading(s)`,
    unknown: (count) => `${count} UUID(s) not found`,
    publicOnly: 'public channels (no UUID entered)',
  },
  fr: {
    ok: 'OK',
    channels: (count) => `${count} canal/canaux`,
    stopped: (count) => `${count} arrêté(s)`,
    meters: (count) => `${count} index de compteur`,
    unknown: (count) => `${count} UUID introuvable(s)`,
    publicOnly: 'canaux publics (aucun UUID saisi)',
  },
  de: {
    ok: 'OK',
    channels: (count) => `${count} Kanal/Kanäle`,
    stopped: (count) => `${count} gestoppt`,
    meters: (count) => `${count} Zählerstand/-stände`,
    unknown: (count) => `${count} UUID(s) nicht gefunden`,
    publicOnly: 'öffentliche Kanäle (keine UUID eingegeben)',
  },
  es: {
    ok: 'OK',
    channels: (count) => `${count} canal(es)`,
    stopped: (count) => `${count} detenido(s)`,
    meters: (count) => `${count} lectura(s) de contador`,
    unknown: (count) => `${count} UUID no encontrado(s)`,
    publicOnly: 'canales públicos (ningún UUID introducido)',
  },
};

// Errors of the actions and scene actions (shown in red, or in the scene logs).
export const ACTION_TEXT = {
  noServer: {
    en: 'No Volkszähler middleware is configured.',
    fr: "Aucun middleware Volkszähler n'est configuré.",
    de: 'Keine Volkszähler-Middleware ist konfiguriert.',
    es: 'No hay ningún middleware Volkszähler configurado.',
  },
  noChannel: {
    en: 'No channel found: enter UUIDs, or make channels public in Volkszähler.',
    fr: 'Aucun canal trouvé : saisissez des UUID, ou rendez des canaux publics dans Volkszähler.',
    de: 'Kein Kanal gefunden: Gib UUIDs ein oder mache Kanäle in Volkszähler öffentlich.',
    es: 'No se encontró ningún canal: introduzca UUID o haga públicos canales en Volkszähler.',
  },
  badUuid: {
    en: 'The channel is not a UUID (e.g. 12345678-90ab-cdef-1234-567890abcdef).',
    fr: "Le canal n'est pas un UUID (ex. 12345678-90ab-cdef-1234-567890abcdef).",
    de: 'Der Kanal ist keine UUID (z. B. 12345678-90ab-cdef-1234-567890abcdef).',
    es: 'El canal no es un UUID (p. ej. 12345678-90ab-cdef-1234-567890abcdef).',
  },
  badValue: {
    en: 'The value to send is not a number.',
    fr: "La valeur à envoyer n'est pas un nombre.",
    de: 'Der zu sendende Wert ist keine Zahl.',
    es: 'El valor que se va a enviar no es un número.',
  },
  noDevice: {
    en: 'Choose a Volkszähler device.',
    fr: 'Choisissez un appareil Volkszähler.',
    de: 'Wähle ein Volkszähler-Gerät.',
    es: 'Elija un dispositivo Volkszähler.',
  },
  noConsumption: {
    en: 'This channel has no consumption (only electricity, heat, gas and water have one).',
    fr: "Ce canal n'a pas de consommation (seuls électricité, chaleur, gaz et eau en ont une).",
    de: 'Dieser Kanal hat keinen Verbrauch (nur Strom, Wärme, Gas und Wasser haben einen).',
    es: 'Este canal no tiene consumo (solo electricidad, calor, gas y agua lo tienen).',
  },
  badPeriod: {
    en: 'Unknown period.',
    fr: 'Période inconnue.',
    de: 'Unbekannter Zeitraum.',
    es: 'Periodo desconocido.',
  },
};

/** "Name: text", with the space French puts before a colon. */
export const labelled = (name, text, language) =>
  `${name}${language === 'fr' ? ' : ' : ': '}${text}`;

export const pick = (text, language) => text[language] ?? text[LANGUAGE_FALLBACK];

/** Every language of a table, each through `render`. */
export const translate = (text, render = (value) => value) =>
  Object.fromEntries(
    Object.entries(text).map(([language, value]) => [language, render(value, language)]),
  );

/** A number written the way the language writes it (decimal comma in fr, de, es). */
export const formatNumber = (value, language, digits = 1) =>
  new Intl.NumberFormat(language, { maximumFractionDigits: digits }).format(value);

/** A duration since a date, "12 min", "3 h", "2 d" ("j" in French, "T" in German). */
export function formatAge(ms, language) {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 48) {
    return `${hours} ${language === 'de' ? 'Std.' : 'h'}`;
  }
  const day = { en: 'd', fr: 'j', de: 'T', es: 'd' }[language] ?? 'd';
  return `${Math.round(hours / 24)} ${day}`;
}
