/*
 * Split file layout for the library (page-load performance):
 *
 *   data/library.json                      index: meta + engagements/categories metadata (no test cases)
 *   data/engagements/<ENG>/<CAT>.json     full test cases of one category
 *
 * The admin store and the build script load these files back into one
 * in-memory library object; saving rewrites the index + every category file and
 * removes files that no longer belong to the library. Legacy single-file
 * libraries (cases inline inside data/library.json) are still readable — the
 * next save converts them to the split layout.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function categoryFilePath(dataDir, engCode, catCode) {
  return path.join(dataDir, 'engagements', String(engCode).toUpperCase(), `${String(catCode).toUpperCase()}.json`);
}

function atomicWrite(file, text) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, file);
}

/* The new index has no inline `cases` arrays; anything else is the old single-file format. */
function looksLikeIndex(lib) {
  return (lib.engagements || []).every(function (eng) {
    return (eng.categories || []).every(function (cat) { return !Array.isArray(cat.cases); });
  });
}

export function loadLibrary(dataDir) {
  const indexPath = path.join(dataDir, 'library.json');
  if (!existsSync(indexPath)) return null;
  let raw;
  try {
    raw = JSON.parse(readFileSync(indexPath, 'utf8'));
  } catch (e) {
    throw new Error(`data/library.json is not valid JSON: ${e.message}`);
  }
  const lib = {
    meta: raw.meta && typeof raw.meta === 'object' ? { ...raw.meta } : {},
    engagements: Array.isArray(raw.engagements) ? raw.engagements : []
  };
  const legacy = !looksLikeIndex(lib);

  for (const eng of lib.engagements) {
    eng.categories = Array.isArray(eng.categories) ? eng.categories : [];
    for (const cat of eng.categories) {
      if (legacy || Array.isArray(cat.cases)) {
        cat.cases = Array.isArray(cat.cases) ? cat.cases : [];
      } else {
        const file = categoryFilePath(dataDir, eng.code, cat.code);
        if (existsSync(file)) {
          try {
            const data = JSON.parse(readFileSync(file, 'utf8'));
            cat.cases = Array.isArray(data.cases) ? data.cases : [];
          } catch (e) {
            throw new Error(`${file} is not valid JSON: ${e.message}`);
          }
        } else {
          cat.cases = [];
        }
      }
      if (cat.caseCount != null) delete cat.caseCount;
      for (const tc of cat.cases) {
        if (!Array.isArray(tc.exampleFindings)) tc.exampleFindings = [];
        if (!Array.isArray(tc.references)) tc.references = [];
      }
    }
  }
  return lib;
}

/* Index document (what the static site loads for home / engagement pages). */
export function indexOfLibrary(lib) {
  return {
    meta: lib.meta || {},
    engagements: (lib.engagements || []).map(function (eng) {
      const categories = (eng.categories || []).map(function (cat) {
        return {
          id: cat.id,
          code: cat.code,
          name: cat.name,
          description: cat.description || '',
          caseCount: (cat.cases || []).length
        };
      });
      return {
        id: eng.id,
        code: eng.code,
        name: eng.name,
        about: eng.about || '',
        caseCount: categories.reduce(function (n, c) { return n + c.caseCount; }, 0),
        categories: categories
      };
    })
  };
}

export function saveLibrary(dataDir, lib) {
  const indexPath = path.join(dataDir, 'library.json');
  atomicWrite(indexPath, JSON.stringify(indexOfLibrary(lib), null, 2) + '\n');

  const keep = new Set();
  for (const eng of lib.engagements || []) {
    for (const cat of eng.categories || []) {
      const file = categoryFilePath(dataDir, eng.code, cat.code);
      keep.add(path.resolve(file));
      const payload = { engCode: eng.code, catCode: cat.code, cases: cat.cases || [] };
      atomicWrite(file, JSON.stringify(payload, null, 2) + '\n');
    }
  }

  // Drop category files and engagement folders that are no longer in the library.
  const engRoot = path.join(dataDir, 'engagements');
  if (existsSync(engRoot)) {
    for (const ent of readdirSync(engRoot, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const dir = path.join(engRoot, ent.name);
      for (const f of readdirSync(dir)) {
        const full = path.resolve(path.join(dir, f));
        if (f.endsWith('.tmp') || !keep.has(full)) rmSync(full, { force: true });
      }
      if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true });
    }
  }
}
