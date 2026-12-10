# Standalone (offline / `file://`) build

This document describes the `STANDALONE=true` build target for Math Monster.

## Why this target exists

Math Monster ships in two ways:

1. **CDN target** (default `npm run build` → `build/`) — the existing web build, hosted from `https://…` and free to use Statsig, Google Tag Manager, Sentry, etc.
2. **Standalone target** (`npm run build:standalone` → `build-standalone/`) — packed into a ZIP, shipped inside an APK/IPA, extracted on first launch, and served from `file://` inside a React Native `WebView` by the **Curious Reader** container app. There is no backend reachable from the device.

The container has a defensive in-page network shim (`CR-NetGuard`) that intercepts `fetch` / `XMLHttpRequest` / `script.src` and blocks any request to a non-`file://` origin. We want NetGuard to remain a backstop only — the standalone bundle must not fire those requests in the first place.

## What the standalone build excludes

| Concern | CDN build | Standalone build |
|---|---|---|
| Statsig (`featureassets.org`, `prodregistryv2.org`, `statsigapi.net`) via `@curiouslearning/features` | Initialized | Replaced with no-op stub |
| Statsig via `@curiouslearning/analytics` `StatsigStrategy` | Initialized | Skipped (entire `@curiouslearning/analytics` path bypassed) |
| Firebase dynamic webConfig fetch (`firebase.googleapis.com/v1alpha/projects/-/apps/.../webConfig`) | Triggered by `@curiouslearning/analytics`'s `FirebaseStrategy`, *and* statically present in `firebase/analytics`'s own source as a fallback URL | Avoided — `firebase/app` and `firebase/analytics` are not bundled at all in standalone (see *Trade-off* below) |
| Google Tag Manager (`googletagmanager.com/gtag/js`) | Dynamically injected by `getAnalytics(app)` | Avoided — `getAnalytics()` is never called in standalone (see *Trade-off* below) |
| Sentry transport (`sentry.io`) | `Sentry.init()` is not currently called, but the SDK is bundled | SDK replaced with `{ init: noop, captureException: noop }` — entire `@sentry/browser` removed by tree-shaking |
| Facebook Pixel (`connect.facebook.net/en_US/fbevents.js`) | Loaded from `index.html` | Removed via `index.standalone.html` |
| Workbox CDN script (`storage.googleapis.com/workbox-cdn/...`) | Loaded from `index.html` | Removed via `index.standalone.html` |
| Service worker registration | Active | `registerWorkbox()` returns early on `file://` |

### Trade-off — Firebase Analytics is fully dropped from standalone

