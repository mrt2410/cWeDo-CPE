const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadApp } = require("./helpers.js");

const HUB_SERVICE = "00001523-1212-efde-1523-785feabcd123";
const IO_SERVICE = "00004f0e-1212-efde-1523-785feabcd123";
const C_NAME = "00001524-1212-efde-1523-785feabcd123";
const C_BUTTON = "00001526-1212-efde-1523-785feabcd123";
const C_ATTACHED = "00001527-1212-efde-1523-785feabcd123";
const C_OFF = "0000152b-1212-efde-1523-785feabcd123";
const C_INPUT = "00001563-1212-efde-1523-785feabcd123";
const C_OUTPUT = "00001565-1212-efde-1523-785feabcd123";
const C_SENSOR = "00001560-1212-efde-1523-785feabcd123";

const MOTOR_PORT1 = [1, 1, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0];
const TILT_PORT1 = [1, 1, 0, 34, 0, 0, 0, 16, 0, 0, 0, 16];

const PROBE =
  "window.__mh = { hubs, connectedHubs: () => connectedHubs(), " +
  "loadRememberedHubs: () => loadRememberedHubs(), " +
  "hubSlot: (h) => hubSlot(h), " +
  "onPortEvent: (ev, h) => onPortEvent(ev, h), " +
  "onSensorValue: (ev, h) => onSensorValue(ev, h) };";

function fakeChar(initialBytes = [0]) {
  const listeners = [];
  const c = {
    properties: { writeWithoutResponse: true },
    writes: [],
    async readValue() {
      return new DataView(new Uint8Array(initialBytes).buffer);
    },
    async writeValue(bytes) {
      c.writes.push([...new Uint8Array(bytes)]);
    },
    async writeValueWithResponse(bytes) {
      c.writes.push([...new Uint8Array(bytes)]);
    },
    async writeValueWithoutResponse(bytes) {
      c.writes.push([...new Uint8Array(bytes)]);
    },
    async startNotifications() {
      return c;
    },
    addEventListener(type, fn) {
      if (type === "characteristicvaluechanged") listeners.push(fn);
    },
    _emit(bytesOrBuf) {
      const dv =
        bytesOrBuf instanceof ArrayBuffer
          ? new DataView(bytesOrBuf)
          : new DataView(new Uint8Array(bytesOrBuf).buffer);
      listeners.forEach((fn) => fn({ target: { value: dv } }));
    },
  };
  return c;
}

function fakeHubDevice(id, name) {
  const nameBytes = new TextEncoder().encode(name);
  const chars = {
    name: fakeChar(nameBytes),
    button: fakeChar([0]),
    attached: fakeChar([0]),
    off: fakeChar([0]),
    input: fakeChar([0]),
    output: fakeChar([0]),
    sensor: fakeChar([0, 0, 0, 0, 0, 0]),
    battery: fakeChar([85]),
  };
  const services = {
    [HUB_SERVICE]: {
      [C_NAME]: chars.name,
      [C_BUTTON]: chars.button,
      [C_ATTACHED]: chars.attached,
      [C_OFF]: chars.off,
    },
    [IO_SERVICE]: {
      [C_INPUT]: chars.input,
      [C_OUTPUT]: chars.output,
      [C_SENSOR]: chars.sensor,
    },
    battery_service: {
      battery_level: chars.battery,
    },
  };
  const disconnectListeners = [];
  const dev = {
    id,
    name,
    _chars: chars,
    addEventListener(type, fn) {
      if (type === "gattserverdisconnected") disconnectListeners.push(fn);
    },
    gatt: {
      connected: false,
      async connect() {
        dev.gatt.connected = true;
        return {
          async getPrimaryService(uuid) {
            const svc = services[uuid];
            if (!svc) throw new Error("missing service " + uuid);
            return {
              async getCharacteristic(cu) {
                const c = svc[cu];
                if (!c) throw new Error("missing char " + cu);
                return c;
              },
            };
          },
        };
      },
      disconnect() {
        dev.gatt.connected = false;
        disconnectListeners.forEach((fn) => fn());
      },
    },
  };
  return dev;
}

