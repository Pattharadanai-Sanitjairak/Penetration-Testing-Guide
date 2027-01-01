/*
 * Copies browser-ready vendor files (marked, DOMPurify) into shared/vendor/.
 * Run automatically by scripts/build.mjs and local/server.mjs.
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendorDir = path.join(root, 'shared', 'vendor');

export const VENDOR_FILES = [
  { from: 'node_modules/marked/lib/marked.umd.js', to: 'marked.umd.js' },
  { from: 'node_modules/dompurify/dist/purify.min.js', to: 'purify.min.js' }
];

export function ensureVendor() {
  mkdirSync(vendorDir, { recursive: true });
  for (const f of VENDOR_FILES) {
    const src = path.join(root, f.from);
    const dst = path.join(vendorDir, f.to);
    if (!existsSync(src)) throw new Error(`Missing vendor source: ${f.from} (run npm install)`);
    copyFileSync(src, dst);
  }
  return vendorDir;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureVendor();
  console.log('Vendored files copied to shared/vendor/');
}
