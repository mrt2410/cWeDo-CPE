# Port tiles (Port 1 / Port 2)

While 1–3 Smarthubs are connected, compact port rows under the hub widget (top-right) show
what is plugged into each hub's external ports, 1 and 2. Issues #3 and #13.

- **Icons:** reuses the block-palette art from `data/bundle.js` — `MotorPowerBlock`
  (motor + gauge) for a motor, `AnyTilt` (shaking brick) for the tilt sensor,
  `AnyDistanceChange` (arrows brick) for the distance sensor — plus a `?` for a device the
  app doesn't recognise and a dashed empty tile when nothing is attached. Hover for a title
  such as "Port 1: tilt sensor" (prefixed with the hub name when multiple hubs are connected).
- **Live & per-hub:** updated from each hub's own port attach/detach events
  (`onPortEvent(ev, h)` in [js/blocks/core.js](../js/blocks/core.js)) and reset per hub on
  disconnect (`clearSensors(h)`). Disconnecting one hub leaves the others untouched.
  Duplicate attach events (the hub sometimes sends one twice) are harmless.
- **Visibility:** the rows are hidden by CSS unless the hub widget is in its connected
  (`.on`) state.
- **Multi-hub layout (max 3 hubs):** `#hub` and `#hubports` are wrapped in `#hubbox`
  (a top-right flex column), so the stacked port rows always sit cleanly beneath the blue
  hub pill as it grows from 1 to 3 hub names. When 2–3 hubs are connected, each hub name
  and its matching `.hubrow` carry the same coloured slot badge (`1` blue, `2` orange,
  `3` purple).
- **Compact sizing:** `.ptile` is `64×52px` (shrinking to `54×44px` under `@media (max-height:760px)`),
  down from `96×78px`, so 3 connected hubs fit neatly on the default view. Under
  `@media (max-height:660px)`, the `+`/`-` zoom rail anchors lower above the Stop button so
  3 rows never overlap it.
- **Flex centering:** `.ptile` uses flexbox centering (`display:flex;align-items:center;justify-content:center`)
  and `.ptile img` sets `min-width:0;min-height:0` alongside `max-width:90%;max-height:90%` so
  nearly square sprites (`MotorPowerBlock`, `182×179`) scale to fit the tile height without
  clipping.
- **Scope:** only ports 1 and 2 (the external ports). Hub-internal port broadcasts on ports
  3–6 (`20` voltage, `21` current, `22` piezo, `23` RGB light) are logged as internal devices
  and never added to `io.motors` or `io.portDevices`. Recognised external types are the same
  three as the rest of the app (`DEV_MOTOR`, `DEV_TILT`, `DEV_DISTANCE`); add a new type to
  `PORT_KINDS`/`PORT_SPRITES`.

## Testing

`test/port-tiles.test.js` feeds packets copied from a real hub's debug log, and
`test/multi-hub.test.js` covers 1–3 hub stacking, per-hub isolation, and compact tile CSS.
Icon appearance, real multi-hub attach/detach, and visual fit on target screen heights still
need verification on hardware.

## Hub details live under Diagnostics (2026-10-13)

The text block listing Tilt / Distance / Motor / Microphone and the tilt/distance
condition chips (`#ports`) is part of the "Diagnostics (development only)" section in the
Choose Smarthub panel. When multiple hubs are connected, each hub gets its own `.phub`
subsection with its slot badge. The section is closed by default; click its header to show
the hub details and the log. The panel is only as tall as its content, so a closed
Diagnostics leaves no blank area below it.
