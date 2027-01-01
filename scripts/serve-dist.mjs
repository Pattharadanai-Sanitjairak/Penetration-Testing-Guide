/*
 * Serves dist/ locally so the static site can be checked before pushing.
 * Usage: npm run preview   (http://127.0.0.1:4320)
 */
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PREVIEW_PORT || 4320);

const app = express();
app.use(express.static(dist, { extensions: ['html'] }));
app.listen(port, '127.0.0.1', () => {
  console.log(`Static site preview: http://127.0.0.1:${port}`);
});