function tiltValueBuf(port, dir) {
  const buf = new ArrayBuffer(6);
  const dv = new DataView(buf);
  dv.setUint8(0, 0);
  dv.setUint8(1, port);
  dv.setFloat32(2, dir, true);
  return buf;
}

test("allows connecting up to 3 Smarthubs and blocks the 4th", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;

  const d1 = fakeHubDevice("h1", "cWeDo CPE #1");
  const d2 = fakeHubDevice("h2", "cWeDo CPE #2");
  const d3 = fakeHubDevice("h3", "cWeDo CPE #3");
  const d4 = fakeHubDevice("h4", "cWeDo CPE #4");

  await window.connect(d1);
  assert.equal(window.__mh.connectedHubs().length, 1);
  assert.equal(doc.getElementById("refresh").disabled, false, "refresh stays enabled with 1 hub");

  await window.connect(d2);
  assert.equal(window.__mh.connectedHubs().length, 2);
  assert.equal(doc.getElementById("refresh").disabled, false, "refresh stays enabled with 2 hubs");

  // Seed a disconnected 4th hub while only 2 are connected: should not be blocked yet.
  window.__mh.hubs.set("h4", { device: d4, name: d4.name, connected: false, pressed: false });
  window.renderHubs();
  const row4Before = [...doc.querySelectorAll("#list .row")].find((r) => r.textContent.includes("#4"));
  assert.equal(row4Before.classList.contains("blocked"), false, "4th hub selectable before reaching limit");

  await window.connect(d3);
  assert.equal(window.__mh.connectedHubs().length, 3);
  assert.equal(doc.getElementById("refresh").disabled, true, "refresh disabled at 3 hubs");
  assert.match(doc.getElementById("hint").textContent, /3/);

  const row4After = [...doc.querySelectorAll("#list .row")].find((r) => r.textContent.includes("#4"));
  assert.equal(row4After.classList.contains("blocked"), true, "4th hub blocked at max 3");

  await window.connect(d4);
  assert.equal(window.__mh.connectedHubs().length, 3, "4th hub must not connect");
  assert.equal(d4.gatt.connected, false);
});

