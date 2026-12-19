const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers.js");
const { validateProgram } = require("./recipe-rules.js");

const HUB_SERVICE = "00001523-1212-efde-1523-785feabcd123";
const IO_SERVICE = "00004f0e-1212-efde-1523-785feabcd123";
const C_NAME = "00001524-1212-efde-1523-785feabcd123";
const C_BUTTON = "00001526-1212-efde-1523-785feabcd123";
const C_ATTACHED = "00001527-1212-efde-1523-785feabcd123";
const C_OFF = "0000152b-1212-efde-1523-785feabcd123";
const C_INPUT = "00001563-1212-efde-1523-785feabcd123";
const C_OUTPUT = "00001565-1212-efde-1523-785feabcd123";
const C_SENSOR = "00001560-1212-efde-1523-785feabcd123";

const TILT_PORT1 = [1, 1, 0, 34, 0, 0, 0, 16, 0, 0, 0, 16];
const MOTOR_PORT1 = [1, 1, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0];
const MOTOR_PORT2 = [2, 1, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0];
const MOTOR_DETACH2 = [2, 0];
const INTERNAL_CURRENT = [3, 1, 51, 21, 1, 0, 0, 0, 1, 0, 0, 0];
const INTERNAL_VOLTAGE = [4, 1, 52, 20, 1, 0, 0, 0, 1, 0, 0, 0];
const INTERNAL_PIEZO = [5, 1, 53, 22, 1, 0, 0, 0, 1, 0, 0, 0];
const INTERNAL_LED = [6, 1, 54, 23, 1, 0, 0, 0, 1, 0, 0, 0];

const PROBE =
  "window.__p2 = { hubs, stacks, runners, render, runStack, connectedHubs: () => connectedHubs(), " +
  "serializeProgram, applyProgram, S, INPUTS, SOCKETED, STARTS, canAccept };";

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
    removeEventListener(type, fn) {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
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
  const chars = {
    name: fakeChar(new TextEncoder().encode(name)),
    button: fakeChar([0]),
    attached: fakeChar([0]),
    off: fakeChar([0]),
    input: fakeChar([0]),
    output: fakeChar([0]),
    sensor: fakeChar([0, 0, 0, 0, 0, 0]),
    battery: fakeChar([90]),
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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("motor, LED, and piezo commands route to each stack's assigned hub slot", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;

  const d1 = fakeHubDevice("h1", "Hub One");
  const d2 = fakeHubDevice("h2", "Hub Two");
  await window.connect(d1);
  await window.connect(d2);

  const stackA = {
    id: 1,
    x: 40,
    y: 40,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "MotorPowerBlock", input: "NumberInput", inputValue: "5" },
      { t: "b", key: "MotorThatWayBlock" },
      { t: "b", key: "LightBlock", input: "NumberInput", inputValue: "3" },
      { t: "b", key: "PlayToneBlock", note: "A", octave: 4, input: "NumberInput", inputValue: "0.02" },
    ],
  };
  const stackB = {
    id: 2,
    x: 40,
    y: 260,
    hub: 2,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "MotorPowerBlock", input: "NumberInput", inputValue: "8" },
      { t: "b", key: "MotorThisWayBlock" },
      { t: "b", key: "LightBlock", input: "NumberInput", inputValue: "9" },
      { t: "b", key: "PlayToneBlock", note: "C", octave: 5, input: "NumberInput", inputValue: "0.02" },
    ],
  };

  await Promise.all([window.__p2.runStack(stackA), window.__p2.runStack(stackB)]);

  const h1 = window.__p2.hubs.get("h1");
  const h2 = window.__p2.hubs.get("h2");
  assert.equal(h1.io.motorState.power, 50);
  assert.equal(h1.io.motorState.dir, 1);
  assert.equal(h2.io.motorState.power, 80);
  assert.equal(h2.io.motorState.dir, -1);

  assert.ok(d1._chars.output.writes.some((w) => w[0] === 6 && w[3] === 3), "Hub 1 gets LED 3");
  assert.ok(!d1._chars.output.writes.some((w) => w[0] === 6 && w[3] === 9), "Hub 1 must not get LED 9");
  assert.ok(d2._chars.output.writes.some((w) => w[0] === 6 && w[3] === 9), "Hub 2 gets LED 9");
  assert.ok(!d2._chars.output.writes.some((w) => w[0] === 6 && w[3] === 3), "Hub 2 must not get LED 3");

  // Piezo A4=440Hz (0x01b8 -> [0xb8, 0x01]), C5=523Hz (0x020b -> [0x0b, 0x02])
  assert.ok(d1._chars.output.writes.some((w) => w[0] === 5 && w[1] === 2 && w[3] === 0xb8 && w[4] === 0x01));
  assert.ok(d2._chars.output.writes.some((w) => w[0] === 5 && w[1] === 2 && w[3] === 0x0b && w[4] === 0x02));
});

