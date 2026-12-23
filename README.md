# Volkszähler for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com/) integration for
[Volkszähler](https://volkszaehler.org/), the open-source smart meter project
(vzlogger and its middleware), read locally through the middleware JSON API.

> Developed without the hardware: feedback welcome. Tested against the official
> `volkszaehler/volkszaehler` Docker image with MariaDB; no real meter, reader or
> vzlogger was at hand.

## Features

- **One device per channel**: the public channels, or the UUIDs of channels and
  groups you enter (a group brings all its channels, private ones included).
- **The current value, typed by the channel type**: power (signed), voltage,
  current, gas and water flow in m³/h, heat output, temperature, humidity,
  pressure, wind speed, illuminance, CO2, fill level; a sensor with a unit of
  your choice is typed by its unit, generic otherwise (the unit in its name).
- **Meter readings**: the register of a meter read by vzlogger (SML smart
  meter, "electric meter", "gas meter"…), or, for a pulse or power channel
  with an initial consumption, the total of the frontend. Electric readings are
  an energy index in kWh, which the energy tab of Gladys 5.2+ turns into
  consumption and cost; production channels (solar, feed-in) count as
  production. Gas and water in m³.
- **Pulse counters done right**: no pulse is no consumption, so their power
  falls as time passes without a pulse instead of keeping the last rate.
- **Stopped channels**: a channel without a new value for a configurable delay
  is never presented as fresh, and fires a scene trigger; so does its return.
- **Scene actions**: "Read a Volkszähler consumption" (today, yesterday, this
  month, last month, this year) and "Add a value to Volkszähler" (log a Gladys
  value in a channel).
- **Dashboard widget "Volkszähler"**: every channel at a glance, or one meter
  with its live value, its reading and the consumption of the day.
- **Light on the server**: one request per refresh (30 s by default, 10 s to
  5 min) for every channel; the totals over the whole history every 5 minutes,
  for the devices added only; only the changes are published to Gladys.
- English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.1.0 or later (5.2.0 or later for the energy tab).
- A Volkszähler middleware reachable from Gladys on the local network (the
  Raspberry Pi image, a classic install, or the Docker image).
- Public channels, or their UUIDs. The middleware has no authentication.

## Installation

1. In Gladys, open **Integrations → Install from GitHub** and enter
   `https://github.com/guim31/gladys-volkszaehler`.
2. In the **Configuration** tab, enter the address of Volkszähler (the
   frontend or the middleware), optionally the UUIDs to follow, then **Test the
   connection**.
3. Add the devices from the **Discover** tab.

The user documentation is in [`docs/`](docs/en.md) (English, French, German,
Spanish).

## How it works

The middleware answers at the root of the Docker image and under
`/middleware.php` on a classic install: the integration tries the address
entered, then `/middleware.php` below it. At each refresh, one
`GET data.json?uuid[]=…&from=now` returns the last tuple of every channel, and
`…&options=raw` the register of the meters that store one. Every 5 minutes,
`from=0&tuples=1&group=day` gives the consumption since the first value of the
pulse and power channels that have an initial consumption, as the frontend
computes its "total" column. Gladys does not poll the devices
(`should_poll: false`): the container reads Volkszähler on its own timer.

Only the devices added to Gladys receive states, only when a value changes
(rounded), within 240 states a minute, with a heartbeat every 6 hours while the
channel updates.

## Checked on a real Volkszähler, and what was not

Tested against the `volkszaehler/volkszaehler` image (December 2026) and
MariaDB 11, in containers: electric meter (SML register), S0 pulses with an
initial consumption, power sensor, gas pulses, water pulses, temperature,
humidity, voltage, a universal sensor in ppm, a private channel, a group, and
an empty channel, created and filled through the API. The recorded answers are
in `test/fixtures/volkszaehler/`. The image of the integration was run within
the Gladys sandbox constraints (read-only, no capability, 256 MB) against it:
discovery, values, meter readings, consumption of a period, a value added, an
unknown UUID, the middleware stopped and back.

Not checked: a real meter read by vzlogger, a classic Apache install (its
`/middleware.php` path is covered by the tests only), a very large database,
and an actual Gladys instance (the tests use the fake Gladys of the SDK).

## Limitations

- One middleware per installation.
- The history already in Volkszähler is not imported.
- Virtual channels and channels with a unit of your choice have no meter
  reading.
- `.local` names are not resolved in the container: use the IP address.

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests use the fake Gladys of the SDK (`@gladysassistant/integration-sdk/testing`)
and an in-memory middleware (`test/helpers/fakeVz.js`) serving the real answers
of `test/fixtures/volkszaehler/`. See [`CLAUDE.md`](CLAUDE.md) for the project
rules.

## Credits

- [Volkszähler](https://github.com/volkszaehler/volkszaehler.org) (GPL-3.0):
  only its HTTP API is used, no code is copied; the channel types and their
  units follow its `EntityDefinition.json`, the meter totals its frontend.
- The Home Assistant [`volkszaehler`](https://www.home-assistant.io/integrations/volkszaehler/)
  integration (Apache-2.0) and the
  [`volkszaehler`](https://github.com/home-assistant-ecosystem/python-volkszaehler)
  Python library (MIT) by Fabian Affolter inspired the scope.
- The cover uses the official Volkszähler logo (`misc/graphics/logo_white.svg`
  of the volkszaehler.org repository).

## Disclaimer

This project is not affiliated with, endorsed or sponsored by the
volkszaehler.org project.

## License

Apache-2.0
