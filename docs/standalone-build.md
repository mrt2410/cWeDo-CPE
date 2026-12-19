# Standalone single-file build

## What it does

Bundles the split app (`index.html` + `css/style.css` + every `js/`/`data/` script) back
into one self-contained HTML file with no external references — the CSS and every
`<script src>` get inlined in their original load order. The result works fully offline:
open it directly (`file://`), no web server or network access needed, and no other
files (`css/`, `js/`, `data/`) need to ship alongside it.

This doesn't change how the app is developed or shipped day-to-day — see
[architecture.md](architecture.md) for why the app is split into `css/`/`js/`/`data/`,
and [github-pages-deployment.md](github-pages-deployment.md) for the normal (split-file)
deploy. The standalone bundle is an alternate distribution format for people who want a
single portable file (e.g. to email, or run from a USB stick) instead of a hosted site.

## Building it

```
npm run build:standalone
```

Writes `release/cwedo-cpe-standalone.html` (gitignored, same as the Android `.apk` build
output). The script (`scripts/build-standalone.js`) is a small, dependency-free Node
script: it reads `index.html`, inlines `<link rel="icon">` as a base64
`data:image/x-icon` URI, replaces the `<link rel="stylesheet">` with an inlined
`<style>` block and each `<script src="...">` with an inlined `<script>` block containing
that file's contents, and leaves everything else untouched. It follows the same
`index.html` → `cWeDo CPE v1.0.html` symlink the split site uses, so there's one source
of truth for the markup.

It also embeds the Open > Recipe picker's pictures: `data/recipes.js` points at
`recipes/<id>-board.jpg` (an 800 px JPEG of the whiteboard) and `recipes/<id>-model.jpg` (the real
model, when there is one), and the build swaps each of those paths for a base64 data URI, so the
single file needs no `recipes/` folder next to it. Cost: the file grows from about 5.1 MB to
about 7.6 MB. (The full-size PNGs are only used by the web recipes page and are not embedded.)

Order matters and is preserved: the app has no bundler and no `import`/`export`, so
later scripts (e.g. `js/app.js`) rely on earlier ones (e.g. `js/blocks/core.js`) having
already run and populated globals — see architecture.md.

## CI

[`.github/workflows/build-standalone.yml`](../.github/workflows/build-standalone.yml)
runs the same build and uploads `cwedo-cpe-standalone.html` as a workflow artifact:

- On a `vX.Y.Z` tag push, [`.github/workflows/release.yml`](../.github/workflows/release.yml)
  runs tests plus all three build workflows (`build-standalone.yml`,
  `build-android.yml`, `build-ios.yml`) in parallel and creates the GitHub Release
  atomically with all three assets and release notes from `docs/releases/<tag>.md`
  (falling back to GitHub's generated notes when no file exists).
- On manual `workflow_dispatch` runs, `build-standalone.yml` uploads the file as a
  downloadable workflow artifact for testing without cutting a release.

## Testing / verification

`test/build-standalone.test.js` covers the bundling logic itself (stylesheet and every
script inlined, original load order preserved, rest of the markup untouched) via
`npm test`. It doesn't load the bundle in a real browser — that was verified manually
for this change (served the built file over `http://localhost` and confirmed it renders
and runs identically to the split app, no console errors). `file://` behavior — the
actual offline case this format exists for — still needs occasional manual spot-checks,
since headless test tooling here can't drive a `file://` page directly.
