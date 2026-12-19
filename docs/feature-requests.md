# Feature requests

Ideas that have been asked for but not built. Each entry says what's wanted, why it
doesn't work today, and what it would take.

## Connect to multiple Smarthubs at once

**Status:** Phase 1 implemented 2026-12-19 (issue #13); Phase 2 (program/block targeting) not started.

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
- Covered by `test/multi-hub.test.js` and `test/ble/capacitor-ble-shim.test.js`. Still needs
  manual verification with 2–3 physical Smarthubs in a real browser.

**Phase 2 remaining (program targeting):**

- Today all blocks execute against slot 1 (`connectedHub()`).
- Open question: how a block/stack chooses its target hub slot (`1`, `2`, `3`) — stack-level
  assignment, per-block selector, or hybrid — and how that field is stored in `.wedo.json`
  programs while defaulting omitted fields to slot 1.