test("running a stack for disconnected Hub #2 never falls back to Hub #1", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;

  const d1 = fakeHubDevice("h1", "Hub One");
  await window.connect(d1);
  // Clear voltage/current inputFormat writes sent during connect().
  d1._chars.input.writes.length = 0;

  const stackB = {
    id: 2,
    x: 40,
    y: 40,
    hub: 2,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "LightBlock", input: "NumberInput", inputValue: "9" },
      { t: "b", key: "MotorOffBlock" },
    ],
  };

  await window.__p2.runStack(stackB);
  assert.equal(d1._chars.output.writes.length, 0, "Hub 1 must not receive commands meant for Hub 2");
  assert.equal(d1._chars.input.writes.length, 0, "Hub 1 must not receive LED mode writes meant for Hub 2");
});

test("sensor wait reads only from the stack's assigned hub slot", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;

  const d1 = fakeHubDevice("h1", "Hub One");
  const d2 = fakeHubDevice("h2", "Hub Two");
  await window.connect(d1);
  await window.connect(d2);

  d1._chars.attached._emit(TILT_PORT1);
  d2._chars.attached._emit(TILT_PORT1);

  const stackB = {
    id: 2,
    x: 40,
    y: 40,
    hub: 2,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "WaitForBlock", input: "TiltUp" },
    ],
  };

  const done = window.__p2.runStack(stackB);
  await wait(40);
  assert.equal(window.__p2.runners.has(2), true, "stackB waiting on Hub 2 TiltUp");

  // Trigger TiltUp on Hub 1: stackB must keep waiting.
  d1._chars.sensor._emit(tiltValueBuf(1, 3));
  await wait(80);
  assert.equal(window.__p2.runners.has(2), true, "Hub 1 tilt must not satisfy Hub 2 wait");

  // Trigger TiltUp on Hub 2: stackB finishes.
  d2._chars.sensor._emit(tiltValueBuf(1, 3));
  await done;
  assert.equal(window.__p2.runners.has(2), false, "Hub 2 tilt satisfies Hub 2 wait");
});

test("StartOnButtonPressBlock runs only stacks matching the pressed hub's slot", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;

  const d1 = fakeHubDevice("h1", "Hub One");
  const d2 = fakeHubDevice("h2", "Hub Two");
  await window.connect(d1);
  await window.connect(d2);

  const stackA = {
    id: 1,
    x: 40,
    y: 40,
    items: [
      { t: "b", key: "StartOnButtonPressBlock" },
      { t: "b", key: "WaitForBlock", input: "NumberInput", inputValue: "5" },
    ],
  };
  const stackB = {
    id: 2,
    x: 40,
    y: 260,
    hub: 2,
    items: [
      { t: "b", key: "StartOnButtonPressBlock" },
      { t: "b", key: "WaitForBlock", input: "NumberInput", inputValue: "5" },
    ],
  };
  window.__p2.stacks.push(stackA, stackB);

  d2._chars.button._emit([1]);
  await wait(20);
  assert.equal(window.__p2.runners.has(1), false, "Hub 2 button must not start Hub 1 stack");
  assert.equal(window.__p2.runners.has(2), true, "Hub 2 button starts Hub 2 stack");

  d1._chars.button._emit([1]);
  await wait(20);
  assert.equal(window.__p2.runners.has(1), true, "Hub 1 button starts Hub 1 stack");

  window.stopAll();
  await wait(20);
});

