/*
 * Local management app (localhost only, no login).
 * Serves the admin UI + REST API, persists data/library.json, calls DeepSeek
 * for AI review, and syncs approved saves to GitHub via git.
 *
 * Usage: npm run admin   (http://127.0.0.1:4310)
 */
import express from 'express';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { Store, HttpError } from './lib/store.mjs';
import { Syncer } from './lib/sync.mjs';
import { reviewDraft } from './lib/ai.mjs';
import { ensureVendor } from '../scripts/vendor.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configPath = path.join(root, 'config.json');

if (!existsSync(configPath)) {
  copyFileSync(path.join(root, 'config.example.json'), configPath);
  console.log('Created config.json from config.example.json — edit it with your GitHub and DeepSeek settings, then restart.');
}

const config = JSON.parse(readFileSync(configPath, 'utf8'));

ensureVendor();

const store = new Store(path.join(root, 'data', 'library.json'));
const syncer = new Syncer(() => config);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

/* ---------- API ---------- */

app.get('/api/library', (req, res) => {
  res.json(store.list());
});

app.get('/api/config', (req, res) => {
  const g = config.github || {};
  const ds = config.deepseek || {};
  res.json({
    port: config.port || 4310,
    github: {
      repoPath: g.repoPath || '',
      branch: g.branch || 'main',
      owner: g.owner || '',
      repo: g.repo || '',
      remote: g.remote || 'origin',
      hasToken: Boolean(g.token),
      autoPush: g.autoPush !== false,
      isGitRepo: Boolean(g.repoPath) && existsSync(path.join(g.repoPath, '.git'))
    },
    deepseek: {
      baseUrl: ds.baseUrl || 'https://api.deepseek.com',
      model: ds.model || 'deepseek-chat',
      hasKey: Boolean(ds.apiKey)
    }
  });
});

async function mutate(res, fn) {
  const result = fn();
  const payload = { ok: true, item: result.item, library: store.list() };
  if (result.items) payload.items = result.items;
  res.json(payload);
}

app.put('/api/meta', async (req, res) => mutate(res, () => store.updateMeta(req.body)));

app.post('/api/engagements', async (req, res) => mutate(res, () => store.createEngagement(req.body)));
app.put('/api/engagements/:id', async (req, res) => mutate(res, () => store.updateEngagement(req.params.id, req.body)));
app.delete('/api/engagements/:id', async (req, res) => mutate(res, () => store.deleteEngagement(req.params.id)));

app.post('/api/engagements/:id/categories', async (req, res) => mutate(res, () => store.createCategory(req.params.id, req.body)));
app.put('/api/categories/:id', async (req, res) => mutate(res, () => store.updateCategory(req.params.id, req.body)));
app.delete('/api/categories/:id', async (req, res) => mutate(res, () => store.deleteCategory(req.params.id)));

app.post('/api/categories/:id/cases', async (req, res) => mutate(res, () => store.createCase(req.params.id, req.body)));
app.post('/api/categories/:id/cases/bulk', async (req, res) => mutate(res, () => store.createCasesBulk(req.params.id, req.body)));
app.put('/api/cases/:id', async (req, res) => mutate(res, () => store.updateCase(req.params.id, req.body)));
app.delete('/api/cases/:id', async (req, res) => mutate(res, () => store.deleteCase(req.params.id)));

app.post('/api/ai/review', async (req, res) => {
  const { type, draft, context } = req.body || {};
  const result = await reviewDraft(type, draft || {}, context || {}, config);
  res.json({ ok: true, ...result });
});

app.get('/api/sync/status', async (req, res) => {
  const refresh = req.query.refresh === '1';
  const status = await syncer.status(refresh);
  res.json({ ok: true, status });
});

app.post('/api/sync', async (req, res) => {
  const message = req.body && typeof req.body.message === 'string' && req.body.message.trim()
    ? req.body.message.trim()
    : 'manual sync';
  const sync = await syncer.sync(message);
  const status = await syncer.status(false);
  res.json({ ok: true, sync, status });
});

/* ---------- Static ---------- */

app.use('/shared', express.static(path.join(root, 'shared')));
app.use(express.static(path.join(root, 'local', 'public'), { index: 'admin.html' }));

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON request body.' });
  console.error(err);
  res.status(500).json({ error: err && err.message ? err.message : 'Internal server error' });
});

const port = Number(process.env.PORT || config.port || 4310);
app.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/`;
  console.log(`Local management app: ${url}`);
  console.log(`Config: ${configPath}`);
  if (process.argv.includes('--open') && process.env.TC_NO_BROWSER !== '1' && !config.noBrowser) {
    openBrowser(url);
  }
});

/* Open a URL in the user's default browser (used by start-admin.bat --open). */
function openBrowser(url) {
  try {
    const cmd = process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
    const child = spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', () => { console.log('Could not open a browser automatically — open ' + url + ' manually.'); });
    child.unref();
    console.log('Opening in your default browser…');
  } catch (e) {
    console.log('Could not open a browser automatically — open ' + url + ' manually.');
  }
}
