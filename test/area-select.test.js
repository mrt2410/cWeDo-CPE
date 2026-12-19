const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers.js");

const PROBE =
  "window.__sel = { stacks: () => stacks, setStacks: (v) => { stacks = v; }," +
  " mkItem, render, scale, S, BH, ARCH_TOP, CAV_L, runners };";

async function setup() {
  const dom = await loadApp({ probe: PROBE });
  const { window } = dom;
  const { document } = window;
  document.documentElement.style.setProperty("--cu", 118);
  document.documentElement.style.setProperty("--pu", 92);
  const rect = { left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700 };
  document.getElementById("stage").getBoundingClientRect = () => rect;
  document.getElementById("work").getBoundingClientRect = () => rect;
  return { dom, window, document, api: window.__sel };
}

function marqueeDrag(window, from, to, pointerType = "mouse") {
  const stage = window.document.getElementById("stage");
  stage.dispatchEvent(new window.PointerEvent("pointerdown", {
    bubbles: true, cancelable: true, button: 0, pointerId: 1,
    clientX: from.x, clientY: from.y, pointerType,
  }));
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  window.dispatchEvent(new window.PointerEvent("pointermove", {
    bubbles: true, cancelable: true, pointerId: 1,
    clientX: mid.x, clientY: mid.y, pointerType,
  }));
  window.dispatchEvent(new window.PointerEvent("pointermove", {
    bubbles: true, cancelable: true, pointerId: 1,
    clientX: to.x, clientY: to.y, pointerType,
  }));
  const selboxDuring = window.document.getElementById("selbox").style.display;
  const panningDuring = stage.classList.contains("panning");
  window.dispatchEvent(new window.PointerEvent("pointerup", {
    bubbles: true, cancelable: true, pointerId: 1,
    clientX: to.x, clientY: to.y, pointerType,
  }));
  return { selboxDuring, panningDuring };
}

function tap(window, pt, pointerType = "mouse") {
  const stage = window.document.getElementById("stage");
  stage.dispatchEvent(new window.PointerEvent("pointerdown", {
    bubbles: true, cancelable: true, button: 0, pointerId: 2,
    clientX: pt.x, clientY: pt.y, pointerType,
  }));
  window.dispatchEvent(new window.PointerEvent("pointerup", {
    bubbles: true, cancelable: true, pointerId: 2,
    clientX: pt.x, clientY: pt.y, pointerType,
  }));
}

test("rail has icon-only select button and floating icon-only duplicate/delete bar", async (t) => {
  const { dom, document } = await setup();
  t.after(() => dom.window.close());

  const rail = document.getElementById("rail");
  const zin = document.getElementById("zin");
  const zout = document.getElementById("zout");
  const selbtn = document.getElementById("selbtn");
  assert.ok(rail && zin && zout && selbtn);
  assert.ok(rail.contains(zin) && rail.contains(zout) && rail.contains(selbtn));
  assert.equal(selbtn.getAttribute("aria-pressed"), "false");
  assert.ok(selbtn.querySelector("svg"));
  assert.equal(selbtn.textContent.trim(), "");

  const selbar = document.getElementById("selbar");
  const seldup = document.getElementById("seldup");
  const seldel = document.getElementById("seldel");
  assert.ok(selbar && seldup && seldel);
  assert.ok(selbar.contains(seldup) && selbar.contains(seldel));
  assert.equal(selbar.classList.contains("open"), false);
  for (const btn of [seldup, seldel]) {
    assert.ok(btn.querySelector("svg"));
    assert.equal(btn.textContent.trim(), "");
    assert.ok((btn.getAttribute("aria-label") || "").length > 0);
  }
});