test("disconnecting Hub #2 halts only Hub #2's running stack", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;

  const d1 = fakeHubDevice("h1", "Hub One");
  const d2 = fakeHubDevice("h2", "Hub Two");
  await window.connect(d1);
  await window.connect(d2);

  const stackA = {
    id: 1,
    x: 40,
    y: 40,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "WaitForBlock", input: "NumberInput", inputValue: "5" },
    ],
  };
  const stackB = {
    id: 2,
    x: 40,
    y: 260,
    hub: 2,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "WaitForBlock", input: "NumberInput", inputValue: "5" },
    ],
  };
  window.__p2.stacks.push(stackA, stackB);
  window.__p2.runStack(stackA);
  window.__p2.runStack(stackB);
  await wait(20);
  assert.equal(window.__p2.runners.has(1), true);
  assert.equal(window.__p2.runners.has(2), true);

  await window.disconnect(window.__p2.hubs.get("h2"));
  await wait(20);
  assert.equal(window.__p2.runners.has(2), false, "Hub 2 stack halted on Hub 2 disconnect");
  assert.equal(window.__p2.runners.has(1), true, "Hub 1 stack keeps running");

  window.stopAll();
  await wait(20);
});

test("Start-block slot badge shows only with 2+ hubs or slot > 1, caps cycle to connected hubs, and persists", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;
  doc.documentElement.style.setProperty("--cu", 118);
  doc.documentElement.style.setProperty("--pu", 92);

  const stack = { id: 1, x: 40, y: 40, items: [{ t: "b", key: "StartBlock" }] };
  window.__p2.stacks.push(stack);
  window.__p2.render();

  assert.equal(doc.querySelector("#sheet .stackhub"), null, "hidden with 0 hubs and default slot 1");

  const d1 = fakeHubDevice("h1", "Hub One");
  const d2 = fakeHubDevice("h2", "Hub Two");
  const d3 = fakeHubDevice("h3", "Hub Three");
  await window.connect(d1);
  assert.equal(doc.querySelector("#sheet .stackhub"), null, "hidden with 1 hub and default slot 1");

  // With 2 hubs connected: cycles #1 -> #2 -> #1 (cannot pick #3).
  await window.connect(d2);
  let badge = doc.querySelector("#sheet .stackhub");
  assert.ok(badge, "shown when 2+ hubs are connected");
  assert.equal(badge.textContent, "#1");
  assert.equal(badge.dataset.slot, "1");

  badge.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal(stack.hub, 2);
  badge = doc.querySelector("#sheet .stackhub");
  assert.equal(badge.textContent, "#2");

  badge.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal("hub" in stack, false, "with 2 hubs, tapping #2 wraps back to #1");
  badge = doc.querySelector("#sheet .stackhub");
  assert.equal(badge.textContent, "#1");

  // With 3 hubs connected: cycles #1 -> #2 -> #3 -> #1.
  await window.connect(d3);
  badge = doc.querySelector("#sheet .stackhub");
  badge.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal(stack.hub, 2);
  badge = doc.querySelector("#sheet .stackhub");
  badge.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal(stack.hub, 3);
  badge = doc.querySelector("#sheet .stackhub");
  assert.equal(badge.textContent, "#3");

  // Dropping to 2 hubs while stack.hub === 3 wraps #3 -> #1 on tap.
  await window.disconnect(window.__p2.hubs.get("h3"));
  badge = doc.querySelector("#sheet .stackhub");
  assert.equal(badge.textContent, "#3");
  badge.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal("hub" in stack, false, "stale #3 wraps to #1 when only 2 hubs connected");

  // Set back to #2, disconnect Hub 2: badge stays visible and persists; tap resets to #1.
  badge = doc.querySelector("#sheet .stackhub");
  badge.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal(stack.hub, 2);
  await window.disconnect(window.__p2.hubs.get("h2"));
  badge = doc.querySelector("#sheet .stackhub");
  assert.ok(badge, "stays visible when stack is explicitly set to #2");
  assert.equal(badge.textContent, "#2");

  const saved = JSON.parse(window.__p2.serializeProgram());
  assert.equal(saved.stacks[0].hub, 2);

  badge.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal("hub" in stack, false, "with 1 hub, tapping #2 resets to #1");
  assert.equal(doc.querySelector("#sheet .stackhub"), null, "hidden again at slot 1 with 1 hub");
});

