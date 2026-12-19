const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

test("favicon.ico exists and contains 16x16 and 32x32 ICO images", () => {
  const icoPath = path.join(ROOT, "favicon.ico");
  assert.ok(fs.existsSync(icoPath), "favicon.ico should exist at repo root");

  const buf = fs.readFileSync(icoPath);
  assert.ok(buf.length >= 6, "ICO header must be at least 6 bytes");
  assert.equal(buf.readUInt16LE(0), 0, "ICO reserved header bytes must be 0");
  assert.equal(buf.readUInt16LE(2), 1, "ICO type must be 1 (icon)");

  const count = buf.readUInt16LE(4);
  assert.ok(count >= 2, `expected at least 2 images in ICO, got ${count}`);
  assert.ok(buf.length >= 6 + count * 16, "ICO buffer truncated before directory end");

  const sizes = [];
  for (let i = 0; i < count; i++) {
    const offset = 6 + i * 16;
    const width = buf[offset] || 256;
    const height = buf[offset + 1] || 256;
    sizes.push(`${width}x${height}`);
  }
  assert.ok(sizes.includes("16x16"), `expected 16x16 in ${sizes.join(", ")}`);
  assert.ok(sizes.includes("32x32"), `expected 32x32 in ${sizes.join(", ")}`);
});

test("index.html links to favicon.ico", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.match(html, /<link rel="icon" href="favicon\.ico" sizes="any">/);
});

test("recipes/index.html links to ../favicon.ico", () => {
  const html = fs.readFileSync(path.join(ROOT, "recipes", "index.html"), "utf8");
  assert.match(html, /<link rel="icon" href="\.\.\/favicon\.ico" sizes="any">/);
});

test("deploy-pages workflow copies favicon.ico into the published site", () => {
  const workflow = fs.readFileSync(
    path.join(ROOT, ".github", "workflows", "deploy-pages.yml"),
    "utf8"
  );
  assert.match(workflow, /cp favicon\.ico "\$site\/favicon\.ico"/);
});
