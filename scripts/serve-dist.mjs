/*
 * Serves dist/ locally so the static site can be checked before pushing.
 * Usage: npm run preview   (http://127.0.0.1:4320)
 */
import express from 'express';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PREVIEW_PORT || 4320);

const app = express();
app.use(express.static(dist, { extensions: ['html'] }));
app.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/`;
  console.log(`Static site preview: ${url}`);
  if (process.argv.includes('--open') && process.env.TC_NO_BROWSER !== '1') {
    openBrowser(url);
  }
});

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