test("clicking select toggles mode, and clicking again or Escape cancels and clears selection", async (t) => {
  const { dom, window, document, api } = await setup();
  t.after(() => dom.window.close());

  const s = api.scale();
  const st1 = { id: 1, x: 50, y: 100, items: [api.mkItem("StartBlock"), api.mkItem("MotorOffBlock")] };
  api.setStacks([st1]);
  api.render();

  const selbtn = document.getElementById("selbtn");
  const stage = document.getElementById("stage");
  const selbar = document.getElementById("selbar");

  selbtn.click();
  assert.ok(selbtn.classList.contains("active"));
  assert.equal(selbtn.getAttribute("aria-pressed"), "true");
  assert.ok(stage.classList.contains("selecting"));

  // select st1
  marqueeDrag(window, { x: 40 * s, y: 80 * s }, { x: 260 * s, y: (100 + api.BH + 20) * s });
  assert.ok(document.querySelectorAll("#sheet .blk.selected").length > 0);
  assert.ok(selbar.classList.contains("open"));

  // toggle off via button
  selbtn.click();
  assert.equal(selbtn.classList.contains("active"), false);
  assert.equal(selbtn.getAttribute("aria-pressed"), "false");
  assert.equal(stage.classList.contains("selecting"), false);
  assert.equal(document.querySelectorAll("#sheet .blk.selected").length, 0);
  assert.equal(selbar.classList.contains("open"), false);

  // re-enter, select again, cancel via Escape
  selbtn.click();
  marqueeDrag(window, { x: 40 * s, y: 80 * s }, { x: 260 * s, y: (100 + api.BH + 20) * s });
  assert.ok(selbar.classList.contains("open"));
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(selbtn.classList.contains("active"), false);
  assert.equal(stage.classList.contains("selecting"), false);
  assert.equal(document.querySelectorAll("#sheet .blk.selected").length, 0);
  assert.equal(selbar.classList.contains("open"), false);
});

test("mouse and touch marquee drag select only overlapping stack including socketed inputs", async (t) => {
  const { dom, window, document, api } = await setup();
  t.after(() => dom.window.close());

  const s = api.scale();
  const st1 = { id: 1, x: 50, y: 80, items: [api.mkItem("StartBlock"), api.mkItem("MotorPowerBlock")] };
  const st2 = { id: 2, x: 50, y: 450, items: [api.mkItem("StartBlock"), api.mkItem("MotorOffBlock")] };
  api.setStacks([st1, st2]);
  api.render();

  const selbtn = document.getElementById("selbtn");
  const selbox = document.getElementById("selbox");
  const selbar = document.getElementById("selbar");

  for (const pointerType of ["mouse", "touch"]) {
    if (!selbtn.classList.contains("active")) selbtn.click();
    const { selboxDuring, panningDuring } = marqueeDrag(
      window,
      { x: 40 * s, y: 60 * s },
      { x: (50 + api.S.StartBlock.w + api.S.MotorPowerBlock.w + 20) * s, y: (80 + api.BH + 20) * s },
      pointerType
    );
    assert.equal(selboxDuring, "block", `${pointerType}: marquee box should be visible while dragging`);
    assert.equal(panningDuring, false, `${pointerType}: stage must not pan while selecting`);
    assert.equal(selbox.style.display, "none", `${pointerType}: marquee box should hide on pointerup`);
    assert.ok(selbar.classList.contains("open"), `${pointerType}: action bar should open`);

    const selected = [...document.querySelectorAll("#sheet .blk.selected")];
    // StartBlock + MotorPowerBlock + MotorPowerBlock's attached NumberInput
    assert.equal(selected.length, 3, `${pointerType}: expected 3 selected .blk elements`);
    for (const el of selected) {
      assert.equal(el.__ref.stack, st1, `${pointerType}: only stack 1 elements should be selected`);
    }
    selbtn.click();
  }
});