test("motor port badges show only when target hub has motors on both port 1 and port 2, and ignore internal ports 3-6", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;
  const doc = window.document;
  doc.documentElement.style.setProperty("--cu", 118);
  doc.documentElement.style.setProperty("--pu", 92);

  const d1 = fakeHubDevice("h1", "Hub One");
  const d2 = fakeHubDevice("h2", "Hub Two");
  await window.connect(d1);
  await window.connect(d2);

  const motorOnFor = { t: "b", key: "MotorOnForBlock", input: "NumberInput", inputValue: "1" };
  const stack1 = {
    id: 1,
    x: 40,
    y: 40,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "MotorPowerBlock", input: "NumberInput", inputValue: "5" },
      motorOnFor,
      { t: "b", key: "MotorOffBlock" },
    ],
  };
  const stack2 = {
    id: 2,
    x: 40,
    y: 260,
    hub: 2,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "MotorOffBlock" },
    ],
  };
  window.__p2.stacks.push(stack1, stack2);
  window.__p2.render();

  // Internal ports 3-6 must never count as external motors.
  d1._chars.attached._emit(INTERNAL_CURRENT);
  d1._chars.attached._emit(INTERNAL_VOLTAGE);
  d1._chars.attached._emit(INTERNAL_PIEZO);
  d1._chars.attached._emit(INTERNAL_LED);
  assert.deepEqual(Array.from(window.__p2.hubs.get("h1").io.motors), []);
  assert.equal(doc.querySelectorAll("#sheet .motorport").length, 0);

  // Single motor on Port 1: still hidden.
  d1._chars.attached._emit(MOTOR_PORT1);
  d2._chars.attached._emit(MOTOR_PORT2);
  assert.deepEqual(Array.from(window.__p2.hubs.get("h1").io.motors), [1]);
  assert.deepEqual(Array.from(window.__p2.hubs.get("h2").io.motors), [2]);
  assert.equal(doc.querySelectorAll("#sheet .motorport").length, 0, "hidden with 1 motor on either port");

  // Second motor on Hub 1 Port 2: badges appear ONLY on stack1's 3 motor blocks (not stack2).
  d1._chars.attached._emit(MOTOR_PORT2);
  let badges = [...doc.querySelectorAll("#sheet .motorport")];
  assert.equal(badges.length, 3, "badges shown on Hub 1 stack's 3 motor blocks only");
  assert.equal(badges[0].textContent, "1+2");

  // Cycle MotorOnForBlock: 1+2 -> P1 -> P2 -> 1+2.
  badges[1].dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal(motorOnFor.port, 1);
  assert.equal(doc.querySelectorAll("#sheet .motorport")[1].textContent, "P1");

  const saved = JSON.parse(window.__p2.serializeProgram());
  assert.equal(saved.stacks[0].items[2].port, 1);

  doc.querySelectorAll("#sheet .motorport")[1].dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal(motorOnFor.port, 2);
  assert.equal(doc.querySelectorAll("#sheet .motorport")[1].textContent, "P2");

  // Unplug Hub 1 Port 2: default badges hide, explicit port:2 badge stays visible; tapping resets it.
  d1._chars.attached._emit(MOTOR_DETACH2);
  badges = [...doc.querySelectorAll("#sheet .motorport")];
  assert.equal(badges.length, 1, "only explicit port badge stays visible after unplug");
  assert.equal(badges[0].textContent, "P2");
  badges[0].dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  assert.equal("port" in motorOnFor, false, "tapping stale port badge resets to default");
  assert.equal(doc.querySelectorAll("#sheet .motorport").length, 0);
});

