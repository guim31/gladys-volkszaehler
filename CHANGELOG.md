# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- Volkszähler channels in Gladys: one device per channel, from the public
  channels or the UUIDs of channels and groups, read locally through the
  middleware JSON API (Docker image or classic install).
- The current value typed by the channel type: power, voltage, current, gas and
  water flow, heat output, temperature, humidity, pressure, wind speed,
  illuminance, CO2, fill level; a generic sensor with its unit otherwise.
- Meter readings for electricity, heat, gas and water: the register of an SML
  meter, or the total of a pulse channel with an initial consumption. Electric
  readings feed the energy tab of Gladys, as consumption or as production.
- Pulse counters whose power falls when no pulse comes.
- Stopped channels: their old value is never sent as fresh, and the scene
  trigger "Volkszähler channel stopped or back" fires when a channel stops or
  updates again.
- Scene actions "Read a Volkszähler consumption" and "Add a value to
  Volkszähler".
- Dashboard widget "Volkszähler": overview, or one meter with its reading and
  the consumption of the day.
- "Test the connection" action, refresh interval from 10 seconds to 5 minutes,
  English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-volkszaehler/commits/main
