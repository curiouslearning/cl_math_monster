#!/usr/bin/env node
/**
 * rewrite-lang-json.js
 * Rewrites absolute CDN audio/image URLs in <build>/lang/{langCode}/ftm_{langCode}.json
 * to relative paths so audio works when served from file:// with no internet.
 *
 * Usage:
 *   node scripts/rewrite-lang-json.js                        # default: ./build
 *   BUILD_DIR=build-standalone node scripts/rewrite-lang-json.js
 *   node scripts/rewrite-lang-json.js build-standalone       # positional arg
 */
'use strict';
const fs = require('fs');
const path = require('path');
const BUILD_DIR_NAME =
  process.argv[2] || process.env.BUILD_DIR || 'build';
const BUILD_DIR = path.join(__dirname, '..', BUILD_DIR_NAME);
const LANG_DIR = path.join(BUILD_DIR, 'lang');
const ORIGIN = 'https://feedthemonster.curiouscontent.org';
function rewriteUrls(obj) {
  if (typeof obj === 'string') {
    if (obj.startsWith(ORIGIN + '/')) {
      return obj.slice(ORIGIN.length + 1); // strip origin, keep relative path
    }
    return obj;
  }
  if (Array.isArray(obj)) return obj.map(rewriteUrls);
  if (obj && typeof obj === 'object') {
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, rewriteUrls(v)]));
  }
  return obj;
}
if (!fs.existsSync(LANG_DIR)) {
  console.log(`No ${BUILD_DIR_NAME}/lang/ directory found — run "npm run build" or "npm run build:standalone" first.`);
  process.exit(0);
}
console.log(`Rewriting URLs in: ${BUILD_DIR_NAME}/lang/`);
const langs = fs.readdirSync(LANG_DIR);
for (const lang of langs) {
  const jsonPath = path.join(LANG_DIR, lang, `ftm_${lang}.json`);
  if (!fs.existsSync(jsonPath)) continue;
  const original = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const rewritten = rewriteUrls(original);
  fs.writeFileSync(jsonPath, JSON.stringify(rewritten, null, 2), 'utf8');
  console.log(`Rewrote URLs in lang/${lang}/ftm_${lang}.json`);
}
console.log('Done.');
