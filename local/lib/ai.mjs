/*
 * DeepSeek AI review: sends a draft (engagement / category / test case) to the
 * DeepSeek Chat Completions API and returns review notes plus proposed field
 * replacements that the user can approve or cancel in the admin UI.
 */
import { HttpError } from './store.mjs';

const ALLOWED_FIELDS = {
  engagement: ['name', 'about'],
  category: ['name', 'description'],
  case: ['title', 'testObjectives', 'howToTest', 'exampleFindings', 'references']
};

const FINDING_SEVERITIES = ['Critical', 'High', 'Medium', 'Low', 'Information'];

const FIELD_LABELS = {
  engagement: 'Engagement editor fields: "name" (plain text), "about" (Markdown).',
  category: 'Category editor fields: "name" (plain text), "description" (Markdown).',
  case: 'Test-case editor fields: "title" (plain text), "testObjectives" (Markdown), "howToTest" (Markdown), "exampleFindings" (array of {"severity","name","summary"} where severity is one of Critical, High, Medium, Low, Information and summary is short Markdown), "references" (array of {"title","url","author","date"}).'
};

const SYSTEM_PROMPT = `You are a senior penetration tester and technical editor reviewing drafts for a public, read-only reference library of penetration testing test cases. The library contains generic reference methodology only - never real customer data or live vulnerability findings.

Review the draft for:
1. Clarity - wording a junior tester can follow without ambiguity.
2. Technical accuracy - steps, commands, and terminology are correct and safe (no destructive actions).
3. Formatting - clean Markdown: sentence-case headings where present, consistent lists and numbered steps, fenced code blocks with a language tag, tables where useful, no broken Markdown.
4. Missing steps - prerequisites, verification steps, cleanup/rollback notes, and scope-safety warnings a careful tester would expect.
5. Reference quality - prefer authoritative sources (OWASP WSTG/MASTG, PortSwigger, NVD, CVE records, vendor documentation). Keep existing valid references, flag vague or low-quality ones, and only add a reference when you are confident the URL is real. Do not invent URLs.

Rules:
- Preserve the author's meaning and structure where it is already good; make minimal, high-value edits.
- Only include a field in "changes" when you want it fully replaced. Never return unchanged fields.
- Keep the same language the draft is written in.
- "notes" is concise Markdown: 3-8 short bullets describing what you checked and the key findings.
- Respond with a single JSON object and nothing else (no Markdown fences).`;

function str(v) {
  return v == null ? '' : String(v);
}

function stripFences(text) {
  let s = str(text).trim();
  const fence = s.match(/^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/i);
  if (fence) s = fence[1].trim();
  return s;
}

function sanitizeRefs(arr) {
  return arr
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({
      title: str(r.title).trim().slice(0, 300),
      url: str(r.url).trim().slice(0, 2000),
      author: str(r.author).trim().slice(0, 200),
      date: str(r.date).trim().slice(0, 60)
    }))
    .filter((r) => r.title || r.url);
}

function sanitizeFindings(arr) {
  return arr
    .filter((f) => f && typeof f === 'object')
    .map((f) => {
      const sev = str(f.severity).trim();
      const canonical = FINDING_SEVERITIES.find((s) => s.toLowerCase() === sev.toLowerCase()) || '';
      return {
        severity: canonical,
        name: str(f.name).trim().slice(0, 300),
        summary: str(f.summary).trim().slice(0, 8000)
      };
    })
    .filter((f) => f.severity && f.name);
}

function sanitizeChanges(type, changes, draft) {
  const out = {};
  const allowed = ALLOWED_FIELDS[type];
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return out;

  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(changes, key)) continue;
    const proposed = changes[key];
    if (key === 'references') {
      if (!Array.isArray(proposed)) continue;
      const next = sanitizeRefs(proposed);
      const current = Array.isArray(draft.references) ? sanitizeRefs(draft.references) : [];
      if (JSON.stringify(next) !== JSON.stringify(current)) out.references = next;
    } else if (key === 'exampleFindings') {
      if (!Array.isArray(proposed)) continue;
      const next = sanitizeFindings(proposed);
      const current = Array.isArray(draft.exampleFindings) ? sanitizeFindings(draft.exampleFindings) : [];
      if (JSON.stringify(next) !== JSON.stringify(current)) out.exampleFindings = next;
    } else {
      if (typeof proposed !== 'string') continue;
      if (proposed === str(draft[key])) continue;
      out[key] = proposed;
    }
  }
  return out;
}

export async function reviewDraft(type, draft, context, cfg) {
  const ds = (cfg && cfg.deepseek) || {};
  if (!ALLOWED_FIELDS[type]) throw new HttpError(400, 'Unknown review type: ' + str(type));
  if (!ds.apiKey) {
    throw new HttpError(400, 'DeepSeek API key is not configured. Add deepseek.apiKey to config.json and restart the admin server.');
  }
  const baseUrl = str(ds.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
  const model = str(ds.model || 'deepseek-chat');
  const url = `${baseUrl}/chat/completions`;

  const userContent = [
    `Review type: ${type}`,
    `Allowed fields: ${FIELD_LABELS[type]}`,
    context && Object.keys(context).length ? `Context: ${JSON.stringify(context)}` : '',
    '',
    'Draft (JSON):',
    JSON.stringify(draft, null, 2),
    '',
    'Return JSON of the shape: {"notes": "<markdown review>", "changes": {<only changed allowed fields>}}'
  ].filter(Boolean).join('\n');

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ds.apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userContent }
        ],
        temperature: typeof ds.temperature === 'number' ? ds.temperature : 0.2,
        max_tokens: typeof ds.maxTokens === 'number' ? ds.maxTokens : 4096,
        response_format: { type: 'json_object' },
        stream: false
      }),
      signal: AbortSignal.timeout(120000)
    });
  } catch (e) {
    throw new HttpError(502, `Could not reach DeepSeek API at ${url}: ${e && e.message ? e.message : String(e)}`);
  }

  const bodyText = await res.text();
  if (!res.ok) {
    throw new HttpError(502, `DeepSeek API error (HTTP ${res.status}): ${bodyText.slice(0, 600)}`);
  }

  let data;
  try {
    data = JSON.parse(bodyText);
  } catch (e) {
    throw new HttpError(502, 'DeepSeek returned a non-JSON response: ' + bodyText.slice(0, 300));
  }

  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : '';
  if (!content) throw new HttpError(502, 'DeepSeek response did not contain a message.');

  let parsed;
  try {
    parsed = JSON.parse(stripFences(content));
  } catch (e) {
    throw new HttpError(502, 'DeepSeek returned invalid JSON: ' + str(content).slice(0, 400));
  }

  const notes = typeof parsed.notes === 'string' ? parsed.notes : '';
  const changes = sanitizeChanges(type, parsed.changes, draft || {});

  return {
    notes: notes || '_No review notes returned._',
    changes,
    model: data.model || model,
    usage: data.usage || null
  };
}
