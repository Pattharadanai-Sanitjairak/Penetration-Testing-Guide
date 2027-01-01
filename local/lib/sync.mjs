/*
 * Git sync for the local management app.
 *  - Saving in the admin UI only persists data/library.json (no git operations).
 *  - status() reports whether local saves/commits are not yet on GitHub.
 *  - sync() is called by "Push to GitHub": commits pending content changes and
 *    pushes so the Pages workflow rebuilds the static site.
 * Serialized through a promise chain so concurrent calls cannot race.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';

const execFileP = promisify(execFile);

function scrub(text, token) {
  let out = String(text || '');
  if (token) out = out.split(token).join('***');
  out = out.replace(/x-access-token:[^@\s]*@/g, 'x-access-token:***@');
  out = out.replace(/https:\/\/[^@\s/]+@github\.com/g, 'https://***@github.com');
  return out;
}

export class Syncer {
  constructor(getConfig) {
    this.getConfig = getConfig;
    this.chain = Promise.resolve();
  }

  _repoCheck() {
    const cfg = this.getConfig();
    const g = cfg.github || {};
    const repoPath = g.repoPath;
    if (!repoPath) return { ok: false, error: 'github.repoPath is not configured in config.json.' };
    if (!existsSync(repoPath)) return { ok: false, error: `github.repoPath does not exist: ${repoPath}` };
    if (!existsSync(`${repoPath}/.git`)) return { ok: false, error: `github.repoPath is not a git repository: ${repoPath}` };
    return { ok: true, g, repoPath };
  }

  _tokenUrl(g) {
    return `https://x-access-token:${encodeURIComponent(g.token)}@github.com/${g.owner}/${g.repo}.git`;
  }

  _tokenReady(g) {
    return Boolean(g.token && g.owner && g.repo && !/your-github-username/i.test(g.owner));
  }

  /* Always resolves to a sync result object; never throws. */
  sync(summary) {
    const run = this.chain.then(() => this._doSync(summary)).catch((err) => ({
      pushed: false,
      error: scrub(err && err.message ? err.message : String(err), this.getConfig().github && this.getConfig().github.token)
    }));
    this.chain = run.then(() => undefined, () => undefined);
    return run;
  }

  async _git(args) {
    const cfg = this.getConfig();
    const repoPath = cfg.github && cfg.github.repoPath;
    const { stdout, stderr } = await execFileP('git', args, {
      cwd: repoPath,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true
    });
    return { stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() };
  }

  /* Refresh refs/remotes/origin/<branch> from GitHub (best effort, never throws). */
  async _fetch(g, branch) {
    try {
      if (this._tokenReady(g)) {
        await this._git(['-c', 'credential.helper=', 'fetch', this._tokenUrl(g), `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
      } else {
        await this._git(['fetch', g.remote || 'origin', branch]);
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  /* Local-vs-GitHub state for the admin status chip. Never throws. */
  async status(refresh) {
    const chk = this._repoCheck();
    if (!chk.ok) return { configured: false, error: chk.error };
    const g = chk.g;
    const branch = g.branch || 'main';
    if (refresh) await this._fetch(g, branch);

    try {
      const st = await this._git(['status', '--porcelain', '--', 'data/library.json']);
      const dirty = Boolean(st.stdout);

      let tracking = false;
      let ahead = null;
      let behind = null;
      try {
        const t = await this._git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`]);
        if (t.stdout) {
          tracking = true;
          const cnt = await this._git(['rev-list', '--left-right', '--count', `origin/${branch}...HEAD`]);
          const parts = cnt.stdout.split(/\s+/).map(Number);
          behind = parts[0] || 0;
          ahead = parts[1] || 0;
        }
      } catch (e) { /* no remote-tracking ref yet */ }

      let head = null;
      let subject = '';
      try {
        const h = await this._git(['log', '-1', '--format=%h%x09%s']);
        const bits = h.stdout.split('\t');
        head = bits[0] || null;
        subject = bits.slice(1).join('\t');
      } catch (e) { /* no commits yet */ }

      const pending = dirty || (ahead !== null ? ahead > 0 : Boolean(head));
      return { configured: true, branch, dirty, tracking, ahead, behind, pending, head, subject };
    } catch (e) {
      return { configured: true, error: scrub(e && e.message ? e.message : String(e), g.token) };
    }
  }

  async _doSync(summary) {
    const chk = this._repoCheck();
    if (!chk.ok) return { pushed: false, error: chk.error };
    const g = chk.g;
    const branch = g.branch || 'main';

    // 1. Commit pending content changes locally.
    const status = await this._git(['status', '--porcelain', '--', 'data/library.json']);
    let committed = false;
    if (status.stdout) {
      await this._git(['add', '--', 'data/library.json']);
      const prefix = typeof g.commitMessagePrefix === 'string' ? g.commitMessagePrefix : 'content: ';
      const message = prefix + (summary || 'update library');
      try {
        await this._git(['commit', '-m', message]);
        committed = true;
      } catch (e) {
        const msg = scrub(e && e.message ? e.message : String(e), g.token);
        if (!/nothing to commit/i.test(msg)) {
          if (/Please tell me who you are|unable to auto-detect email address/i.test(msg)) {
            return { committed: false, pushed: false, error: 'Git user identity is not configured. Run: git config --global user.name "Name" && git config --global user.email "you@example.com"' };
          }
          return { committed: false, pushed: false, error: msg };
        }
      }
    }

    const localHead = (await this._git(['rev-parse', '--short', 'HEAD'])).stdout || null;

    // 2. Compare with GitHub (best effort) — refuse to push over remote work.
    await this._fetch(g, branch);
    let tracking = false;
    let ahead = null;
    let behind = null;
    try {
      const t = await this._git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`]);
      if (t.stdout) {
        tracking = true;
        const cnt = await this._git(['rev-list', '--left-right', '--count', `origin/${branch}...HEAD`]);
        const parts = cnt.stdout.split(/\s+/).map(Number);
        behind = parts[0] || 0;
        ahead = parts[1] || 0;
      }
    } catch (e) { /* no tracking ref */ }

    if (!committed && ahead === 0) {
      return { committed: false, pushed: false, skipped: true, commit: localHead, message: 'Nothing to push — already in sync with GitHub.' };
    }
    if (behind !== null && behind > 0) {
      return { committed, pushed: false, commit: localHead, error: `GitHub has ${behind} commit(s) you do not have locally. Pull/rebase first, then push again.` };
    }
    if (!tracking && !localHead) {
      return { committed: false, pushed: false, skipped: true, message: 'No local commits to push yet.' };
    }

    // 3. Push.
    const remoteLabel = g.owner && g.repo ? `${g.owner}/${g.repo}@${branch}` : `${g.remote || 'origin'}/${branch}`;
    try {
      if (g.token) {
        if (!this._tokenReady(g)) {
          return { committed, pushed: false, commit: localHead, error: 'github.owner and github.repo must be set in config.json to push with a token.' };
        }
        await this._git(['-c', 'credential.helper=', 'push', this._tokenUrl(g), `HEAD:refs/heads/${branch}`]);
      } else {
        await this._git(['push', g.remote || 'origin', `HEAD:refs/heads/${branch}`]);
      }
    } catch (e) {
      return { committed, pushed: false, commit: localHead, error: scrub(e && e.message ? e.message : String(e), g.token) };
    }

    // 4. Refresh the remote-tracking ref so status() shows "in sync".
    await this._fetch(g, branch);

    return {
      committed,
      pushed: true,
      commit: localHead,
      message: `Pushed ${localHead} to ${remoteLabel}.`
    };
  }
}