test("delete removes partial sub-chain, removes empty stack & stops runner, and clears hub when StartBlock deleted", async (t) => {
  const { dom, window, document, api } = await setup();
  t.after(() => dom.window.close());

  const s = api.scale();
  const start = api.mkItem("StartBlock");
  const mid = api.mkItem("MotorOnForBlock");
  const end = api.mkItem("MotorOffBlock");
  const st = { id: 10, x: 50, y: 100, items: [start, mid, end] };
  api.setStacks([st]);
  api.render();

  const selbtn = document.getElementById("selbtn");
  const selbar = document.getElementById("selbar");
  const seldel = document.getElementById("seldel");

  // 1) Delete only middle block
  const midX0 = (50 + api.S.StartBlock.w) * s;
  const midX1 = midX0 + api.S.MotorOnForBlock.w * s;
  selbtn.click();
  marqueeDrag(window, { x: midX0 + 10 * s, y: 110 * s }, { x: midX1 - 10 * s, y: (100 + 80) * s });
  seldel.click();

  assert.equal(api.stacks().length, 1);
  assert.deepEqual([...api.stacks()[0].items.map((i) => i.key)], ["StartBlock", "MotorOffBlock"]);
  assert.equal(selbtn.classList.contains("active"), false);
  assert.equal(selbar.classList.contains("open"), false);

  // 2) Delete StartBlock from stack with hub: 2 -> clears st.hub
  const stHub = { id: 11, x: 50, y: 100, hub: 2, items: [api.mkItem("StartBlock"), api.mkItem("MotorOffBlock")] };
  api.setStacks([stHub]);
  api.render();
  selbtn.click();
  marqueeDrag(window, { x: 60 * s, y: 110 * s }, { x: (50 + api.S.StartBlock.w - 10) * s, y: 180 * s });
  seldel.click();
  assert.equal(api.stacks().length, 1);
  assert.deepEqual([...api.stacks()[0].items.map((i) => i.key)], ["MotorOffBlock"]);
  assert.equal(api.stacks()[0].hub, undefined);

  // 3) Delete entire stack while a runner is active -> runner stops & stack removed
  const stRun = { id: 12, x: 50, y: 100, items: [api.mkItem("StartBlock"), api.mkItem("MotorOffBlock")] };
  const fakeRunner = { stop: false, cancels: new Set(), hubSlot: 1 };
  api.runners.set(stRun.id, fakeRunner);
  api.setStacks([stRun]);
  api.render();
  selbtn.click();
  marqueeDrag(window, { x: 40 * s, y: 80 * s }, { x: 600 * s, y: 300 * s });
  seldel.click();
  assert.equal(api.stacks().length, 0);
  assert.equal(fakeRunner.stop, true);
});

test("duplicate deep-clones whole stack (preserving hub) and partial sub-chain", async (t) => {
  const { dom, window, document, api } = await setup();
  t.after(() => dom.window.close());

  const s = api.scale();
  const light = api.mkItem("LightBlock");
  light.customRGB = { r: 10, g: 20, b: 30 };
  const st = { id: 20, x: 50, y: 100, hub: 2, items: [api.mkItem("StartBlock"), light] };
  api.setStacks([st]);
  api.render();

  const selbtn = document.getElementById("selbtn");
  const seldup = document.getElementById("seldup");

  selbtn.click();
  marqueeDrag(window, { x: 40 * s, y: 80 * s }, { x: 700 * s, y: 300 * s });
  seldup.click();

  assert.equal(api.stacks().length, 2);
  const [orig, copy] = api.stacks();
  assert.notEqual(copy.id, orig.id);
  assert.ok(copy.y > orig.y, "duplicate should be offset below original");
  assert.equal(copy.hub, 2, "whole stack duplicate should preserve hub");
  assert.equal(selbtn.classList.contains("active"), false);

  copy.items[1].customRGB.r = 255;
  copy.items[1].inputValue = "9";
  assert.equal(orig.items[1].customRGB.r, 10);
  assert.equal(orig.items[1].inputValue, "1");

  // Partial sub-chain duplicate: select middle 2 blocks of 4
  const st4 = {
    id: 21, x: 50, y: 100, hub: 2,
    items: [
      api.mkItem("StartBlock"),
      api.mkItem("MotorPowerBlock"),
      api.mkItem("MotorOnForBlock"),
      api.mkItem("MotorOffBlock"),
    ],
  };
  api.setStacks([st4]);
  api.render();

  const x1 = (50 + api.S.StartBlock.w + 10) * s;
  const x2 = (50 + api.S.StartBlock.w + api.S.MotorPowerBlock.w + api.S.MotorOnForBlock.w - 10) * s;
  selbtn.click();
  marqueeDrag(window, { x: x1, y: 110 * s }, { x: x2, y: 180 * s });
  seldup.click();

  assert.equal(api.stacks().length, 2);
  assert.equal(api.stacks()[0].items.length, 4);
  assert.deepEqual([...api.stacks()[1].items.map((i) => i.key)], ["MotorPowerBlock", "MotorOnForBlock"]);
  assert.equal(api.stacks()[1].hub, undefined, "partial non-start duplicate should not carry hub");
});