test("top-right widget stacks up to 3 hub names and port rows in slot order", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;

  const d1 = fakeHubDevice("h1", "cWeDo CPE #1");
  const d2 = fakeHubDevice("h2", "cWeDo CPE #2");
  const d3 = fakeHubDevice("h3", "cWeDo CPE #3");

  await window.connect(d1);
  assert.equal(doc.getElementById("hub").classList.contains("on"), true);
  assert.equal(doc.querySelector("#hub .state").textContent, "cWeDo CPE #1");
  assert.equal(doc.querySelectorAll("#hubports .hubrow").length, 1);
  assert.ok(doc.querySelector('#hubports .hubrow[data-slot="1"] [data-port="1"]'));
  assert.ok(doc.querySelector('#hubports .hubrow[data-slot="1"] [data-port="2"]'));

  await window.connect(d2);
  let lines = [...doc.querySelectorAll("#hub .state .hubline")].map((el) => el.textContent);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /cWeDo CPE #1/);
  assert.match(lines[1], /cWeDo CPE #2/);
  assert.equal(doc.querySelectorAll("#hubports .hubrow").length, 2);
  assert.ok(doc.querySelector('#hubports .hubrow[data-slot="2"] [data-port="1"]'));
  assert.ok(doc.querySelector('#hubports .hubrow[data-slot="2"] [data-port="2"]'));

  await window.connect(d3);
  lines = [...doc.querySelectorAll("#hub .state .hubline")].map((el) => el.textContent);
  assert.equal(lines.length, 3);
  assert.match(lines[2], /cWeDo CPE #3/);
  assert.equal(doc.querySelectorAll("#hubports .hubrow").length, 3);
  assert.ok(doc.querySelector('#hubports .hubrow[data-slot="3"] [data-port="1"]'));
});

test("isolates ports, sensors, and disconnect LED reset per hub", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;

  const d1 = fakeHubDevice("h1", "Hub One");
  const d2 = fakeHubDevice("h2", "Hub Two");
  await window.connect(d1);
  await window.connect(d2);

  const h1 = window.__mh.hubs.get("h1");
  const h2 = window.__mh.hubs.get("h2");

  // Attach motor on Hub 1 port 1 and tilt sensor on Hub 2 port 1.
  d1._chars.attached._emit(MOTOR_PORT1);
  d2._chars.attached._emit(TILT_PORT1);

  assert.equal(doc.querySelector('#hubports .hubrow[data-slot="1"] [data-port="1"]').dataset.device, "motor");
  assert.equal(doc.querySelector('#hubports .hubrow[data-slot="2"] [data-port="1"]').dataset.device, "tilt");

  // Tilt value on Hub 2 must not touch Hub 1.
  d2._chars.sensor._emit(tiltValueBuf(1, 3));
  assert.equal(h2.io.tilt.dir, 3);
  assert.equal(h1.io.tilt.dir, 0);

  // Disconnect Hub 2: LED reset goes to Hub 2's output characteristic, Hub 1 stays intact.
  await window.disconnect(h2);
  assert.ok(d2._chars.output.writes.length > 0, "disconnect wrote LED reset to Hub 2");
  assert.equal(d1._chars.output.writes.length, 0, "disconnect must not write to Hub 1");
  assert.equal(h1.connected, true);
  assert.equal(doc.querySelector('#hubports .hubrow[data-slot="1"] [data-port="1"]').dataset.device, "motor");
  assert.equal(doc.querySelectorAll("#hubports .hubrow").length, 1);
  assert.equal(doc.getElementById("refresh").disabled, false);
});

test("swapping hub slots updates order, widget, port rows, panel, and localStorage", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;

  const d1 = fakeHubDevice("h1", "Alpha");
  const d2 = fakeHubDevice("h2", "Beta");
  await window.connect(d1);
  await window.connect(d2);

  let rows = [...doc.querySelectorAll("#list .row.connected")];
  assert.equal(rows.length, 2);
  assert.ok(rows[0].querySelector(".slotbadge"));
  assert.ok(rows[1].querySelector(".slotup"));

  // Move Beta (slot 2) up to slot 1.
  rows[1].querySelector(".slotup").click();

  const conns = window.__mh.connectedHubs();
  assert.deepEqual(
    Array.from(conns, (h) => h.device.id),
    ["h2", "h1"]
  );
  const lines = [...doc.querySelectorAll("#hub .state .hubline")].map((el) => el.textContent);
  assert.match(lines[0], /Beta/);
  assert.match(lines[1], /Alpha/);
  assert.equal(doc.querySelector('#hubports .hubrow[data-slot="1"]').dataset.hubId, "h2");
  assert.equal(doc.querySelector('#hubports .hubrow[data-slot="2"]').dataset.hubId, "h1");

  const savedList = JSON.parse(window.localStorage.getItem("wedo:lastHubs"));
  assert.deepEqual(
    savedList.map((x) => x.id),
    ["h2", "h1"]
  );
  assert.equal(JSON.parse(window.localStorage.getItem("wedo:lastHub")).id, "h2");
});