The `firebase/analytics` SDK ships the dynamic-config endpoint URL (the one that returns the measurementId for an app when it isn't passed inline) as a **string literal** in its source. Even though we would pass the `measurementId` statically — making the runtime call dead code — the URL string still appears in the minified bundle and trips the standalone verification grep below. There is no public Firebase option to strip it.

To meet the strict "zero hits in the grep" requirement, the standalone build does **not** bundle `firebase/app` or `firebase/analytics` at all. `BaseAnalyticsIntegration.initialize()`, `trackCustomEvent()`, and `sessionEnd()` become silent no-ops in standalone mode. This means:

- **No analytics events fire from the standalone build, even if the device happens to have a network**. The container is offline-first by design, so this has no observable effect in production. If the container team later needs analytics from the standalone build, the recommended approach is a tiny direct POST to GA4's Measurement Protocol endpoint (a few dozen lines, no SDK), wired behind a new flag.
- **The `gtag.js` `<script>` injection is also gone**, because that injection is performed by `getAnalytics()` and `getAnalytics()` is no longer called. No NetGuard `gtag/js` block per session.

In short: the standalone bundle is **fully analytics-quiet** — no `firebase/analytics`, no Statsig, no Sentry, no GTM, no webConfig fetch.

## How to build

From the project root:

```bash
rm -rf node_modules package-lock.json
npm install
npm run dist:standalone
```

That single command runs the full chain:

1. `npm run build:standalone` — produces `build-standalone/` (Webpack with `STANDALONE=true`).
2. `node scripts/rewrite-lang-json.js build-standalone` — strips the CDN origin from every `build-standalone/lang/{code}/ftm_{code}.json` so audio paths resolve from `file://`.
3. `node scripts/bundle-standalone-split.js build-standalone` — writes the container-ready ZIPs to `dist/`:
   - `dist/mathmonster-core.zip` — engine (no language assets).
   - `dist/mathmonster-lang-{code}.zip` — one per language under `build-standalone/lang/`.

If you only need the unbundled webpack output (no ZIPs), run `npm run build:standalone` on its own. If you have a fresh `build-standalone/` already and just want to repackage it, run `npm run bundle:standalone`.

Both helper scripts also accept the build directory positionally or via `BUILD_DIR=...` for ad-hoc runs:

```bash
node scripts/bundle-standalone-split.js build-standalone
BUILD_DIR=build-standalone node scripts/rewrite-lang-json.js
```

The `cross-env STANDALONE=true` prefix is wired into the `build:standalone` script, so the command works on macOS, Linux, and Windows.

## Standalone container compatibility (`file://` loaders + Rive WASM)

Two browser quirks bite any build that runs from a `file://` URL inside an Android WebView (the offline React Native container, "Curious Reader"):

1. **`window.fetch()` rejects `file://` with `TypeError: Failed to fetch`.** `<img src=>`, `<audio src=>`, `<link rel=stylesheet>` and `XMLHttpRequest` all read the same URL fine — fetch is the only API that refuses. The Fetch spec is defined only over HTTP schemes, and the Android WebView enforces it strictly.
2. **`Cache.put()` rejects `file://` requests with `TypeError: Request scheme 'file' is unsupported`.** The Cache Storage API is defined only for HTTP(S).

To handle both, every same-origin asset loader in the game (fonts, audio, etc.) goes through one helper:

- **`src/utils/loadBinary.ts`** — XHR + `responseType='arraybuffer'` on `file://`, `fetch` + Cache Storage on HTTP(S). Picked at module load via `window.location.protocol`. The HTTP(S) branch falls back to plain fetch if the Cache API isn't available for any reason. Same-origin asset loaders that previously called `fetch(...)` directly have been migrated:
  - `mathMonster.ts` — `loadAndCacheFont` (passes the ArrayBuffer straight to `FontFace`, bypassing the CSS `url()` re-fetch path) and `preloadGameAudios` (now `Promise.allSettled`, never blocks the loading bar on a single bad audio).
  - `components/audio-player.ts` — `loadAndDecodeAudio`, `preloadGameAudio` (installs a 1-frame silent buffer if decode fails so playback code that assumes the entry exists never crashes), and the feedback-audio `playFetch` queue.

The remaining `fetch(` and `caches.` call sites in `src/` are intentional:

- `mathMonster.ts` — `registerWorkbox` (HTTP(S)-only, gated on `if (window.location.protocol === 'file:') return;`).
- `data/api-data.ts` — content-version probe to the CDN (network-only by design).
- `sw-src.js` — service worker (PWA target only; service workers don't run on `file://` at all).

### Rive WebAssembly fallback

`@rive-app/canvas` ships two WASM artefacts in `node_modules/@rive-app/canvas/`:

| File | Size | Used when |
| ---- | ---- | --------- |
| `rive.wasm` | ~1.25 MB | Modern Chrome / desktop browsers (SIMD + threads) |
| `rive_fallback.wasm` | ~0.5 MB | Older / restricted runtimes (plain WASM 1.0) |

On many Android WebView builds (Xiaomi MIUI, Huawei, older Samsung) the Rive runtime guesses the wrong variant and `WebAssembly.instantiate()` throws `LinkError: Import #0 "env" "abort"`. Rive's recovery path then tries to fetch `rive_fallback.wasm` from a hard-coded `cdn.jsdelivr.net` URL — blocked by CR-NetGuard in the offline container.

Two changes fix this:

1. **`webpack.config.js`** — `CopyWebpackPlugin` copies BOTH `rive.wasm` and `rive_fallback.wasm` from `node_modules/@rive-app/canvas/` into `assets/rive/` in every build (with `force: true` so they overwrite any stale copies under `public/assets/rive/`). Both files ship in both build targets; in CDN/PWA builds the optimised `rive.wasm` is still preferred.
2. **`src/constants/index.ts`** — `CACHED_RIVE_WASM` resolves at module-load time:
   ```ts
   export const CACHED_RIVE_WASM =
     (typeof window !== 'undefined'
       && !!window.location
       && window.location.protocol === 'file:')
       ? './assets/rive/rive_fallback.wasm'
       : './assets/rive/rive.wasm';
   ```
   Every `RuntimeLoader.setWasmUrl(CACHED_RIVE_WASM)` site (`progress-scene.ts`, `rive-component.ts`, `rive-monster-component.ts`) now picks the right variant automatically. The entry point `mathMonster.ts` also calls `RuntimeLoader.setWasmUrl('./assets/rive/rive_fallback.wasm')` directly when on `file://`, before any Rive instance is constructed — belt-and-braces in case a future code path imports `RuntimeLoader` before `@constants` resolves.

After `npm run dist:standalone`, verify both WASM files are present:

```bash
ls -la build-standalone/assets/rive/
# Must show: rive.wasm  rive_fallback.wasm
```

In the WebView, the only Rive request must be a `file://` request to `./assets/rive/rive_fallback.wasm` — no `cdn.jsdelivr.net` lookups, no Cache Storage entries, no `loadAndCacheFont` errors, no `WebAssembly.instantiate` `LinkError`s.

## How the build is wired up

### Strategy: module replacement, not `require()` branching

An earlier draft of this build used a `require()` pattern guarded by `process.env.STANDALONE` checks (relying on DefinePlugin + Terser to drop the dead branch). That **does not work** because webpack still has to resolve every `require()` call at build time, and `@curiouslearning/analytics` ships an ESM-only `package.json#exports` field — the `require` condition is missing, so webpack errors out with `Module not found: "." is not exported under the conditions ["require","module","webpack","production","browser"]` before tree-shaking can run.

The current implementation uses webpack's **`NormalModuleReplacementPlugin`** instead. In standalone mode, three module specifiers are redirected to local stub files:

| Specifier | Stub |
|---|---|
| `@curiouslearning/analytics` | `src/standalone-stubs/curiouslearning-analytics.ts` |
| `@curiouslearning/features` | `src/standalone-stubs/curiouslearning-features.ts` |
| `@sentry/browser` | `src/standalone-stubs/sentry-browser.ts` |

The stubs export classes/functions with the same names and signatures as the real packages, so source code keeps using normal `import` statements unchanged. At runtime, every method on the stubs is a no-op (or returns `false` for feature gates). The real packages are never resolved, never bundled, and never executed in standalone builds.

### `webpack.config.js`

- Reads `process.env.STANDALONE` at config-load time.
- Switches `output.path` from `./build` to `./build-standalone`.
- Sets `output.clean: true` so the output directory is wiped before each build. This prevents stale chunks from a previous build (e.g. an older standalone build that still contained `firebase/analytics`) from persisting in `build-standalone/` and tripping the verification grep.
- Switches the index HTML source from `./public/index.html` to `./public/index.standalone.html` (still emitted as `index.html`).
- Adds a `webpack.DefinePlugin` entry that replaces every `process.env.STANDALONE` reference in source code with the literal string `'true'` or `'false'`. Terser then dead-code-eliminates the inactive branch (used for the standalone Firebase init path in `base-analytics-integration.ts`).
- Adds three `webpack.NormalModuleReplacementPlugin` entries (only when `isStandalone` is true) to redirect the SDK module specifiers above.

### `src/mathMonster.ts`

- Uses plain `import * as Sentry from '@sentry/browser'` and `import { FeatureFlagsService } from '@curiouslearning/features'`. In standalone these resolve to the local stubs.
- `Sentry.init()` is intentionally not called today; the `import` is preserved (with a `void Sentry;` reference to keep it alive) so that any future addition of `Sentry.init()` will hit the stub instead of firing requests to sentry.io.
- `featureFlagService.initialize()` is preserved; in standalone it resolves immediately and `featureFlagService` is also instantiated in `scene-handler.ts` for the Quick-Start gate.
- The existing 5s `Promise.race([…, timeout])` graceful-failure wrappers are preserved.

### `src/sceneHandler/scene-handler.ts`

- The **second** site in the codebase that instantiates `FeatureFlagsService` (it powers the `FEATURE_QUICK_START` gate).
- Uses a plain `import { FeatureFlagsService } from '@curiouslearning/features'`. In standalone the import resolves to the local stub whose `isFeatureEnabled()` returns `false`, so the Quick-Start gate takes its default branch with no Statsig traffic.
- Any new code that needs feature flags should just `import { FeatureFlagsService } from '@curiouslearning/features'` like everywhere else — the replacement plugin handles standalone uniformly.

### `src/analytics/base-analytics-integration.ts`

- Plain `import { AnalyticsService, FirebaseStrategy, StatsigStrategy } from '@curiouslearning/analytics'` at the top. In standalone these resolve to no-op stub classes.
- Reads the `IS_STANDALONE` constant once at module load.
- The constructor skips instantiating the (stubbed) `AnalyticsService` in standalone mode — purely defensive, gives Terser a hard dead branch to remove.
- `initialize()` branches:
  - STANDALONE → pure no-op. Just sets `isInitialized = true`. **No `firebase/app` import, no `firebase/analytics` import, no Firebase initialization at all.** This is required to keep the dynamic-webConfig URL string that ships inside `firebase/analytics` source out of the bundle (see *Trade-off* above).
  - CDN → existing `FirebaseStrategy` + `StatsigStrategy` flow, unchanged.
- `trackCustomEvent()` and `sessionEnd()` are silent no-ops in standalone (they `return` immediately after the `IS_STANDALONE` check). In CDN they go through `analyticsService.track()` as before.
- `firebaseApp` getter returns `undefined` in standalone, otherwise the strategy's app. Every existing consumer already guards on truthiness, so this is safe.

### `src/standalone-stubs/`

- New directory containing three tiny TypeScript files (one per redirected package). Each exports the minimal surface area the real codebase touches; methods are no-ops, gate accessors return `false`, init/close return resolved promises.
- These files are only ever imported via the `NormalModuleReplacementPlugin` redirect, never directly. Do not add app code that imports them by name.

### `public/index.standalone.html`

- Same DOM structure as `public/index.html`.
- Removes the Facebook Pixel `<script>` block.
- Removes the Workbox CDN `<script type="module">` tag.
- Keep these two files in sync any time you edit one — they share the gameplay DOM contract.

### `package.json`

- New script: `"build:standalone": "cross-env STANDALONE=true NODE_ENV=production webpack -c webpack.config.js --mode=production"`. Note: it does **not** chain `npm run wb:inject` because the standalone build does not register a service worker.
- The direct `"firebase"` dependency is no longer strictly required by the standalone build (the standalone path no longer imports `firebase/app` or `firebase/analytics`), but it is kept because the CDN build still uses it transitively via `@curiouslearning/analytics`. Removing it has no effect on the standalone bundle size.

## Verification

After running `npm run build:standalone`:

1. **Bundle scan — must return zero hits** (other than possibly inside source-map debug strings, which Terser strips in production):

    ```bash
    grep -rE 'featureassets\.org|prodregistryv2\.org|statsigapi\.net|/v1alpha/projects' build-standalone/
    ```

    Expected: zero matches. `googletagmanager.com` should also not appear because `firebase/analytics` is not bundled in standalone (see *Trade-off* above). If you ever see one of these patterns in the bundle, the most likely cause is that the `NormalModuleReplacementPlugin` regex no longer matches — the import specifier may have changed or a sub-path import (e.g. `@curiouslearning/analytics/strategies/firebase`) was added that bypasses the redirect. Fix by extending the regex or adding a new replacement.

2. **Local browser smoke test:**

    ```bash
    cd build-standalone
    python3 -m http.server 8000
    # open http://localhost:8000 in Chrome with DevTools → Network → Offline
    ```

    The page should reach the title screen. A few `file://` 404s for missing language assets are expected when previewing in a browser — they will not happen in the container where the assets are at the right paths.

3. **Direct `file://` test:**

    ```bash
    open build-standalone/index.html        # macOS
    xdg-open build-standalone/index.html    # Linux
    ```

    Title screen should render with no console errors related to network init (BroadcastChannel, fetch, etc.).

4. **Container test (run by container team):**

    Pack `build-standalone/` per `docs/standalone-game-spec.md §7` (i.e. `<engine>-core.zip` + `<engine>-lang-<code>.zip`). Run the APK with the device offline. The in-app NetGuard log should contain zero `NETGUARD_BLOCK` entries except possibly the one `gtag/js` line documented above.

## Non-goals

- Do **not** strip the existing graceful-failure timeouts (`Promise.race([…, timeout])`) from the CDN-target codepath — they are still required for that target.
- Do **not** add code that probes whether the device is online (`navigator.onLine`, `fetch('/ping')`, etc.). Static build-time exclusion is the goal.
- Do **not** change the asset pipeline (fonts, audios, images, lang JSONs, Rive files). The standalone and CDN builds produce byte-identical asset trees; only the JS bundle and the index HTML differ.
- Do **not** remove `logEvent()` call sites in app code — they remain valid for the CDN target. In the standalone target they route through `BaseAnalyticsIntegration.trackCustomEvent()` which silently no-ops; the call sites do not need to be guarded.

## Future work

- If the container team ever needs analytics from the standalone build (e.g. a "kiosk online" deployment), add a small custom GA4 Measurement Protocol POST helper (~50 lines, zero SDK) gated behind a new `STANDALONE_ANALYTICS=true` flag. This avoids re-bundling `firebase/analytics` and its `/v1alpha/projects` URL string.
- Once the container team approves a known-good standalone build, tag a release as `v<x.y.z>-standalone` so the container can pin to it.
