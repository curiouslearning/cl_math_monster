# Math Monster

Math Monster is an offline-first number and math game from
[Curious Learning](https://www.curiouslearning.org), built for the Curious
Reader container. It starts from the
[Feed The Monster](https://github.com/curiouslearning/FeedTheMonsterJS) engine
(TypeScript, HTML canvas, Rive animations) and keeps its offline `file://`
WebView build.

> **Status:** early. The game currently plays the inherited letter and word
> levels. These will be replaced with number and math levels; the per-language
> feedback words and audio stay.

## Prerequisites

- Node.js 18 or newer
- npm 9 or newer

## Build and run

```bash
npm install
npm run build:standalone
```

This writes the offline build to `build-standalone/`. Serve that folder with
any static server, or open it straight from disk the way the container does:

```
file:///…/build-standalone/index.html?cr_lang=english
```

| Script | What it does |
|---|---|
| `npm run build:standalone` | Offline build for the Curious Reader container → `build-standalone/` (no analytics, feature-flag, or crash-reporting SDKs) |
| `npm run dist:standalone` | Offline build, then package the container ZIPs into `dist/` |
| `npm run build` | Hosted (CDN/PWA) build → `build/` |
| `npm run dev` | Webpack dev server on `http://localhost:8080` |
| `npm run test:local` | Unit tests |

[BUILD-STANDALONE.md](BUILD-STANDALONE.md) describes the offline build in
detail.

## Packaging for Curious Reader

`npm run dist:standalone` produces a 2-tier (engine + language) package:

- `dist/mathmonster-core.zip` — the engine (`index.html` at the root, no `lang/`)
- `dist/mathmonster-lang-<langCode>.zip` — one per language (`lang/<langCode>/…`)

The engine slug defaults to `mathmonster`; override it with `ENGINE_SLUG=…`.

Launch parameters read from the URL: `cr_lang`, `cr_user_id`, `cr_child_id`.

## Project layout

| Path | Contents |
|---|---|
| `src/` | Game source; entry point is `src/mathMonster.ts` |
| `public/` | HTML templates and shared assets (images, fonts, audio, Rive files) |
| `lang/<langCode>/` | Per-language data and audio |
| `scripts/` | Post-build packaging for the container |

## License

Code is licensed under the [MIT License](LICENSE). Audio, graphics, and other
content are licensed under [CC BY 4.0](LICENSE-CONTENT.md).

Math Monster is derived from Feed The Monster, © Curious Learning, used under
the same licenses.
