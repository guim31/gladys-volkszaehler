// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`): keys permanent once published.
//
//   - `add_value` adds a number to a Volkszähler channel, now: a Gladys sensor
//     (or any value of a scene) logged next to the meters, with the history
//     and the graphs of Volkszähler.
//   - `read_consumption` reads the consumption of a device over a period
//     (today, yesterday, this month…) for the next actions of the scene: a
//     daily message, a threshold checked by a condition.
//
// The core substitutes the scene variables in the fields before relaying them.
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  add_value: (hub, { fields = {} }) =>
    hub.addValue({ channel: fields.channel, value: fields.value }),
  read_consumption: (hub, { fields = {} }) =>
    hub.readConsumption({ device: fields.device, period: fields.period }),
};
