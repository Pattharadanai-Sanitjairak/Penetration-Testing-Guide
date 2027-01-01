/*
 * Git sync: commits data/library.json and pushes to GitHub so the Pages
 * workflow can rebuild the static site. Serialized through a promise chain
 * so concurrent saves cannot race on the git index.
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

  async _doSync(summary) {
    const cfg = this.getConfig();
    const g = cfg.github || {};
    const repoPath = g.repoPath;

    if (!repoPath) return { pushed: false, skipped: true, error: 'github.repoPath is not configured in config.json.' };
    if (!existsSync(repoPath)) return { pushed: false, error: `github.repoPath does not exist: ${repoPath}` };
    if (!existsSync(`${repoPath}/.git`)) return { pushed: false, error: `github.repoPath is not a git repository: ${repoPath}` };

    const status = await this._git(['status', '--porcelain', '--', 'data/library.json']);
    if (!status.stdout) return { pushed: false, skipped: true, message: 'No content changes to sync.' };

    await this._git(['add', '--', 'data/library.json']);

    const prefix = typeof g.commitMessagePrefix === 'string' ? g.commitMessagePrefix : 'content: ';
    const message = prefix + (summary || 'update library');

    let commit;
    try {
      commit = await this._git(['commit', '-m', message]);
    } catch (e) {
      const msg = scrub(e && e.message ? e.message : String(e), g.token);
      if (/nothing to commit/i.test(msg)) return { pushed: false, skipped: true, message: 'Nothing to commit.' };
      if (/Please tell me who you are|unable to auto-detect email address/i.test(msg)) {
        return { pushed: false, error: 'Git user identity is not configured. Run: git config --global user.name "Name" && git config --global user.email "you@example.com"' };
      }
      return { pushed: false, error: msg };
    }

    const sha = (await this._git(['rev-parse', '--short', 'HEAD'])).stdout;
    const branch = g.branch || 'main';

    if (g.autoPush === false) {
      return { committed: true, pushed: false, commit: sha, message: `Committed locally (${sha}); autoPush is disabled.` };
    }

    try {
      if (g.token) {
        if (!g.owner || !g.repo || /your-github-username/i.test(g.owner)) {
          return { committed: true, pushed: false, commit: sha, error: 'github.owner and github.repo must be set in config.json to push with a token.' };
        }
        const url = `https://x-access-token:${encodeURIComponent(g.token)}@github.com/${g.owner}/${g.repo}.git`;
        await this._git(['-c', 'credential.helper=', 'push', url, `HEAD:refs/heads/${branch}`]);
        return { committed: true, pushed: true, commit: sha, message: `Pushed ${sha} to ${g.owner}/${g.repo}@${branch}.` };
      }
      await this._git(['push', g.remote || 'origin', `HEAD:refs/heads/${branch}`]);
      return { committed: true, pushed: true, commit: sha, message: `Pushed ${sha} to ${g.remote || 'origin'}/${branch}.` };
    } catch (e) {
      return { committed: true, pushed: false, commit: sha, error: scrub(e && e.message ? e.message : String(e), g.token) };
    }
  }
}