test("remembered hubs persist in list order, fall back to legacy key, and forget removes only target", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;

  // Legacy fallback when wedo:lastHubs is absent.
  window.localStorage.setItem("wedo:lastHub", JSON.stringify({ id: "legacy", name: "Legacy Hub" }));
  assert.deepEqual(JSON.parse(JSON.stringify(window.__mh.loadRememberedHubs())), [
    { id: "legacy", name: "Legacy Hub" },
  ]);

  // Connecting 2 hubs writes both to wedo:lastHubs and slot 1 to wedo:lastHub.
  window.localStorage.removeItem("wedo:lastHub");
  const d1 = fakeHubDevice("h1", "First");
  const d2 = fakeHubDevice("h2", "Second");
  await window.connect(d1);
  await window.connect(d2);

  assert.deepEqual(JSON.parse(window.localStorage.getItem("wedo:lastHubs")), [
    { id: "h1", name: "First" },
    { id: "h2", name: "Second" },
  ]);
  assert.deepEqual(JSON.parse(window.localStorage.getItem("wedo:lastHub")), {
    id: "h1",
    name: "First",
  });

  // Disconnect and forget h2: h1 stays remembered in both keys.
  const h2 = window.__mh.hubs.get("h2");
  await window.disconnect(h2);
  window.forgetHub(h2);

  assert.deepEqual(JSON.parse(window.localStorage.getItem("wedo:lastHubs")), [
    { id: "h1", name: "First" },
  ]);
  assert.deepEqual(JSON.parse(window.localStorage.getItem("wedo:lastHub")), {
    id: "h1",
    name: "First",
  });
});

test("HTML wraps #hub and #hubports in #hubbox and CSS uses compact port tiles", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "cWeDo CPE v1.0.html"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "css", "style.css"), "utf8");

  assert.match(html, /<div id="hubbox">[\s\S]*?<button id="hub">[\s\S]*?<div id="hubports"><\/div>[\s\S]*?<\/div>/);

  const tileRule = css.match(/\.ptile\{[^}]*\}/)[0];
  const w = Number(tileRule.match(/width:(\d+)px/)[1]);
  const h = Number(tileRule.match(/height:(\d+)px/)[1]);
  assert.ok(w < 96, "compact port tile width should be smaller than 96px, got " + w);
  assert.ok(h < 78, "compact port tile height should be smaller than 78px, got " + h);
  assert.equal(w, 64);
  assert.equal(h, 52);
  assert.match(tileRule, /display:flex/);
});

test("connected hubs can be reordered by drag-and-drop and dragging a button does not start drag", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;

  await window.connect(fakeHubDevice("h1", "One"));
  await window.connect(fakeHubDevice("h2", "Two"));
  await window.connect(fakeHubDevice("h3", "Three"));

  const rows = [...doc.querySelectorAll("#list .row.connected")];
  assert.equal(rows.length, 3);
  rows.forEach((r) => assert.ok(r.querySelector(".hdrag"), "connected row has drag handle"));

  const rects = [
    { top: 0, bottom: 60, height: 60, left: 0, right: 300, width: 300 },
    { top: 70, bottom: 130, height: 60, left: 0, right: 300, width: 300 },
    { top: 140, bottom: 200, height: 60, left: 0, right: 300, width: 300 },
  ];
  rows.forEach((r, i) => {
    r.getBoundingClientRect = () => rects[i];
  });

  // Dragging starting on a button inside the row must NOT start a row drag.
  const btn = rows[0].querySelector(".rename") || rows[0].querySelector(".slotdown");
  btn.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 30, pointerId: 1 }));
  window.dispatchEvent(new window.PointerEvent("pointermove", { bubbles: true, clientY: 170, pointerId: 1 }));
  assert.equal(rows[0].classList.contains("dragging"), false);
  window.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true, clientY: 170, pointerId: 1 }));
  assert.deepEqual(
    Array.from(window.__mh.connectedHubs(), (h) => h.device.id),
    ["h1", "h2", "h3"]
  );

  // Drag row 0 (One) down to row 2 (Three) -> [Two, Three, One].
  rows[0].dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 30, pointerId: 2 }));
  window.dispatchEvent(new window.PointerEvent("pointermove", { bubbles: true, clientY: 170, pointerId: 2 }));
  assert.equal(rows[0].classList.contains("dragging"), true);
  window.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true, clientY: 170, pointerId: 2 }));

  assert.deepEqual(
    Array.from(window.__mh.connectedHubs(), (h) => h.device.id),
    ["h2", "h3", "h1"]
  );
  const lines = [...doc.querySelectorAll("#hub .state .hubline")].map((el) => el.textContent);
  assert.match(lines[0], /Two/);
  assert.match(lines[1], /Three/);
  assert.match(lines[2], /One/);
  assert.equal(doc.querySelector('#hubports .hubrow[data-slot="1"]').dataset.hubId, "h2");
  assert.equal(doc.querySelector('#hubports .hubrow[data-slot="3"]').dataset.hubId, "h1");
  assert.deepEqual(
    JSON.parse(window.localStorage.getItem("wedo:lastHubs")).map((x) => x.id),
    ["h2", "h3", "h1"]
  );
});

