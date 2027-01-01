/*
 * Builds the static GitHub Pages site into dist/.
 * Usage: npm run build
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ensureVendor } from './vendor.mjs';
import { buildEngagementWorkbook } from './exports.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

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

const libPath = path.join(root, 'data', 'library.json');
if (!existsSync(libPath)) fail('data/library.json not found (run `npm run seed` first)');
const lib = JSON.parse(readFileSync(libPath, 'utf8'));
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

// Data
mkdirSync(path.join(dist, 'data'), { recursive: true });
writeFileSync(path.join(dist, 'data', 'library.json'), JSON.stringify(lib, null, 2) + '\n', 'utf8');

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
console.log(`Built dist/ — ${lib.engagements.length} engagements, ${cats} categories, ${cases} test cases, ${lib.engagements.length} Excel export(s).`);
