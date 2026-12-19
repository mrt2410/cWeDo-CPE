# Feature requests

Ideas that have been asked for but not built. Each entry says what's wanted, why it
doesn't work today, and what it would take.

## Connect to multiple Smarthubs at once

**Status:** Phase 1 and Phase 2 implemented 2026-12-19 (issue #13).

**Phase 1 implemented:**

- Up to **3** Smarthubs (`MAX_HUBS = 3`) can connect simultaneously. The Search button and
  disconnected hub rows are only disabled/blocked once 3 hubs are connected.
- Slots `#1`, `#2`, `#3` are assigned automatically in connection order. When 2–3 hubs are
  connected, rows in the Choose Smarthub panel can be reordered by **drag-and-drop** (via the
  grip handle or anywhere on the row outside buttons, mouse and touch) as well as the `▲`/`▼`
  swap buttons.
- The panel's bottom action button stays `↻` ("Search again") with 0 hubs connected, and
  switches to a green-tinted **`+`** ("Add another Smarthub") button once 1–2 hubs are
  connected (disabled at 3).
- Diagnostics log lines from connected hubs always carry their `[hub name]` prefix from the
  first connected hub, so entries from multiple hubs can be distinguished consistently.
- The top-right `#hubbox` wraps the single blue `#hub` pill (stacking connected hub names with
  matching colour slot badges when 2–3 are connected) above compact stacked `#hubports` rows
  (`64×52px` tiles, shrinking further on short viewports). See [port-tiles.md](port-tiles.md).
- Sensor, port, and motor state live per hub on `h.io` (`createHubIO()` in
  [js/blocks/core.js](../js/blocks/core.js)), and command/event paths accept an optional target
  hub `h` (defaulting to slot 1 so existing programs and tests behave identically).
- Auto-reconnect persists up to 3 hubs under `wedo:lastHubs` in slot order while keeping
  `wedo:lastHub` updated for backward compatibility (in both [js/app.js](../js/app.js) and
  [js/ble/capacitor-ble-shim.js](../js/ble/capacitor-ble-shim.js)).
- Covered by `test/multi-hub.test.js` and `test/ble/capacitor-ble-shim.test.js`.

**Phase 2 implemented (stack-level targeting):**

- Each stack can target slot `1`, `2`, or `3` via optional `stack.hub` in `.wedo.json`
  (omitted when `1`, so all existing programs and recipes stay backward-compatible).
  `test/recipe-rules.js` validates `stack.hub`.
- Start blocks show a colour-coded `#1`/`#2`/`#3` badge (`.stackhub`) **only when 2+ hubs are
  connected or the stack is explicitly set to `#2`/`#3`**. Tapping cycles up to the number of
  currently connected hubs (e.g. `#1 → #2 → #1` with 2 hubs connected, `#1 → #2 → #3 → #1` with
  3 hubs; stale `#2`/`#3` wraps back to `#1`). Dragging a Start block preserves its hub slot.
- **Per-motor port selection (2 motors on one hub):** When a stack's target hub has external
  motors attached on **both** Port 1 and Port 2, Motor blocks show a `.motorport` pill
  (`1+2` default, `P1`, `P2`) that cycles on tap and stores optional `item.port` (`1 | 2`,
  omitted for both). When only 0 or 1 motor is attached (regardless of port), the pill is
  hidden (stale explicit `port` stays visible until tapped to reset). Commands and motor
  state (`power`/`dir`) route to Port 1, Port 2, or both accordingly; hub-internal ports 3–6
  are ignored for motor detection.
- `runStack()` records `r.hubSlot` and routes motor, RGB LED, piezo, sensor waits, and
  distance reads to `runnerHub(r)`. A stack targeting a disconnected slot skips commands
  and never falls back to Hub `#1`.
- `StartOnButtonPressBlock` triggers only stacks matching the pressed hub's slot, and
  disconnecting/powering off a hub halts only stacks running on that hub's slot.
- Covered by `test/multi-hub-targeting.test.js`. Still needs manual verification with 2–3
  physical Smarthubs in a real browser.
