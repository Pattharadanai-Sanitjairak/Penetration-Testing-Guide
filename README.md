# Pentest Test Case Reference Library

A penetration-testing test-case reference library split into two parts:

1. **Static reference site** (read-only) — plain HTML/CSS/JS built from `data/library.json`, deployed to **GitHub Pages** by a GitHub Actions workflow. No server, no hosting cost.
2. **Local management app** — runs on `http://127.0.0.1:4310` (no login, localhost only). Full CRUD for engagement types, categories and test cases, Markdown editors with a live preview that mirrors the published page, a DeepSeek **AI Check & Review** workflow on every editor. **Save** writes `data/library.json` locally only; the top bar tracks unpushed local changes and a **Push to GitHub** button commits + pushes so the Pages workflow rebuilds the site.

All content in the library is generic reference methodology (no customer data, no real findings).

## Repo layout

```
data/library.json          library INDEX: meta + engagements/categories metadata (no test cases)
data/engagements/<ENG>/<CAT>.json   test cases of one category (one JSON per category)
site/                      static site source (index.html, app.js, site.css)
shared/                    shared between site + admin: render.js (Markdown), diff.js, theme.js, doc.css, vendor/
local/                     local management app: server.mjs, lib/{store,sync,ai,library-fs}.mjs, public/ (admin UI)
scripts/                   build.mjs (builds dist/ + search index), exports.mjs (Excel per engagement), seed.mjs, vendor.mjs, serve-dist.mjs
.github/workflows/pages.yml   build + deploy dist/ to GitHub Pages on push to main
config.example.json        template for config.json (which is gitignored)
dist/                      build output (gitignored; produced by GitHub Actions) — includes exports/<ENG>.xlsx
```

### Data layout & performance

The library is split so a visitor never downloads the whole dataset:

| File | Contents | Loaded when |
|---|---|---|
| `data/library.json` | meta + engagements + categories metadata (`caseCount`, descriptions, About This) — **no test cases** | every page (the index) |
| `data/engagements/<ENG>/<CAT>.json` | full test cases of one category | category or test-case page (cached; sidebar hover prefetches) |
| `dist/data/search.json` (built, not in `data/`) | compact search entries: ID, title, eng/cat, ≤1200-char plain-text digest per case | first time you search |

- Home and engagement pages read only the index (grows with the number of engagements/categories, not cases).
- Opening a test case fetches only its category JSON — e.g. an empty category file is ~60 bytes vs ~43 KB for the big one; the old single 51 KB `library.json` is now a 9 KB index plus per-category files.
- Search index is generated at build time and fetched lazily on the first search keystroke / search page visit.
- The admin keeps the full library in memory (local only); every save rewrites the index plus each category file atomically and deletes files for removed categories. `Push to GitHub` commits the whole `data/` tree; legacy single-file `data/library.json` is still readable and converts on first save.

## Quick start (local)

```bash
npm install
npm run seed        # optional: reset data/library.json to the sample content
npm run build       # builds the static site into dist/
npm run preview     # static site preview on http://127.0.0.1:4320
npm run admin       # local management app on http://127.0.0.1:4310
```

`npm run admin` creates `config.json` from `config.example.json` on first run.

### Windows launchers (.bat)

From the project root (double-click in Explorer or run from cmd):

- `start-admin.bat` — locates Node.js (PATH first, then common install locations — system installer, nvm-windows, scoop, volta, plus the Node bundled with Hermes under `%LOCALAPPDATA%\hermes\tools\node-*`), installs dependencies on first run, reads the port from `config.json` (default 4310), starts the local management app and opens it in your default browser.
- `start-preview.bat` — same Node discovery, builds `dist/` from the current library, then serves the static site preview on `http://127.0.0.1:4320` and opens it.

Note: on this machine Node is only inside Hermes' tools folder (not on the Windows PATH), which is why the scripts search for it — a normal Node.js LTS install from nodejs.org also works and makes `npm` available everywhere.