test("refresh button switches to + add-hub button when 1+ hubs are connected", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;
  const btn = doc.getElementById("refresh");
  const hint = doc.getElementById("hint");

  assert.equal(btn.classList.contains("add"), false);
  assert.equal(btn.getAttribute("aria-label"), "Search again");

  await window.connect(fakeHubDevice("h1", "Hub 1"));
  assert.equal(btn.classList.contains("add"), true);
  assert.equal(btn.getAttribute("aria-label"), "Add another Smarthub");
  assert.equal(btn.disabled, false);
  assert.match(hint.textContent, /\+/);

  await window.connect(fakeHubDevice("h2", "Hub 2"));
  assert.equal(btn.classList.contains("add"), true);
  assert.equal(btn.disabled, false);
  assert.match(hint.textContent, /2 of 3/);

  await window.connect(fakeHubDevice("h3", "Hub 3"));
  assert.equal(btn.classList.contains("add"), true);
  assert.equal(btn.disabled, true);
  assert.match(hint.textContent, /3/);

  for (const h of [...window.__mh.connectedHubs()]) await window.disconnect(h);
  assert.equal(btn.classList.contains("add"), false);
  assert.equal(btn.getAttribute("aria-label"), "Search again");
  assert.equal(btn.disabled, false);
});

test("diagnostics log prefixes every hub including the first connected one", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;

  const d1 = fakeHubDevice("h2", "cWeDo CPE #2");
  const d2 = fakeHubDevice("h1", "cWeDo CPE #1");

  await window.connect(d1);
  d1._chars.attached._emit(MOTOR_PORT1);

  await window.connect(d2);
  d2._chars.attached._emit(TILT_PORT1);

  const diagText = doc.getElementById("diag").textContent;
  assert.match(diagText, /\[cWeDo CPE #2\] port event/);
  assert.match(diagText, /\[cWeDo CPE #2\] I\/O characteristics ready/);
  assert.match(diagText, /\[cWeDo CPE #1\] port event/);
  assert.match(diagText, /\[cWeDo CPE #1\] I\/O characteristics ready/);
});

test("hub panel rows use a compact brick icon and tighter gap so hub names fit", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "css", "style.css"), "utf8");
  const brickRule = css.match(/\.row \.hbrick\{[^}]*\}/)[0];
  const rowRule = css.match(/(?:^|\n)\s*\.row\{[^}]*\}/)[0];

  const bw = Number(brickRule.match(/width:(\d+)px/)[1]);
  const bh = Number(brickRule.match(/height:(\d+)px/)[1]);
  const gap = Number(rowRule.match(/gap:(\d+)px/)[1]);

  assert.ok(bw <= 44, "hbrick width should be <= 44px, got " + bw);
  assert.ok(bh <= 28, "hbrick height should be <= 28px, got " + bh);
  assert.ok(gap <= 10, "row gap should be <= 10px, got " + gap);
});
