# Volkszähler

[Volkszähler](https://volkszaehler.org/) is the open-source smart meter
project widely used in Germany: [vzlogger](https://github.com/volkszaehler/vzlogger)
reads the meters (an optical reader on an SML smart meter, S0 pulses, a gas
meter, temperature sensors…) and the middleware stores the values in a
database. This integration reads the JSON API of the middleware and brings
every channel into Gladys: one device per channel, with its current value
(power, flow, temperature…) and, for electricity, heat, gas and water meters,
the meter reading. The electric meter readings can be used by the energy tab of
Gladys. A scene can react when a channel stops updating, read the consumption
of a day or a month, and add values from Gladys to Volkszähler; a dashboard
widget shows the meters at a glance.

Tested against the official volkszaehler/volkszaehler Docker image (with
MariaDB), with channels of every kind created and values added through its
API. Developed without the hardware: feedback welcome on
[the issues](https://github.com/guim31/gladys-volkszaehler/issues).

## What you need

- Gladys Assistant 5.2.0 or later.
- A Volkszähler middleware reachable from the Gladys machine: a Raspberry Pi
  with the Volkszähler image, a classic install, or the Docker image.
- Its channels **public**, or their UUIDs (no login: the middleware has no
  authentication).

The integration only reads, unless you use the scene action "Add a value to
Volkszähler": then it only adds values to the channel you name.

## Getting started

### 1. Find the address and the channels

Open the Volkszähler frontend in a browser and note the address:
`http://192.168.1.20` for a Raspberry Pi, `http://192.168.1.20:8080` for the
Docker image. You can paste the address of the frontend or of the middleware
(`…/middleware.php`): the integration finds the middleware. The UUID of a
channel is in its details (the "i" button in the channel list of the
frontend).

### 2. Configure the integration

In Gladys, open the integration's configuration page:

- **Volkszähler address**: the address noted above.
- **Channels to follow**: UUIDs of channels or groups, separated by commas. A
  group brings all its channels, private ones included. Empty: every public
  channel.
- **Production channels**: UUIDs of the channels that measure a production
  (solar panels, the feed-in register 2.8.0 of a smart meter). Gladys counts
  them as production, not as consumption.
- **Refresh interval**: from 10 seconds to 5 minutes, 30 seconds by default.
  Each refresh is a single request for every channel.
- **Channel stopped after**: a channel without a new value for this long counts
  as stopped (15 minutes by default, "Never" to turn the check off).
- **Language of the names and messages**: language of the feature names, the
  scene variables and the errors.

Then click **Test the connection**: it reads the middleware and tells the
number of channels, of meter readings, of stopped channels, and of UUIDs not
found.

### 3. Add the devices

Open the **Discover** tab of the integration: there is one device per channel,
named after its title. Add the ones you want. A channel given an initial
consumption later shows the device as updated: click **Update** to add its
meter reading. A renamed channel keeps its first name in Gladys.

## The devices

Each channel has a **current value** feature, typed by the channel type:

| Volkszähler channel type                      | In Gladys                            |
| --------------------------------------------- | ------------------------------------ |
| El. energy (S0 pulses, power readings), meter | Power in W (signed)                  |
| Voltage, current                              | Voltage, current                     |
| Gas (pulses, sensor, meter)                   | Gas flow in m³/h                     |
| Water (pulses, meter), flow                   | Water flow in m³/h                   |
| Heat (pulses, sensor, meter)                  | Heat output in W                     |
| Temperature, humidity, pressure               | Temperature, humidity, pressure      |
| Wind speed, illumination, CO2 concentration   | Speed, light, CO2                    |
| Fill level                                    | Volume in litres                     |
| Sensor, counter (unit of your choice)         | Typed by its unit, generic otherwise |
| Frequency, working hours, other units         | Generic sensor, the unit in its name |

The electricity, heat, gas and water channels also get a **meter reading**:

- for a meter that stores its register (an SML smart meter read by vzlogger,
  type "electric meter", "gas meter"…), the last reading itself, every refresh;
- for a pulse or power channel, only when the channel has an **initial
  consumption** (set it in the channel properties, 0 if unknown): the initial
  consumption plus everything counted since the first value, every 5 minutes,
  as the "total" column of the frontend. Grouped by day like the frontend, the
  first day of the channel is left out: a constant offset, without effect on
  the consumption computed by Gladys.

An electric meter reading is an energy index in kWh, which the energy tab of
Gladys turns into consumption and cost; with the channel listed in
**Production channels**, it counts as production. Gas and water readings are in
m³, heat in kWh (kept out of the energy tab, which would price it as
electricity).

A pulse counter has no row while nothing flows: its power falls as time passes
without a pulse (one pulse over the time since the last one, at most), as the
meter would show, and it never counts as stopped. The last value of another
**stopped** channel is not sent again as if it were fresh. The device badge
shows "local", and "unreachable" while the middleware does not answer.

## Dashboard

The **Volkszähler** widget has two settings:

- **Device (empty: overview)**: empty, it shows the number of channels updating
  and stopped, then one row per channel with its value, the stopped ones first;
  with a device, its current value and meter reading as live tiles, the
  consumption of the day and the time of the last update;
- **Blocks of a device**: hide the consumption of the day or the last update.

## Scenes

### Triggers

**Volkszähler channel stopped or back**: a channel got no new value for the
delay set in **Channel stopped after** (vzlogger stopped, a reader fell off the
meter), or updates again. Filters: the device, and the change (Stopped,
Updating again). Variables: the channel, its UUID, the state, the minutes since
the last value and the last value. Nothing fires at the start of the
integration, only on a change seen while it runs.

### Actions

**Read a Volkszähler consumption**: the consumption of a meter over a period
(today, yesterday, this month, last month, this year), in kWh for electricity
and heat, m³ for gas, litres for water, as computed by the middleware. Outputs:
**Consumption** and **Unit**, for the next actions of the scene.

**Add a value to Volkszähler**: adds a number to a channel, now. Fields:
**Channel UUID** and **Value** (a scene variable, for example a value read by
"Get device value" just before). Output: **Added**. Create the channel in
Volkszähler first (a "Sensor" with your unit, for example).

### Scene ideas

- **Daily report**: every morning, "Read a Volkszähler consumption" (yesterday)
  on the meter, then a message "Yesterday: {{consumption}} {{unit}}".
- **Reader fallen off**: trigger "Volkszähler channel stopped or back", change
  "Stopped" → message "{{channel_name}} stopped {{minutes}} min ago".
- **A Zigbee sensor in Volkszähler**: trigger on the temperature of a Gladys
  sensor, "Get device value", then "Add a value to Volkszähler" on a sensor
  channel.

## Troubleshooting

- **"Volkszähler does not answer"**: check the address in a browser from a
  machine on the same network as Gladys. The container of the integration does
  not resolve `.local` names: prefer the IP address.
- **"No Volkszähler middleware at this address"**: the address opens another
  web page. Try `http://address/middleware.php/channel.json` in a browser: it
  must answer a JSON list.
- **No channel found**: make the channels public in the frontend, or enter
  their UUIDs (or the UUID of a group) in **Channels to follow**.
- **No meter reading on a pulse channel**: set its initial consumption, then
  **Update** the device in the Discover tab.
- **A channel shows as stopped while it updates**: the clocks of Gladys and of
  the Volkszähler server differ, or the channel is written less often than the
  delay. Set **Channel stopped after** higher.

## Limits

- One middleware per installation of the integration.
- The history already in Volkszähler is not imported into Gladys.
- Virtual channels and channels with a unit of your choice get a generic
  sensor when their unit is not one Gladys knows, and no meter reading.
- The middleware has no authentication: anyone on the network can read it, and
  add values. Keep it on your local network.
- The meter reading of a pulse channel is computed over the whole history,
  grouped by day: on a large database, this is the heaviest request, so it is
  made every 5 minutes and only for the devices added.