Notes: closing the console window (or Ctrl+C) stops the server. Set `TC_NO_BROWSER=1` first to skip the browser auto-open; the underlying Node commands accept `--open` for the same behavior (`node local/server.mjs --open`, `node scripts/serve-dist.mjs --open`). Both scripts `cd` to their own folder, so a shortcut can point at them from anywhere.

## One-time GitHub Pages setup

1. Create a GitHub repository (public for free Pages, or private on a plan that allows it).
2. Push this project to it:
   ```bash
   git remote add origin https://github.com/<owner>/<repo>.git
   git push -u origin main
   ```
3. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. The workflow runs on the first push and publishes `https://<owner>.github.io/<repo>/`.
5. Edit `config.json` so the local app can push for you:
   - `github.owner`, `github.repo`, `github.branch` (default `main`)
   - `github.repoPath` — absolute path to this working copy
   - `github.token` — optional fine-grained PAT with **Contents: Read and write** on this repo (leave empty to rely on your git credential helper / SSH remote)

Saving in the admin app never touches git. When you click **Push to GitHub**, the app commits any pending `data/library.json` change and pushes to `main`; the workflow then rebuilds and redeploys the site. The top bar chip shows whether local saves/commits are still waiting to be pushed (`● local save pending · 1 commit not pushed`), and the button shows the number of unpushed items.

## Configuration (`config.json`, gitignored)

```json
{
  "port": 4310,
  "github": {
    "repoPath": "D:/path/to/this/repo",
    "remote": "origin",
    "branch": "main",
    "owner": "your-github-username",
    "repo": "test-case-navigation",
    "token": "",
    "commitMessagePrefix": "content: "
  },
  "deepseek": {
    "apiKey": "sk-…",
    "baseUrl": "https://api.deepseek.com",
    "model": "deepseek-chat",
    "temperature": 0.2,
    "maxTokens": 4096
  }
}
```

Restart `npm run admin` after editing `config.json`. The token is only used on the `git push` command line and is scrubbed from any error surfaced to the UI or logs.

## Hierarchy and ID format

- Multiple engagement types, each with an **About This** section (rendered as category 0 on the site) and any number of custom categories.
- Test case IDs are derived, never stored: `XXXX-YYYY-1234`
  - `XXXX` engagement code (4 chars, A–Z/0–9)
  - `YYYY` category code (4 chars, A–Z/0–9)
  - `1234` auto-incrementing running number per category (0-padded), never reused after deletion
- Editing an engagement or category code rewrites the matching segment of every ID in it automatically (the editor warns how many IDs are affected).

## Static site (GitHub Pages)

- Top bar: engagement dropdown, keyword search with live dropdown, brand link.
- Index page: large search bar, engagement/category/test-case stats, engagement cards. Everything text-wise is customizable from the admin (**Site settings → Home page**): eyebrow, headline, subtitle, an optional Markdown intro card below the hero, and a toggle for the stats row. Empty fields fall back to the built-in defaults.
- Dark mode toggle (🌙/☀) in the top bar of both the site and the local admin app: `data-theme="dark"` on `<html>`, palette via CSS variables (`shared/doc.css`), choice persisted in `localStorage` (`tc-theme`), falls back to `prefers-color-scheme`, and is applied before first paint by a small inline script (no flash).
- Sidebar tree: engagements → **About This** → categories → test cases, with the active page highlighted.
- Category pages list their test cases; test case pages show Test Objectives, How to Test, Example Findings and References with previous/next paging.
- Right-hand **On this page** table of contents on engagement, category and test case pages. Section headings (Test Objectives, How to Test, Example Findings, References) are the top level; headings inside each Markdown body nest below their section by **relative depth** — whether the author wrote `##` or `###` — giving three visual levels (h1 = case title, h2 = sections, h3/h4 = authored sub-headings, indented and sized down). The current heading is highlighted as you scroll. On wide screens (≥1240px) it is a sticky column; on narrower widths or when you zoom in it collapses into a **hover drawer** at the right edge (small `≡` tab — hover to expand and read/navigate, mouse leave collapses; tap toggles it on touch devices).
- **Example Findings** section on each test case: cards with a severity pill (`Critical` / `High` / `Medium` / `Low` / `Information`), finding name and Markdown summary.
- Every engagement page has an **Export Excel checklist (.xlsx)** button. The file is generated at build time into `dist/exports/<ENG>.xlsx` with columns: `Category`, `Test Case ID`, `Test Case Name`, `Check`, `Remark` — one row per test case, a dropdown (✓ / ✗ / N/A) in `Check`, frozen header, autofilter and an Overview sheet.
- Hash routes: `#/`, `#/e/<ENG>`, `#/c/<ENG>/<CAT>`, `#/t/<ID>`, `#/search?q=…`
- Footer: `© <year> <author>` + library title (both editable in the admin dashboard under "Site settings").
- Markdown is rendered with `marked` (GFM) and sanitized with `DOMPurify`; links open in a new tab.