test("motor blocks route power, direction, run, off, and brake to the chosen port (P1, P2, or both)", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const { window } = dom;

  const d1 = fakeHubDevice("h1", "Hub One");
  await window.connect(d1);
  d1._chars.attached._emit(MOTOR_PORT1);
  d1._chars.attached._emit(MOTOR_PORT2);

  // Set shared power=5 & dir=+1 (both), then run ONLY port 1.
  await window.__p2.runStack({
    id: 1,
    x: 40,
    y: 40,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "MotorPowerBlock", input: "NumberInput", inputValue: "5" },
      { t: "b", key: "MotorThatWayBlock" },
      { t: "b", key: "MotorOnForBlock", port: 1, input: "NumberInput", inputValue: "0.02" },
    ],
  });
  assert.ok(d1._chars.output.writes.some((w) => w[0] === 1 && w[3] > 0), "port 1 spun");
  assert.ok(d1._chars.output.writes.some((w) => w[0] === 1 && w[3] === 0), "port 1 stopped");
  assert.equal(d1._chars.output.writes.filter((w) => w[0] === 2).length, 0, "port 2 untouched");

  // Port 2 off/brake/on-for only address port 2.
  d1._chars.output.writes.length = 0;
  await window.__p2.runStack({
    id: 2,
    x: 40,
    y: 260,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "MotorPowerBlock", port: 2, input: "NumberInput", inputValue: "8" },
      { t: "b", key: "MotorThisWayBlock", port: 2 },
      { t: "b", key: "MotorOnForBlock", port: 2, input: "NumberInput", inputValue: "0.02" },
      { t: "b", key: "MotorBrakeBlock", port: 2 },
    ],
  });
  assert.equal(d1._chars.output.writes.filter((w) => w[0] === 1).length, 0, "port 1 untouched");
  assert.ok(d1._chars.output.writes.some((w) => w[0] === 2 && w[3] > 128), "port 2 spun reverse");
  assert.ok(d1._chars.output.writes.some((w) => w[0] === 2 && w[3] === 0), "port 2 stopped");
  assert.ok(d1._chars.output.writes.some((w) => w[0] === 2 && w[3] === 127), "port 2 braked");

  // Default (no port) still drives both ports.
  d1._chars.output.writes.length = 0;
  await window.__p2.runStack({
    id: 3,
    x: 40,
    y: 480,
    items: [
      { t: "b", key: "StartBlock" },
      { t: "b", key: "MotorOffBlock" },
    ],
  });
  assert.deepEqual(
    d1._chars.output.writes.map((w) => w[0]),
    [1, 2]
  );
});

test("validateProgram accepts optional motor port (1|2) and rejects invalid values", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const tables = dom.window.__p2;

  const prog = (item) => ({
    format: "wedo-cpe-program",
    version: 1,
    stacks: [{ id: 1, x: 40, y: 40, items: [{ t: "b", key: "StartBlock" }, item] }],
  });

  assert.deepEqual(validateProgram(prog({ t: "b", key: "MotorOffBlock", port: 1 }), tables), []);
  assert.deepEqual(validateProgram(prog({ t: "b", key: "MotorBrakeBlock", port: 2 }), tables), []);
  assert.ok(validateProgram(prog({ t: "b", key: "MotorOffBlock", port: 0 }), tables).length > 0);
  assert.ok(validateProgram(prog({ t: "b", key: "MotorOffBlock", port: 3 }), tables).length > 0);
  assert.ok(validateProgram(prog({ t: "b", key: "MotorOffBlock", port: "1" }), tables).length > 0);
  assert.ok(validateProgram(prog({ t: "b", key: "LightBlock", port: 1 }), tables).length > 0);
});

test("validateProgram accepts optional stack.hub (1|2|3) and rejects invalid values", async (t) => {
  const dom = await loadApp({ probe: PROBE });
  t.after(() => dom.window.close());
  const tables = dom.window.__p2;

  const base = (hub) => ({
    format: "wedo-cpe-program",
    version: 1,
    stacks: [
      Object.assign(
        { id: 1, x: 40, y: 40, items: [{ t: "b", key: "StartBlock" }] },
        hub === undefined ? {} : { hub }
      ),
    ],
  });

  assert.deepEqual(validateProgram(base(undefined), tables), []);
  assert.deepEqual(validateProgram(base(1), tables), []);
  assert.deepEqual(validateProgram(base(2), tables), []);
  assert.deepEqual(validateProgram(base(3), tables), []);
  assert.ok(validateProgram(base(0), tables).length > 0);
  assert.ok(validateProgram(base(4), tables).length > 0);
  assert.ok(validateProgram(base("2"), tables).length > 0);
});
