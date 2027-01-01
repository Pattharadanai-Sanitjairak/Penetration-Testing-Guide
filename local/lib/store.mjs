/*
 * Data store for the local management app: loads, validates, mutates and
 * persists the library. Storage is split per category (see library-fs.mjs):
 * data/library.json holds the index, data/engagements/<ENG>/<CAT>.json the cases.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { loadLibrary, saveLibrary } from './library-fs.mjs';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const CODE_RE = /^[A-Z0-9]{4}$/;

function str(v) {
  return v == null ? '' : String(v);
}

function cleanText(v, max = 200000) {
  const s = str(v).replace(/\r\n/g, '\n');
  return s.length > max ? s.slice(0, max) : s;
}

function requireText(v, label) {
  const s = str(v).trim();
  if (!s) throw new HttpError(400, label + ' is required.');
  if (s.length > 200) throw new HttpError(400, label + ' must be 200 characters or fewer.');
  return s;
}

function requireCode(v, label) {
  const code = str(v).trim().toUpperCase();
  if (!CODE_RE.test(code)) throw new HttpError(400, label + ' must be exactly 4 characters, letters A–Z or digits 0–9 (for example WEB1).');
  return code;
}

function normalizeRefs(refs) {
  if (!Array.isArray(refs)) return [];
  return refs
    .map((r) => ({
      title: str(r && r.title).trim().slice(0, 300),
      url: str(r && r.url).trim().slice(0, 2000),
      author: str(r && r.author).trim().slice(0, 200),
      date: str(r && r.date).trim().slice(0, 60)
    }))
    .filter((r) => r.title || r.url || r.author || r.date);
}

export const SEVERITIES = ['Critical', 'High', 'Medium', 'Low', 'Information'];

function normalizeFindings(findings) {
  if (!Array.isArray(findings)) return [];
  const out = [];
  for (const f of findings) {
    if (!f || typeof f !== 'object') continue;
    const name = str(f.name).trim().slice(0, 300);
    const summary = str(f.summary).trim().slice(0, 8000);
    const rawSeverity = str(f.severity).trim();
    if (!name && !summary && !rawSeverity) continue;
    const severity = SEVERITIES.find((s) => s.toLowerCase() === rawSeverity.toLowerCase());
    if (!severity) {
      throw new HttpError(400, `Example finding "${name || summary.slice(0, 40) || 'unnamed'}" needs a severity: Critical, High, Medium, Low or Information.`);
    }
    if (!name) throw new HttpError(400, 'Every example finding needs a finding name.');
    out.push({ severity, name, summary });
  }
  return out;
}

function emptyLibrary() {
  return {
    meta: { title: 'Pentest Test Case Library', author: 'Pattharadanai Sanitjairak' },
    engagements: []
  };
}

export function caseDisplayId(engCode, catCode, number) {
  return `${engCode}-${catCode}-${String(number).padStart(4, '0')}`;
}

export class Store {
  constructor(file) {
    this.file = file;
    this.dataDir = path.dirname(file);
    this.lib = emptyLibrary();
    this.load();
  }

  load() {
    const loaded = loadLibrary(this.dataDir);
    if (!loaded) {
      this.save();
      return;
    }
    this.lib = {
      meta: { ...emptyLibrary().meta, ...(loaded.meta || {}) },
      engagements: loaded.engagements
    };
  }

  save() {
    saveLibrary(this.dataDir, this.lib);
  }

  list() {
    return this.lib;
  }

  /* ---------- lookups ---------- */

  findEngagement(id) {
    const eng = this.lib.engagements.find((e) => e.id === id);
    if (!eng) throw new HttpError(404, 'Engagement not found.');
    return eng;
  }

  findCategory(id) {
    for (const eng of this.lib.engagements) {
      for (const cat of eng.categories || []) {
        if (cat.id === id) return { eng, cat };
      }
    }
    throw new HttpError(404, 'Category not found.');
  }

  findCase(id) {
    for (const eng of this.lib.engagements) {
      for (const cat of eng.categories || []) {
        for (const tc of cat.cases || []) {
          if (tc.id === id) return { eng, cat, tc };
        }
      }
    }
    throw new HttpError(404, 'Test case not found.');
  }

  /* ---------- site meta ---------- */

  updateMeta(input) {
    input = input || {};
    if ('title' in input) this.lib.meta.title = requireText(input.title, 'Library title');
    if ('author' in input) this.lib.meta.author = str(input.author).trim().slice(0, 120);
    if ('home' in input) {
      const h = input.home && typeof input.home === 'object' ? input.home : {};
      const cur = this.lib.meta.home && typeof this.lib.meta.home === 'object' ? this.lib.meta.home : {};
      const pick = (key, max) => {
        const v = key in h ? h[key] : cur[key];
        return v == null ? '' : String(v).replace(/\r\n/g, '\n').trim().slice(0, max);
      };
      this.lib.meta.home = {
        eyebrow: pick('eyebrow', 80),
        headline: pick('headline', 160),
        subtitle: pick('subtitle', 400),
        intro: pick('intro', 20000),
        showStats: ('showStats' in h ? Boolean(h.showStats) : cur.showStats !== false)
      };
    }
    this.save();
    return { item: this.lib.meta, summary: 'update site settings' };
  }

  /* ---------- engagements ---------- */

  createEngagement(input) {
    input = input || {};
    const name = requireText(input.name, 'Engagement name');
    const code = requireCode(input.code, 'Engagement code');
    if (this.lib.engagements.some((e) => e.code === code)) {
      throw new HttpError(400, `Engagement code "${code}" is already in use.`);
    }
    const eng = {
      id: randomUUID(),
      code,
      name,
      about: cleanText(input.about),
      categories: []
    };
    this.lib.engagements.push(eng);
    this.save();
    return { item: eng, summary: `add engagement ${code} "${name}"` };
  }

  updateEngagement(id, input) {
    input = input || {};
    const eng = this.findEngagement(id);
    if ('name' in input) eng.name = requireText(input.name, 'Engagement name');
    if ('code' in input) {
      const code = requireCode(input.code, 'Engagement code');
      if (this.lib.engagements.some((e) => e.id !== id && e.code === code)) {
        throw new HttpError(400, `Engagement code "${code}" is already in use.`);
      }
      eng.code = code;
    }
    if ('about' in input) eng.about = cleanText(input.about);
    this.save();
    return { item: eng, summary: `update engagement ${eng.code} "${eng.name}"` };
  }

  deleteEngagement(id) {
    const eng = this.findEngagement(id);
    this.lib.engagements = this.lib.engagements.filter((e) => e.id !== id);
    this.save();
    return { item: { id }, summary: `delete engagement ${eng.code} "${eng.name}"` };
  }

  /* ---------- categories ---------- */

  createCategory(engId, input) {
    input = input || {};
    const eng = this.findEngagement(engId);
    const name = requireText(input.name, 'Category name');
    const code = requireCode(input.code, 'Category code');
    if (eng.categories.some((c) => c.code === code)) {
      throw new HttpError(400, `Category code "${code}" is already used in ${eng.code}.`);
    }
    const cat = {
      id: randomUUID(),
      code,
      name,
      description: cleanText(input.description),
      cases: []
    };
    eng.categories.push(cat);
    this.save();
    return { item: cat, summary: `add category ${eng.code}-${code} "${name}"` };
  }

  updateCategory(id, input) {
    input = input || {};
    const { eng, cat } = this.findCategory(id);
    if ('name' in input) cat.name = requireText(input.name, 'Category name');
    if ('code' in input) {
      const code = requireCode(input.code, 'Category code');
      if (eng.categories.some((c) => c.id !== id && c.code === code)) {
        throw new HttpError(400, `Category code "${code}" is already used in ${eng.code}.`);
      }
      cat.code = code;
    }
    if ('description' in input) cat.description = cleanText(input.description);
    this.save();
    return { item: cat, summary: `update category ${eng.code}-${cat.code} "${cat.name}"` };
  }

  deleteCategory(id) {
    const { eng, cat } = this.findCategory(id);
    eng.categories = eng.categories.filter((c) => c.id !== id);
    this.save();
    return { item: { id }, summary: `delete category ${eng.code}-${cat.code} "${cat.name}"` };
  }

  /* ---------- test cases ---------- */

  createCase(catId, input) {
    input = input || {};
    const { eng, cat } = this.findCategory(catId);
    const title = requireText(input.title, 'Test case title');
    const maxNumber = cat.cases.reduce((max, c) => Math.max(max, Number(c.number) || 0), 0);
    const tc = {
      id: randomUUID(),
      number: maxNumber + 1,
      title,
      testObjectives: cleanText(input.testObjectives),
      howToTest: cleanText(input.howToTest),
      exampleFindings: normalizeFindings(input.exampleFindings),
      references: normalizeRefs(input.references)
    };
    cat.cases.push(tc);
    cat.cases.sort((a, b) => a.number - b.number);
    this.save();
    return {
      item: tc,
      summary: `add test case ${caseDisplayId(eng.code, cat.code, tc.number)} "${title}"`
    };
  }

  /* Bulk add: one name per entry; objectives/how-to-test/findings/references start blank. */
  createCasesBulk(catId, input) {
    input = input || {};
    const { eng, cat } = this.findCategory(catId);
    const titles = (Array.isArray(input.titles) ? input.titles : [])
      .map((t) => str(t).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (!titles.length) throw new HttpError(400, 'Enter at least one test case name to add.');
    if (titles.length > 500) throw new HttpError(400, 'Too many test cases in one bulk add (500 max).');
    const tooLong = titles.find((t) => t.length > 200);
    if (tooLong) throw new HttpError(400, `Test case name must be 200 characters or fewer: "${tooLong.slice(0, 60)}…"`);

    const maxNumber = cat.cases.reduce((max, c) => Math.max(max, Number(c.number) || 0), 0);
    const items = titles.map((title, i) => ({
      id: randomUUID(),
      number: maxNumber + 1 + i,
      title,
      testObjectives: '',
      howToTest: '',
      exampleFindings: [],
      references: []
    }));
    cat.cases.push(...items);
    cat.cases.sort((a, b) => a.number - b.number);
    this.save();
    const summary = items.length === 1
      ? `add test case ${caseDisplayId(eng.code, cat.code, items[0].number)} "${items[0].title}"`
      : `add ${items.length} test cases to ${eng.code}-${cat.code} "${cat.name}"`;
    return { item: items[0], items, summary };
  }

  updateCase(id, input) {
    input = input || {};
    const { eng, cat, tc } = this.findCase(id);
    if ('title' in input) tc.title = requireText(input.title, 'Test case title');
    if ('testObjectives' in input) tc.testObjectives = cleanText(input.testObjectives);
    if ('howToTest' in input) tc.howToTest = cleanText(input.howToTest);
    if ('exampleFindings' in input) tc.exampleFindings = normalizeFindings(input.exampleFindings);
    if ('references' in input) tc.references = normalizeRefs(input.references);
    this.save();
    const displayId = caseDisplayId(eng.code, cat.code, tc.number);
    return { item: tc, summary: `update test case ${displayId} "${tc.title}"` };
  }

  deleteCase(id) {
    const { eng, cat, tc } = this.findCase(id);
    cat.cases = cat.cases.filter((c) => c.id !== id);
    this.save();
    return { item: { id }, summary: `delete test case ${caseDisplayId(eng.code, cat.code, tc.number)} "${tc.title}"` };
  }
}