## Local management app

- Dashboard: engagement cards, create/delete engagement types, site settings (library title, author, and the **Home page** block: eyebrow, headline, subtitle, Markdown intro, show-stats toggle).
- Engagement editor: name, code, About This Markdown editor (split view with live preview), category list.
- Category editor: name, code (with ID-rewrite warning), description Markdown editor, and the test-case list. **+ Add test case** creates one blank case and opens it; **+ Bulk add names** opens a modal where you paste one test case name per line — all cases are created in one save (numbers continue sequentially, 500 max per batch) with only the title filled in (Test Objectives, How to Test, Example Findings and References stay blank for you to complete later by opening each case).
- Test case editor: auto ID badge, title, **Test Objectives** and **How to Test** Markdown editors (live preview per field), **Example Findings** rows (Severity dropdown Critical / High / Medium / Low / Information, finding name, summary — add/remove; a row needs both a severity and a name), structured **References** rows (Title, URL, Author, Date — add/remove), plus a **GitHub page preview** panel on the right that renders the full published page and updates as you type.
- Every save persists `data/library.json` locally (atomic write) — no git operation. The top bar chip tracks the local-vs-GitHub state (dirty save, commits not pushed, behind remote) and refreshes after each save and every 15 s. **Push to GitHub** commits the pending change and pushes; the toast reports the result and a failed push never loses the local save.
- "Push to GitHub" in the top bar commits any pending content change and pushes manually.

## DeepSeek AI Check & Review

Available in the engagement, category and test-case editors.

1. Click **✨ AI Check & Review** — the current draft is sent to `POST {baseUrl}/chat/completions` (default `https://api.deepseek.com/chat/completions`) using the configured model.
2. The model checks clarity, technical accuracy, Markdown formatting, missing steps and reference quality, and returns JSON: review notes plus **only the fields it proposes to change**.
3. The panel shows the Markdown review notes and, for each proposed field, a line diff (red = removed, green = added; unchanged runs are collapsed). References are diffed as `Title | URL | Author | Date` lines.
4. **Approve changes** applies the proposed edits into the form draft (nothing is saved yet — click **Save** afterwards). **Cancel** discards them and leaves the draft untouched.
5. If the model proposes no edits, the panel says so and only offers Close.

## Scripts

| Command | Purpose |
|---|---|
| `npm run admin` | start the local management app on `127.0.0.1:4310` |
| `start-admin.bat` | Windows: one-click start of the local management app (opens browser) |
| `start-preview.bat` | Windows: build static site + open the local preview |
| `npm run build` | build `dist/` from `data/library.json` + `site/` + `shared/` |
| `npm run preview` | build, then serve `dist/` on `127.0.0.1:4320` |
| `npm run seed` | overwrite `data/library.json` with the sample library |
| `npm run vendor` | copy `marked` + `DOMPurify` browser bundles into `shared/vendor/` |
