#!/usr/bin/env node
/**
 * bundle-standalone-split.js
 *
 * Builds standalone ZIPs from a compiled build directory:
 *   dist/mathmonster-core.zip          — engine (no lang assets)
 *   dist/mathmonster-lang-{code}.zip   — one per language in <build>/lang/
 *
 * Prerequisites:
 *   1. npm run build  OR  npm run build:standalone
 *   2. node scripts/rewrite-lang-json.js  (rewrites CDN URLs in lang JSONs)
 *   3. npm install fflate  (if not already installed)
 *
 * Usage:
 *   node scripts/bundle-standalone-split.js                       # default: ./build
 *   BUILD_DIR=build-standalone node scripts/bundle-standalone-split.js
 *   node scripts/bundle-standalone-split.js build-standalone      # positional arg
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { zipSync } = require('fflate');
// Engine slug: the stable identity used in the Curious Reader ZIP filenames
// (<engine>-core.zip, <engine>-lang-<code>.zip). Must match the slug reserved
// in the Curious Reader CMS.
const ENGINE = process.env.ENGINE_SLUG || 'mathmonster';
const BUILD_DIR_NAME =
  process.argv[2] || process.env.BUILD_DIR || 'build';
const BUILD_DIR = path.join(__dirname, '..', BUILD_DIR_NAME);
const DIST_DIR = path.join(__dirname, '..', 'dist');
if (!fs.existsSync(BUILD_DIR)) {
  console.error(`Build directory not found: ${BUILD_DIR}`);
  console.error(`Run "npm run build" or "npm run build:standalone" first, or pass a directory: node scripts/bundle-standalone-split.js <dir>`);
  process.exit(1);
}
console.log(`Bundling from: ${BUILD_DIR_NAME}/`);
function collectFiles(dir, baseDir, fileMap = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      collectFiles(fullPath, baseDir, fileMap);
    } else if (!relPath.endsWith('.map')) { // skip source maps
      fileMap[relPath] = new Uint8Array(fs.readFileSync(fullPath));
    }
  }
  return fileMap;
}
fs.mkdirSync(DIST_DIR, { recursive: true });
// ── Core ZIP (everything except lang/) ───────────────────────────────────────
console.log('Building core ZIP…');
const coreFiles = {};
for (const entry of fs.readdirSync(BUILD_DIR, { withFileTypes: true })) {
  if (entry.name === 'lang') continue; // exclude lang entirely
  const fullPath = path.join(BUILD_DIR, entry.name);
  if (entry.isDirectory()) {
    collectFiles(fullPath, BUILD_DIR, coreFiles);
  } else if (!entry.name.endsWith('.map')) {
    coreFiles[entry.name] = new Uint8Array(fs.readFileSync(fullPath));
  }
}
const coreZip = Buffer.from(zipSync(coreFiles, { level: 6 }));
fs.writeFileSync(path.join(DIST_DIR, `${ENGINE}-core.zip`), coreZip);
console.log(`  ${ENGINE}-core.zip — ${(coreZip.byteLength / 1024 / 1024).toFixed(1)} MB, ${Object.keys(coreFiles).length} files`);
// ── Language ZIPs (one per lang code) ────────────────────────────────────────
const langDir = path.join(BUILD_DIR, 'lang');
if (!fs.existsSync(langDir)) {
  console.log('No build/lang/ directory — skipping language ZIPs.');
  process.exit(0);
}
for (const langCode of fs.readdirSync(langDir)) {
  const langPath = path.join(langDir, langCode);
  if (!fs.statSync(langPath).isDirectory()) continue;
  console.log(`Building language ZIP: ${langCode}…`);
  const langFiles = {};
  collectFiles(langPath, BUILD_DIR, langFiles); // keeps lang/{code}/ prefix
  const langZip = Buffer.from(zipSync(langFiles, { level: 6 }));
  const outName = `${ENGINE}-lang-${langCode}.zip`;
  fs.writeFileSync(path.join(DIST_DIR, outName), langZip);
  console.log(`  ${outName} — ${(langZip.byteLength / 1024 / 1024).toFixed(1)} MB, ${Object.keys(langFiles).length} files`);
}
console.log('\nDone. ZIPs written to dist/');