test("repeat arch cavity selects child only; arch top bar selects whole repeat with children", async (t) => {
  const { dom, window, document, api } = await setup();
  t.after(() => dom.window.close());

  const s = api.scale();
  const c1 = api.mkItem("MotorThisWayBlock");
  const c2 = api.mkItem("MotorOffBlock");
  const rep = api.mkItem("RepeatBlock");
  rep.children = [c1, c2];
  const st = { id: 30, x: 80, y: 150, items: [rep] };
  api.setStacks([st]);
  api.render();

  const selbtn = document.getElementById("selbtn");
  const seldup = document.getElementById("seldup");
  const seldel = document.getElementById("seldel");

  // 1) Marquee strictly inside Repeat cavity over first child only
  const c1x0 = (80 + api.CAV_L + 10) * s;
  const c1x1 = (80 + api.CAV_L + api.S.MotorThisWayBlock.w - 10) * s;
  selbtn.click();
  marqueeDrag(window, { x: c1x0, y: (150 + 20) * s }, { x: c1x1, y: (150 + api.BH - 20) * s });

  const selEls1 = [...document.querySelectorAll("#sheet .blk.selected")];
  assert.equal(selEls1.length, 1);
  assert.equal(selEls1[0].__ref.arr, rep.children);
  assert.equal(selEls1[0].__ref.index, 0);

  // Duplicate child creates a 1-item stack
  seldup.click();
  assert.equal(api.stacks().length, 2);
  assert.deepEqual([...api.stacks()[1].items.map((i) => i.key)], ["MotorThisWayBlock"]);

  // Select child again and delete -> removes only that child from repeat.children
  api.setStacks([st]);
  api.render();
  selbtn.click();
  marqueeDrag(window, { x: c1x0, y: (150 + 20) * s }, { x: c1x1, y: (150 + api.BH - 20) * s });
  seldel.click();
  assert.deepEqual([...rep.children.map((i) => i.key)], ["MotorOffBlock"]);

  // 2) Restore both children and drag across Repeat arch top bar
  rep.children = [api.mkItem("MotorThisWayBlock"), api.mkItem("MotorOffBlock")];
  api.setStacks([st]);
  api.render();

  selbtn.click();
  marqueeDrag(
    window,
    { x: (80 + 10) * s, y: (150 - api.ARCH_TOP + 5) * s },
    { x: (80 + 200) * s, y: (150 - 5) * s }
  );
  // Both arch and both children should visually be marked .selected
  const selEls2 = [...document.querySelectorAll("#sheet .blk.selected")];
  assert.equal(selEls2.length, 3);

  seldup.click();
  assert.equal(api.stacks().length, 2);
  assert.equal(api.stacks()[1].items.length, 1);
  assert.equal(api.stacks()[1].items[0].t, "r");
  assert.deepEqual([...api.stacks()[1].items[0].children.map((i) => i.key)], ["MotorThisWayBlock", "MotorOffBlock"]);
});

test("tap selects a block, Delete key removes it, and tapping blank canvas clears selection", async (t) => {
  const { dom, window, document, api } = await setup();
  t.after(() => dom.window.close());

  const s = api.scale();
  const st = { id: 40, x: 50, y: 100, items: [api.mkItem("StartBlock"), api.mkItem("MotorOffBlock")] };
  api.setStacks([st]);
  api.render();

  const selbtn = document.getElementById("selbtn");
  const selbar = document.getElementById("selbar");

  selbtn.click();
  // Tap on MotorOffBlock
  tap(window, { x: (50 + api.S.StartBlock.w + 30) * s, y: (100 + 60) * s });
  assert.equal(document.querySelectorAll("#sheet .blk.selected").length, 1);
  assert.ok(selbar.classList.contains("open"));

  // Tap blank canvas clears selection
  tap(window, { x: 800, y: 600 });
  assert.equal(document.querySelectorAll("#sheet .blk.selected").length, 0);
  assert.equal(selbar.classList.contains("open"), false);

  // Tap MotorOffBlock again and press Delete
  tap(window, { x: (50 + api.S.StartBlock.w + 30) * s, y: (100 + 60) * s });
  assert.ok(selbar.classList.contains("open"));
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
  assert.deepEqual([...api.stacks()[0].items.map((i) => i.key)], ["StartBlock"]);
  assert.equal(selbar.classList.contains("open"), false);
  assert.equal(selbtn.classList.contains("active"), false);
});
