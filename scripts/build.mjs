/*
 * Builds the static GitHub Pages site into dist/.
 * Usage: npm run build
 *
 * Output data layout (split for page-load performance):
 *   dist/data/library.json                     index (meta + categories metadata, no cases)
 *   dist/data/engagements/<ENG>/<CAT>.json     test cases of one category
 *   dist/data/search.json                      compact search index (built here, loaded lazily)
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ensureVendor } from './vendor.mjs';
import { buildEngagementWorkbook } from './exports.mjs';
import { loadLibrary, indexOfLibrary } from '../local/lib/library-fs.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const dataDir = path.join(root, 'data');

function fail(msg) {
  console.error('Build failed: ' + msg);
  process.exit(1);
}

function validateLibrary(lib) {
  if (!lib || typeof lib !== 'object') fail('data/library.json is not an object');
  if (!Array.isArray(lib.engagements)) fail('library.engagements must be an array');
  const engCodes = new Set();
  for (const eng of lib.engagements) {
    if (!eng.id || !eng.name) fail('engagement missing id or name');
    if (!/^[A-Z0-9]{4}$/.test(eng.code || '')) fail(`engagement "${eng.name}" has invalid code "${eng.code}"`);
    if (engCodes.has(eng.code)) fail(`duplicate engagement code ${eng.code}`);
    engCodes.add(eng.code);
    const catCodes = new Set();
    for (const cat of eng.categories || []) {
      if (!cat.id || !cat.name) fail(`category in ${eng.code} missing id or name`);
      if (!/^[A-Z0-9]{4}$/.test(cat.code || '')) fail(`category "${cat.name}" in ${eng.code} has invalid code "${cat.code}"`);
      if (catCodes.has(cat.code)) fail(`duplicate category code ${cat.code} in ${eng.code}`);
      catCodes.add(cat.code);
      const numbers = new Set();
      for (const tc of cat.cases || []) {
        if (!tc.id || !tc.title) fail(`test case in ${eng.code}-${cat.code} missing id or title`);
        if (!Number.isInteger(tc.number) || tc.number < 1) fail(`test case "${tc.title}" in ${eng.code}-${cat.code} has invalid number`);
        if (numbers.has(tc.number)) fail(`duplicate test case number ${tc.number} in ${eng.code}-${cat.code}`);
        numbers.add(tc.number);
      }
    }
  }
}

function copy(srcRel, dstRel) {
  const src = path.join(root, srcRel);
  const dst = path.join(dist, dstRel);
  if (!existsSync(src)) fail(`missing source file ${srcRel}`);
  mkdirSync(path.dirname(dst), { recursive: true });
  cpSync(src, dst, { recursive: true });
}

/* Plain-text digest of markdown for the search index (no formatting noise). */
function plainDigest(markdown, maxLen) {
  const text = String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~|]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length <= maxLen ? text : text.slice(0, maxLen);
}

const lib = loadLibrary(dataDir);
if (!lib) fail('data/library.json not found (run `npm run seed` first)');
validateLibrary(lib);

ensureVendor();

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// site shell + assets
copy('site/index.html', 'index.html');
copy('site/assets/app.js', 'assets/app.js');
copy('site/assets/site.css', 'assets/site.css');
copy('shared/doc.css', 'assets/doc.css');
copy('shared/render.js', 'assets/render.js');
copy('shared/theme.js', 'assets/theme.js');
copy('shared/vendor', 'assets/vendor');

// Data: index + per-category files + search index
mkdirSync(path.join(dist, 'data'), { recursive: true });
const index = indexOfLibrary(lib);
writeFileSync(path.join(dist, 'data', 'library.json'), JSON.stringify(index, null, 2) + '\n', 'utf8');

const searchEntries = [];
for (const eng of lib.engagements) {
  for (const cat of eng.categories || []) {
    const cases = (cat.cases || []).slice().sort((a, b) => (a.number || 0) - (b.number || 0));
    const catDir = path.join(dist, 'data', 'engagements', eng.code);
    mkdirSync(catDir, { recursive: true });
    writeFileSync(path.join(catDir, `${cat.code}.json`), JSON.stringify({ engCode: eng.code, catCode: cat.code, cases }, null, 2) + '\n', 'utf8');

    for (const tc of cases) {
      const id = `${eng.code}-${cat.code}-${String(tc.number).padStart(4, '0')}`;
      const digest = [plainDigest(tc.testObjectives, 400), plainDigest(tc.howToTest, 900)]
        .filter(Boolean).join(' ').slice(0, 1200);
      searchEntries.push({ i: id, t: tc.title || '', e: eng.code, en: eng.name || '', c: cat.code, cn: cat.name || '', s: digest });
    }
  }
}
const searchJson = JSON.stringify({ generated: new Date().toISOString(), entries: searchEntries });
writeFileSync(path.join(dist, 'data', 'search.json'), searchJson, 'utf8');

// GitHub Pages: no Jekyll, SPA fallback
writeFileSync(path.join(dist, '.nojekyll'), '', 'utf8');
writeFileSync(path.join(dist, '404.html'), readFileSync(path.join(dist, 'index.html'), 'utf8'), 'utf8');

// Excel checklist per engagement type: dist/exports/<ENG>.xlsx
mkdirSync(path.join(dist, 'exports'), { recursive: true });
for (const eng of lib.engagements) {
  const buf = await buildEngagementWorkbook(eng);
  writeFileSync(path.join(dist, 'exports', `${eng.code}.xlsx`), Buffer.from(buf));
}

let cats = 0;
let cases = 0;
for (const eng of lib.engagements) {
  cats += (eng.categories || []).length;
  for (const cat of eng.categories || []) cases += (cat.cases || []).length;
}
const indexBytes = Buffer.byteLength(JSON.stringify(index, null, 2) + '\n');
console.log(`Built dist/ — ${lib.engagements.length} engagements, ${cats} categories, ${cases} test cases, ${lib.engagements.length} Excel export(s).`);
console.log(`Data: index ${(indexBytes / 1024).toFixed(1)} KB, search index ${(Buffer.byteLength(searchJson) / 1024).toFixed(1)} KB, category files ${cats}.`);
