const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function getAppVersion() {
  const appJs = read("js/app.js");
  const match = appJs.match(/const APP_VERSION='(\d+\.\d+\.\d+)';/);
  assert.ok(match, "js/app.js should declare const APP_VERSION='x.y.z';");
  return match[1];
}

test("APP_VERSION is 1.2.0 and matching release notes exist", () => {
  const version = getAppVersion();
  assert.equal(version, "1.2.0");

  const notesPath = path.join(ROOT, "docs", "releases", `v${version}.md`);
  assert.ok(fs.existsSync(notesPath), `docs/releases/v${version}.md should exist`);
  const notes = fs.readFileSync(notesPath, "utf8").trim();
  assert.ok(notes.length > 0, `docs/releases/v${version}.md should not be empty`);
});

test("build-android.yml builds APK with recipe images and version stamping", () => {
  const wf = read(".github/workflows/build-android.yml");
  assert.match(wf, /\bworkflow_dispatch:/);
  assert.match(wf, /\bworkflow_call:/);
  assert.match(wf, /favicon\.ico/);
  assert.match(wf, /recipes\/\*\.jpg/);
  assert.match(wf, /versionCode/);
  assert.match(wf, /versionName/);
  assert.match(wf, /cwedo-cpe-debug\.apk/);
  assert.doesNotMatch(wf, /softprops\/action-gh-release/);
});

test("docker/build-android.sh copies recipe images and stamps Android version", () => {
  const script = read("docker/build-android.sh");
  assert.match(script, /recipes\/\*\.jpg/);
  assert.match(script, /versionCode/);
  assert.match(script, /versionName/);
});

test("build-standalone.yml and build-ios.yml are reusable and defer release publishing", () => {
  const standalone = read(".github/workflows/build-standalone.yml");
  assert.match(standalone, /\bworkflow_dispatch:/);
  assert.match(standalone, /\bworkflow_call:/);
  assert.doesNotMatch(standalone, /softprops\/action-gh-release/);

  const ios = read(".github/workflows/build-ios.yml");
  assert.match(ios, /\bworkflow_dispatch:/);
  assert.match(ios, /\bworkflow_call:/);
  assert.match(ios, /favicon\.ico/);
  assert.match(ios, /recipes\/\*\.jpg/);
  assert.doesNotMatch(ios, /softprops\/action-gh-release/);
});

test("release.yml runs tests, calls all 3 build workflows, and publishes all assets", () => {
  const wf = read(".github/workflows/release.yml");
  assert.match(wf, /tags:\s*\n\s*-\s*["']?v\*["']?/);
  assert.match(wf, /npm test/);
  assert.match(wf, /\.\/\.github\/workflows\/build-standalone\.yml/);
  assert.match(wf, /\.\/\.github\/workflows\/build-android\.yml/);
  assert.match(wf, /\.\/\.github\/workflows\/build-ios\.yml/);
  assert.match(wf, /docs\/releases\/\$\{GITHUB_REF_NAME\}\.md/);
  assert.match(wf, /softprops\/action-gh-release/);
  assert.match(wf, /cwedo-cpe-standalone\.html/);
  assert.match(wf, /cwedo-cpe-debug\.apk/);
  assert.match(wf, /cwedo-cpe-ios-simulator\.app\.zip/);
});
