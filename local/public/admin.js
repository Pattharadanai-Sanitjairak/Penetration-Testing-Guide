/* Local management app: CRUD for engagements / categories / test cases,
 * Markdown editors with live GitHub-style preview, DeepSeek AI review panel,
 * and GitHub sync on save.
 */
(function () {
  'use strict';

  var TC = window.TC;
  var TCDiff = window.TCDiff;
  var esc = TC.escapeHtml;

  var FIELD_LABELS = {
    name: 'Name',
    about: 'About This',
    description: 'Description',
    title: 'Title',
    testObjectives: 'Test Objectives',
    howToTest: 'How to Test',
    exampleFindings: 'Example Findings',
    references: 'References'
  };

  var LIB = null;
  var CFG = null;
  var els = {};
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }

  /* ---------- HTTP ---------- */

  function api(path, method, body) {
    var opts = { method: method || 'GET', headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
        if (!res.ok) {
          var msg = (data && data.error) ? data.error : ('HTTP ' + res.status);
          throw new Error(msg);
        }
        return data;
      });
    });
  }

  /* ---------- Toast ---------- */

  function toast(msg, type, ms) {
    var t = els.toast;
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show ' + (type || 'ok');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, ms || (type === 'error' ? 10000 : 4500));
  }

  function pushResultToast(sync) {
    if (!sync) return;
    if (sync.error) {
      toast('Push failed: ' + sync.error, 'error', 12000);
    } else if (sync.pushed) {
      toast('Pushed to GitHub' + (sync.commit ? ' (' + sync.commit + ')' : '') + '. GitHub Actions will rebuild the Pages site.', 'ok', 6000);
    } else {
      toast(sync.message || 'Already in sync with GitHub.', 'ok', 5000);
    }
  }

  /* Mutations only persist locally; publishing happens via "Push to GitHub". */
  function applyMutation(res) {
    if (res && res.library) LIB = res.library;
    toast('Saved locally. Click “Push to GitHub” to publish to the live site.', 'ok', 4500);
    refreshStatus(false);
  }

  /* ---------- GitHub sync status ---------- */

  function refreshStatus(refresh) {
    return api('/api/sync/status' + (refresh ? '?refresh=1' : ''))
      .then(function (r) { renderSyncStatus(r && r.status); return r && r.status; })
      .catch(function (err) {
        renderSyncStatus({ configured: false, error: err && err.message ? err.message : 'status unavailable' });
      });
  }

  function renderSyncStatus(st) {
    var chip = els.syncChip;
    var btn = els.pushBtn;
    if (!chip || !btn) return;

    if (!st || st.configured === false || st.error) {
      chip.textContent = '● GitHub status unavailable';
      chip.className = 'cfg-chip off';
      chip.title = (st && st.error) || 'GitHub sync is not configured in config.json.';
      btn.textContent = 'Push to GitHub';
      btn.classList.remove('primary');
      return;
    }

    var dirty = Boolean(st.dirty);
    var ahead = typeof st.ahead === 'number' ? st.ahead : 0;
    var behind = typeof st.behind === 'number' ? st.behind : 0;
    var parts = [];
    if (dirty) parts.push('local save pending');
    if (ahead > 0) parts.push(ahead + ' commit' + (ahead === 1 ? '' : 's') + ' not pushed');
    if (!st.tracking && st.head && !dirty) parts.push('never pushed to GitHub');

    if (parts.length) {
      chip.textContent = '● ' + parts.join(' · ');
      chip.className = 'cfg-chip pending';
      chip.title = 'Local changes are not on GitHub yet — click “Push to GitHub”.';
    } else if (behind > 0) {
      chip.textContent = '↓ ' + behind + ' commit' + (behind === 1 ? '' : 's') + ' behind GitHub';
      chip.className = 'cfg-chip off';
      chip.title = 'Pull/rebase before pushing.';
    } else {
      chip.textContent = '✓ In sync with GitHub';
      chip.className = 'cfg-chip ok';
      chip.title = st.head ? ('HEAD ' + st.head + (st.subject ? ' — ' + st.subject : '')) : 'Up to date';
    }

    var pending = (dirty ? 1 : 0) + ahead;
    btn.textContent = pending > 0 ? 'Push to GitHub (' + pending + ')' : 'Push to GitHub';
    if (pending > 0) btn.classList.add('primary'); else btn.classList.remove('primary');
  }

  function busy(btn, label, promise) {
    var old = btn.innerHTML;
    btn.disabled = true;
    if (label) btn.innerHTML = label;
    promise
      .catch(function (err) { toast(err && err.message ? err.message : String(err), 'error', 10000); })
      .then(function () { btn.disabled = false; btn.innerHTML = old; });
  }

  function confirmBox(msg) { return window.confirm(msg); }

  /* ---------- Lookups ---------- */

  function findEngagement(id) {
    for (var i = 0; i < LIB.engagements.length; i++) if (LIB.engagements[i].id === id) return LIB.engagements[i];
    return null;
  }

  function findCategory(id) {
    for (var i = 0; i < LIB.engagements.length; i++) {
      var eng = LIB.engagements[i];
      for (var j = 0; j < eng.categories.length; j++) {
        if (eng.categories[j].id === id) return { eng: eng, cat: eng.categories[j] };
      }
    }
    return null;
  }

  function findCase(id) {
    for (var i = 0; i < LIB.engagements.length; i++) {
      var eng = LIB.engagements[i];
      for (var j = 0; j < eng.categories.length; j++) {
        var cat = eng.categories[j];
        for (var k = 0; k < cat.cases.length; k++) {
          if (cat.cases[k].id === id) return { eng: eng, cat: cat, tc: cat.cases[k] };
        }
      }
    }
    return null;
  }

  /* ---------- Small helpers ---------- */

  function suggestCode(name, taken) {
    taken = taken || [];
    var words = String(name || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    var base = '';
    if (words.length >= 2) base = words.map(function (w) { return w[0]; }).join('');
    if (base.length < 4 && words.length) base = words[0];
    base = base.replace(/[^A-Z0-9]/g, '');
    if (base.length < 4) base = (base + 'CODE').slice(0, 4);
    base = base.slice(0, 4);
    var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    var code = base;
    var i = 0;
    while (taken.indexOf(code) !== -1 && i < alphabet.length) {
      code = base.slice(0, 3) + alphabet[i];
      i++;
    }
    return code;
  }

  function upperCodeInput(input) {
    input.addEventListener('input', function () {
      this.value = this.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });
  }

  /* ---------- Markdown editor component (textarea + live preview) ---------- */

  function createMdEditor(opts) {
    opts = opts || {};
    var wrap = document.createElement('div');
    wrap.className = 'field md-field';
    wrap.innerHTML =
      '<div class="field-head"><label>' + esc(opts.label || '') + '</label>' +
      (opts.hint ? '<span class="hint">' + esc(opts.hint) + '</span>' : '') + '</div>' +
      '<div class="md-editor">' +
        '<div class="md-col"><div class="md-col-head">Markdown</div>' +
        '<textarea class="md-input" spellcheck="false" placeholder="' + esc(opts.placeholder || '') + '"></textarea></div>' +
        '<div class="md-col"><div class="md-col-head">Live preview</div>' +
        '<div class="md-preview markdown-body"></div></div>' +
      '</div>';

    var ta = wrap.querySelector('textarea');
    var prev = wrap.querySelector('.md-preview');
    ta.value = opts.value || '';
    var timer = null;

    function refresh() {
      prev.innerHTML = TC.renderMarkdown(ta.value) || '<p class="muted">Nothing to preview yet.</p>';
    }
    ta.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(refresh, 120);
    });
    refresh();

    return {
      el: wrap,
      textarea: ta,
      getValue: function () { return ta.value; },
      setValue: function (v) { ta.value = v == null ? '' : String(v); refresh(); },
      refresh: refresh
    };
  }

  /* ---------- Modal ---------- */

  function openModal(opts) {
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML =
      '<div class="modal" role="dialog" aria-modal="true">' +
        '<header class="modal-head"><h2>' + esc(opts.title) + '</h2><button class="icon-btn" data-close type="button" title="Close">✕</button></header>' +
        '<div class="modal-body"></div>' +
        '<footer class="modal-foot">' +
          '<button class="btn ghost" data-close type="button">Cancel</button>' +
          '<button class="btn primary" data-submit type="button">' + esc(opts.submitLabel || 'Create') + '</button>' +
        '</footer>' +
      '</div>';

    overlay.querySelector('.modal-body').appendChild(opts.body);

    function close() {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);

    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', close); });

    var submitBtn = overlay.querySelector('[data-submit]');
    submitBtn.addEventListener('click', function () {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Working…';
      Promise.resolve()
        .then(function () { return opts.onSubmit(close); })
        .catch(function (err) {
          toast(err && err.message ? err.message : String(err), 'error', 10000);
        })
        .then(function () {
          submitBtn.disabled = false;
          submitBtn.textContent = opts.submitLabel || 'Create';
        });
    });

    document.body.appendChild(overlay);
    var first = overlay.querySelector('input, textarea');
    if (first) first.focus();
    return { close: close, el: overlay };
  }

  /* ---------- AI review ---------- */

  function runAiReview(btn, opts) {
    if (!CFG.deepseek.hasKey) {
      toast('DeepSeek API key is not configured. Add deepseek.apiKey to config.json and restart the admin server.', 'warn', 8000);
      return;
    }
    var snapshot = opts.getDraft();
    var original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>Reviewing…';

    api('/api/ai/review', 'POST', { type: opts.type, draft: snapshot, context: opts.context || {} })
      .then(function (res) { renderAiPanel(opts, snapshot, res); })
      .catch(function (err) { toast('AI review failed: ' + err.message, 'error', 12000); })
      .then(function () { btn.disabled = false; btn.innerHTML = original; });
  }

  function renderAiPanel(opts, snapshot, res) {
    var slot = opts.slot;
    var changes = res.changes || {};
    var keys = Object.keys(changes);

    var html = '<section class="ai-panel">' +
      '<div class="ai-head"><div class="ai-head-left"><span class="ai-badge">AI</span>' +
      '<h3>Review complete</h3><span class="ai-model">' + esc(res.model || '') + '</span></div>' +
      '<button class="icon-btn" data-act="cancel" type="button" title="Dismiss">✕</button></div>' +
      '<div class="ai-notes markdown-body">' + TC.renderMarkdown(res.notes || '') + '</div>';

    if (!keys.length) {
      html += '<p class="ai-nochange">✓ No changes proposed — the draft passed review.</p>';
    } else {
      html += '<div class="ai-changes-head">Proposed changes (' + keys.length + ' field' + (keys.length === 1 ? '' : 's') + ')</div>';
      keys.forEach(function (key) {
        var before, after;
        if (key === 'references') {
          before = TCDiff.refsToText(snapshot.references);
          after = TCDiff.refsToText(changes.references);
        } else if (key === 'exampleFindings') {
          before = TCDiff.findingsToText(snapshot.exampleFindings);
          after = TCDiff.findingsToText(changes.exampleFindings);
        } else {
          before = snapshot[key] == null ? '' : String(snapshot[key]);
          after = changes[key] == null ? '' : String(changes[key]);
        }
        html += '<div class="ai-change"><h4>' + esc(FIELD_LABELS[key] || key) + '</h4>' +
          TCDiff.renderHtml(before, after) + '</div>';
      });
    }

    html += '<div class="ai-actions">' +
      (keys.length ? '<button class="btn primary" data-act="approve" type="button">Approve changes</button>' : '') +
      '<button class="btn ghost" data-act="cancel" type="button">' + (keys.length ? 'Cancel' : 'Close') + '</button>' +
      (keys.length ? '<span class="ai-hint">Approve applies the edits to this form. Nothing is saved until you click Save.</span>' : '') +
      '</div></section>';

    slot.innerHTML = html;

    slot.querySelectorAll('[data-act="cancel"]').forEach(function (b) {
      b.addEventListener('click', function () { slot.innerHTML = ''; });
    });

    var approveBtn = slot.querySelector('[data-act="approve"]');
    if (approveBtn) {
      approveBtn.addEventListener('click', function () {
        try {
          opts.applyChanges(changes);
        } catch (e) {
          toast('Could not apply changes: ' + (e && e.message ? e.message : String(e)), 'error');
          return;
        }
        slot.innerHTML = '';
        toast('AI changes applied to the draft. Review them, then click Save.', 'ok');
      });
    }
  }

  /* ---------- Sidebar navigation ---------- */

  function renderNav(activeKey) {
    var html = '<a class="nav-item' + (activeKey === 'dashboard' ? ' active' : '') + '" href="#/"><span>Engagement types</span></a>';
    if (!LIB.engagements.length) html += '<div class="nav-empty">No engagement types yet.</div>';

    LIB.engagements.forEach(function (eng) {
      html += '<div class="nav-group-title">' + esc(eng.code) + '</div>';
      html += '<a class="nav-item' + (activeKey === 'eng:' + eng.id ? ' active' : '') + '" href="#/e/' + esc(eng.id) + '">' +
        '<span>' + esc(eng.name) + '</span></a>';
      eng.categories.forEach(function (cat) {
        html += '<div class="nav-sub">';
        html += '<a class="nav-item nav-cat' + (activeKey === 'cat:' + cat.id ? ' active' : '') + '" href="#/c/' + esc(cat.id) + '">' +
          '<span>' + esc(cat.code + ' — ' + cat.name) + '</span></a>';
        cat.cases.forEach(function (tc) {
          html += '<a class="nav-item nav-case' + (activeKey === 'case:' + tc.id ? ' active' : '') + '" href="#/t/' + esc(tc.id) + '">' +
            '<span class="nav-case-id">' + esc(TC.caseDisplayId(eng.code, cat.code, tc.number)) + '</span>' +
            '<span>' + esc(tc.title || 'Untitled') + '</span></a>';
        });
        html += '</div>';
      });
    });
    els.nav.innerHTML = html;
  }

  /* ---------- Routing ---------- */

  function route() {
    var raw = location.hash.replace(/^#\/?/, '');
    var parts = raw.split('/').filter(Boolean);
    window.scrollTo(0, 0);

    if (!parts.length) return renderDashboard();
    if (parts[0] === 'e' && parts[1]) return renderEngagementEditor(parts[1]);
    if (parts[0] === 'c' && parts[1]) return renderCategoryEditor(parts[1]);
    if (parts[0] === 't' && parts[1]) return renderCaseEditor(parts[1]);
    return renderDashboard();
  }

  function renderMissing(msg) {
    renderNav('');
    els.main.innerHTML = '<div class="empty-state"><h3>' + esc(msg) + '</h3><p>It may have been deleted.</p>' +
      '<a class="btn primary" href="#/">Back to engagements</a></div>';
  }

  /* ---------- Dashboard ---------- */

  var DEFAULT_HOME = {
    eyebrow: 'Penetration Testing Reference Library',
    headline: 'Find the right test case, fast.',
    subtitle: 'A curated library of reference test cases, organized by engagement type and category. Search by ID, title, or keyword.'
  };

  function renderDashboard() {
    renderNav('dashboard');
    var home = (LIB.meta && LIB.meta.home && typeof LIB.meta.home === 'object') ? LIB.meta.home : {};

    var cards = LIB.engagements.map(function (eng) {
      var cases = 0;
      eng.categories.forEach(function (c) { cases += c.cases.length; });
      return '<div class="admin-card">' +
        '<div class="admin-card-top"><span class="id-badge">' + esc(eng.code) + '</span>' +
        '<span class="muted">' + eng.categories.length + ' categor' + (eng.categories.length === 1 ? 'y' : 'ies') +
        ' · ' + cases + ' test case' + (cases === 1 ? '' : 's') + '</span></div>' +
        '<h3>' + esc(eng.name) + '</h3>' +
        '<p class="card-desc">' + esc(TC.mdExcerpt(eng.about, 150) || 'No description yet.') + '</p>' +
        '<div class="card-actions">' +
        '<a class="btn small primary" href="#/e/' + esc(eng.id) + '">Edit</a>' +
        '<button class="btn small danger" data-del-eng="' + esc(eng.id) + '">Delete</button>' +
        '</div></div>';
    }).join('');

    els.main.innerHTML =
      '<div class="page-head"><div>' +
        '<h1>Engagement types</h1>' +
        '<p class="page-sub">Everything published to the GitHub Pages site is built from this library. <strong>Save</strong> stores your changes locally only — click <strong>Push to GitHub</strong> when you are ready to publish; GitHub Actions then rebuilds the Pages site.</p>' +
      '</div><button class="btn primary" id="newEngBtn" type="button">+ New engagement type</button></div>' +
      (cards
        ? '<div class="card-grid">' + cards + '</div>'
        : '<div class="empty-state"><h3>No engagement types yet</h3><p>Create your first engagement type — for example “Web Application Penetration Testing”.</p>' +
          '<button class="btn primary" id="newEngBtn2" type="button">+ New engagement type</button></div>') +
      '<div class="site-settings">' +
        '<h2>Site settings</h2>' +
        '<p class="page-sub">Shown on the published GitHub Pages site — page titles and the footer copyright line.</p>' +
        '<div class="settings-grid">' +
          '<div class="field"><label for="metaTitle">Library title</label><input id="metaTitle" type="text" value="' + esc(LIB.meta.title || '') + '"></div>' +
          '<div class="field"><label for="metaAuthor">Author / copyright holder</label><input id="metaAuthor" type="text" value="' + esc(LIB.meta.author || '') + '"></div>' +
        '</div>' +
        '<h3 class="settings-subhead">Home page (index)</h3>' +
        '<p class="page-sub">Customize the landing page. Leave a field empty to fall back to the default text.</p>' +
        '<div class="field"><div class="field-head"><label for="homeEyebrow">Eyebrow</label><span class="hint">Small label above the headline</span></div>' +
        '<input id="homeEyebrow" type="text" maxlength="80" placeholder="' + esc(DEFAULT_HOME.eyebrow) + '" value="' + esc(home.eyebrow || '') + '"></div>' +
        '<div class="field"><div class="field-head"><label for="homeHeadline">Headline</label><span class="hint">Large hero title</span></div>' +
        '<input id="homeHeadline" type="text" maxlength="160" placeholder="' + esc(DEFAULT_HOME.headline) + '" value="' + esc(home.headline || '') + '"></div>' +
        '<div class="field"><div class="field-head"><label for="homeSubtitle">Subtitle</label><span class="hint">Short description under the headline</span></div>' +
        '<textarea id="homeSubtitle" rows="2" maxlength="400" placeholder="' + esc(DEFAULT_HOME.subtitle) + '">' + esc(home.subtitle || '') + '</textarea></div>' +
        '<div id="homeIntroHost"></div>' +
        '<label class="check-row"><input type="checkbox" id="homeShowStats"' + (home.showStats !== false ? ' checked' : '') + '> Show stats (engagement types / categories / test cases) on the home page</label>' +
        '<div style="margin-top:12px"><button class="btn small primary" id="saveMetaBtn" type="button">Save site settings</button></div>' +
      '</div>';

    var introEditor = createMdEditor({
      label: 'Home intro (optional, Markdown)',
      hint: 'Rendered in a card below the hero search on the index page',
      value: home.intro || '',
      placeholder: 'Welcome to the library…'
    });
    $('homeIntroHost').appendChild(introEditor.el);

    var openNew = function () { openNewEngagementModal(); };
    if ($('newEngBtn')) $('newEngBtn').addEventListener('click', openNew);
    if ($('newEngBtn2')) $('newEngBtn2').addEventListener('click', openNew);

    els.main.querySelectorAll('[data-del-eng]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var eng = findEngagement(btn.getAttribute('data-del-eng'));
        if (!eng) return;
        var n = 0;
        eng.categories.forEach(function (c) { n += c.cases.length; });
        if (!confirmBox('Delete engagement type "' + eng.name + '" with ' + eng.categories.length + ' categories and ' + n + ' test cases?')) return;
        busy(btn, '…', api('/api/engagements/' + eng.id, 'DELETE').then(function (res) { applyMutation(res); route(); }));
      });
    });

    $('saveMetaBtn').addEventListener('click', function () {
      var payload = {
        title: $('metaTitle').value.trim(),
        author: $('metaAuthor').value.trim(),
        home: {
          eyebrow: $('homeEyebrow').value.trim(),
          headline: $('homeHeadline').value.trim(),
          subtitle: $('homeSubtitle').value.trim(),
          intro: introEditor.getValue(),
          showStats: $('homeShowStats').checked
        }
      };
      busy(this, 'Saving…', api('/api/meta', 'PUT', payload).then(function (res) {
        applyMutation(res);
        document.title = (LIB.meta.title || 'Test Case Library') + ' — Management';
        els.brandTitle.textContent = LIB.meta.title || 'Test Case Library';
      }));
    });
  }

  function openNewEngagementModal() {
    var body = document.createElement('div');
    body.innerHTML =
      '<div class="field"><label for="mEngName">Name</label><input id="mEngName" type="text" placeholder="e.g. Web Application Penetration Testing"></div>' +
      '<div class="field"><div class="field-head"><label for="mEngCode">Code</label><span class="hint">XXXX — 4 uppercase letters/digits, auto-suggested from the name</span></div>' +
      '<input id="mEngCode" type="text" maxlength="4" class="code-input" autocomplete="off"></div>' +
      '<div id="mAboutHost"></div>';

    var about = createMdEditor({ label: 'About This', hint: 'Markdown — shown as “About This” (category 0) on the site', value: '' });
    body.querySelector('#mAboutHost').appendChild(about.el);

    var nameInput = body.querySelector('#mEngName');
    var codeInput = body.querySelector('#mEngCode');
    var codeTouched = false;
    upperCodeInput(codeInput);
    codeInput.addEventListener('input', function () { codeTouched = true; });
    nameInput.addEventListener('input', function () {
      if (!codeTouched) codeInput.value = suggestCode(nameInput.value, LIB.engagements.map(function (e) { return e.code; }));
    });

    openModal({
      title: 'New engagement type',
      body: body,
      submitLabel: 'Create engagement',
      onSubmit: function (close) {
        return api('/api/engagements', 'POST', {
          name: nameInput.value.trim(),
          code: codeInput.value.trim(),
          about: about.getValue()
        }).then(function (res) {
          applyMutation(res);
          close();
          location.hash = '#/e/' + res.item.id;
        });
      }
    });
  }

  /* ---------- Engagement editor ---------- */

  function renderEngagementEditor(id) {
    var eng = findEngagement(id);
    if (!eng) return renderMissing('Engagement not found');
    renderNav('eng:' + eng.id);

    els.main.innerHTML =
      '<div class="page-head"><div>' +
        '<nav class="crumbs"><a href="#/">Engagements</a><span>/</span><span>' + esc(eng.code) + '</span></nav>' +
        '<h1>Edit engagement type</h1>' +
      '</div><div class="head-actions">' +
        '<button class="btn ai" id="aiBtn" type="button">✨ AI Check &amp; Review</button>' +
        '<button class="btn primary" id="saveBtn" type="button">Save</button>' +
        '<button class="btn danger-ghost" id="delBtn" type="button">Delete</button>' +
      '</div></div>' +
      '<div id="aiSlot"></div>' +
      '<div class="editor-form">' +
        '<div class="field"><label for="engName">Name</label><input id="engName" type="text"></div>' +
        '<div class="field"><div class="field-head"><label for="engCode">Code</label>' +
        '<span class="hint">XXXX — 4 uppercase letters/digits, first segment of every test case ID</span></div>' +
        '<input id="engCode" type="text" maxlength="4" class="code-input" autocomplete="off"></div>' +
        '<div id="aboutHost"></div>' +
        '<p class="field-note" id="codeNote"></p>' +
      '</div>' +
      '<div class="section-block">' +
        '<div class="section-head"><h2>Categories</h2><button class="btn small" id="addCatBtn" type="button">+ Add category</button></div>' +
        '<div id="catList"></div>' +
      '</div>';

    var nameInput = $('engName');
    var codeInput = $('engCode');
    nameInput.value = eng.name || '';
    codeInput.value = eng.code || '';
    upperCodeInput(codeInput);

    var aboutEditor = createMdEditor({
      label: 'About This',
      hint: 'Markdown — rendered as “About This” (category 0) on the site',
      value: eng.about || ''
    });
    $('aboutHost').appendChild(aboutEditor.el);

    function collectDraft() {
      return { name: nameInput.value.trim(), code: codeInput.value.trim(), about: aboutEditor.getValue() };
    }

    function updateCodeNote() {
      var n = 0;
      eng.categories.forEach(function (c) { n += c.cases.length; });
      var note = $('codeNote');
      note.textContent = 'Changing the engagement code rewrites the first segment of ' + n + ' test case ID' + (n === 1 ? '' : 's') + '.';
      note.className = 'field-note' + (codeInput.value !== eng.code ? ' warn' : '');
    }
    codeInput.addEventListener('input', updateCodeNote);
    updateCodeNote();

    function renderCatList() {
      if (!eng.categories.length) {
        $('catList').innerHTML = '<p class="list-empty">No categories yet. Add the first category to start writing test cases.</p>';
        return;
      }
      $('catList').innerHTML = eng.categories.map(function (cat) {
        return '<div class="list-row">' +
          '<span class="code-chip">' + esc(cat.code) + '</span>' +
          '<span class="list-title">' + esc(cat.name) + '</span>' +
          '<span class="muted">' + cat.cases.length + ' test case' + (cat.cases.length === 1 ? '' : 's') + '</span>' +
          '<a class="btn small" href="#/c/' + esc(cat.id) + '">Edit</a>' +
          '<button class="btn small danger" data-del-cat="' + esc(cat.id) + '" type="button">Delete</button>' +
          '</div>';
      }).join('');
    }
    renderCatList();

    $('catList').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-del-cat]') : null;
      if (!btn) return;
      var cid = btn.getAttribute('data-del-cat');
      var cat = eng.categories.find(function (c) { return c.id === cid; });
      if (!cat) return;
      if (!confirmBox('Delete category "' + cat.name + '" and its ' + cat.cases.length + ' test case(s)?')) return;
      busy(btn, '…', api('/api/categories/' + cat.id, 'DELETE').then(function (res) { applyMutation(res); route(); }));
    });

    $('addCatBtn').addEventListener('click', function () { openNewCategoryModal(eng); });

    $('saveBtn').addEventListener('click', function () {
      var d = collectDraft();
      if (!d.name) { toast('Name is required.', 'warn'); nameInput.focus(); return; }
      busy(this, 'Saving…', api('/api/engagements/' + eng.id, 'PUT', d).then(function (res) {
        applyMutation(res);
        route();
      }));
    });

    $('delBtn').addEventListener('click', function () {
      var n = 0;
      eng.categories.forEach(function (c) { n += c.cases.length; });
      if (!confirmBox('Delete engagement type "' + eng.name + '" with ' + eng.categories.length + ' categories and ' + n + ' test cases?')) return;
      busy(this, 'Deleting…', api('/api/engagements/' + eng.id, 'DELETE').then(function (res) {
        applyMutation(res);
        location.hash = '#/';
      }));
    });

    $('aiBtn').addEventListener('click', function () {
      runAiReview(this, {
        type: 'engagement',
        slot: $('aiSlot'),
        context: { code: eng.code },
        getDraft: collectDraft,
        applyChanges: function (changes) {
          if ('name' in changes) nameInput.value = changes.name;
          if ('about' in changes) aboutEditor.setValue(changes.about);
        }
      });
    });
  }

  function openNewCategoryModal(eng) {
    var body = document.createElement('div');
    body.innerHTML =
      '<div class="field"><label for="mCatName">Name</label><input id="mCatName" type="text" placeholder="e.g. Authentication Testing"></div>' +
      '<div class="field"><div class="field-head"><label for="mCatCode">Code</label>' +
      '<span class="hint">YYYY — 4 uppercase letters/digits, middle segment of test case IDs</span></div>' +
      '<input id="mCatCode" type="text" maxlength="4" class="code-input" autocomplete="off"></div>' +
      '<div id="mDescHost"></div>';

    var desc = createMdEditor({ label: 'Description', hint: 'Markdown — shown at the top of the category page', value: '' });
    body.querySelector('#mDescHost').appendChild(desc.el);

    var nameInput = body.querySelector('#mCatName');
    var codeInput = body.querySelector('#mCatCode');
    var codeTouched = false;
    upperCodeInput(codeInput);
    codeInput.addEventListener('input', function () { codeTouched = true; });
    nameInput.addEventListener('input', function () {
      if (!codeTouched) codeInput.value = suggestCode(nameInput.value, eng.categories.map(function (c) { return c.code; }));
    });

    openModal({
      title: 'New category in ' + eng.code + ' — ' + eng.name,
      body: body,
      submitLabel: 'Create category',
      onSubmit: function (close) {
        return api('/api/engagements/' + eng.id + '/categories', 'POST', {
          name: nameInput.value.trim(),
          code: codeInput.value.trim(),
          description: desc.getValue()
        }).then(function (res) {
          applyMutation(res);
          close();
          location.hash = '#/c/' + res.item.id;
        });
      }
    });
  }

  /* ---------- Category editor ---------- */

  function renderCategoryEditor(id) {
    var hit = findCategory(id);
    if (!hit) return renderMissing('Category not found');
    var eng = hit.eng;
    var cat = hit.cat;
    renderNav('cat:' + cat.id);

    els.main.innerHTML =
      '<div class="page-head"><div>' +
        '<nav class="crumbs"><a href="#/">Engagements</a><span>/</span>' +
        '<a href="#/e/' + esc(eng.id) + '">' + esc(eng.name) + '</a><span>/</span>' +
        '<span>' + esc(eng.code + '-' + cat.code) + '</span></nav>' +
        '<h1>Edit category</h1>' +
      '</div><div class="head-actions">' +
        '<button class="btn ai" id="aiBtn" type="button">✨ AI Check &amp; Review</button>' +
        '<button class="btn primary" id="saveBtn" type="button">Save</button>' +
        '<button class="btn danger-ghost" id="delBtn" type="button">Delete</button>' +
      '</div></div>' +
      '<div id="aiSlot"></div>' +
      '<div class="editor-form">' +
        '<div class="field"><label for="catName">Name</label><input id="catName" type="text"></div>' +
        '<div class="field"><div class="field-head"><label for="catCode">Code</label>' +
        '<span class="hint">YYYY — 4 uppercase letters/digits, middle segment of every test case ID</span></div>' +
        '<input id="catCode" type="text" maxlength="4" class="code-input" autocomplete="off"></div>' +
        '<div id="descHost"></div>' +
        '<p class="field-note" id="codeNote"></p>' +
      '</div>' +
      '<div class="section-block">' +
        '<div class="section-head"><h2>Test cases</h2><div class="section-actions">' +
        '<button class="btn small" id="addCaseBtn" type="button">+ Add test case</button>' +
        '<button class="btn small" id="bulkAddBtn" type="button">+ Bulk add names</button>' +
        '</div></div>' +
        '<div id="caseList"></div>' +
      '</div>';

    var nameInput = $('catName');
    var codeInput = $('catCode');
    nameInput.value = cat.name || '';
    codeInput.value = cat.code || '';
    upperCodeInput(codeInput);

    var descEditor = createMdEditor({
      label: 'Description',
      hint: 'Markdown — shown at the top of the category page',
      value: cat.description || ''
    });
    $('descHost').appendChild(descEditor.el);

    function collectDraft() {
      return { name: nameInput.value.trim(), code: codeInput.value.trim(), description: descEditor.getValue() };
    }

    function updateCodeNote() {
      var n = cat.cases.length;
      var note = $('codeNote');
      note.textContent = 'Changing the category code rewrites the middle segment of ' + n + ' test case ID' + (n === 1 ? '' : 's') + '.';
      note.className = 'field-note' + (codeInput.value !== cat.code ? ' warn' : '');
    }
    codeInput.addEventListener('input', updateCodeNote);
    updateCodeNote();

    function renderCaseList() {
      if (!cat.cases.length) {
        $('caseList').innerHTML = '<p class="list-empty">No test cases yet. Click “Add test case” to create the first one — its ID is generated automatically.</p>';
        return;
      }
      $('caseList').innerHTML = cat.cases.map(function (tc) {
        var displayId = TC.caseDisplayId(eng.code, cat.code, tc.number);
        return '<div class="list-row">' +
          '<span class="id-badge sm">' + esc(displayId) + '</span>' +
          '<span class="list-title">' + esc(tc.title || 'Untitled test case') + '</span>' +
          '<a class="btn small" href="#/t/' + esc(tc.id) + '">Edit</a>' +
          '<button class="btn small danger" data-del-case="' + esc(tc.id) + '" type="button">Delete</button>' +
          '</div>';
      }).join('');
    }
    renderCaseList();

    $('caseList').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-del-case]') : null;
      if (!btn) return;
      var tid = btn.getAttribute('data-del-case');
      var tc = cat.cases.find(function (c) { return c.id === tid; });
      if (!tc) return;
      var displayId = TC.caseDisplayId(eng.code, cat.code, tc.number);
      if (!confirmBox('Delete test case ' + displayId + ' "' + (tc.title || '') + '"?\n\nThe number ' + displayId + ' will not be reused.')) return;
      busy(btn, '…', api('/api/cases/' + tc.id, 'DELETE').then(function (res) { applyMutation(res); route(); }));
    });

    $('addCaseBtn').addEventListener('click', function () {
      busy(this, 'Creating…', api('/api/categories/' + cat.id + '/cases', 'POST', {
        title: 'Untitled test case',
        testObjectives: '',
        howToTest: '',
        references: []
      }).then(function (res) {
        applyMutation(res);
        location.hash = '#/t/' + res.item.id;
      }));
    });

    $('bulkAddBtn').addEventListener('click', function () {
      var body = document.createElement('div');
      body.innerHTML =
        '<div class="field"><div class="field-head"><label for="bulkTitles">Test case names — one per line</label>' +
        '<span class="hint">Empty lines ignored · max 200 characters per name · up to 500 at once</span></div>' +
        '<textarea id="bulkTitles" rows="10" spellcheck="false" placeholder="Testing for SQL injection in the login form&#10;Testing for stored XSS in profile fields&#10;Testing for IDOR on invoice downloads"></textarea>' +
        '<p class="field-note" id="bulkNote"></p></div>';
      var ta = body.querySelector('#bulkTitles');
      var note = body.querySelector('#bulkNote');

      function names() {
        return ta.value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
      }
      function updateNote() {
        var n = names().length;
        note.textContent = (n
          ? n + ' test case' + (n === 1 ? '' : 's') + ' will be added'
          : 'No names yet') +
          ' — only the name is filled in. Test Objectives, How to Test, Example Findings and References start blank; open each case afterwards to fill them in.';
      }
      ta.addEventListener('input', updateNote);
      updateNote();

      openModal({
        title: 'Bulk add test cases to ' + eng.code + '-' + cat.code,
        body: body,
        submitLabel: 'Add test cases',
        onSubmit: function (close) {
          var titles = names();
          if (!titles.length) { toast('Enter at least one test case name (one per line).', 'warn', 5000); ta.focus(); return Promise.resolve(); }
          return api('/api/categories/' + cat.id + '/cases/bulk', 'POST', { titles: titles }).then(function (res) {
            applyMutation(res);
            close();
            var added = res.items ? res.items.length : titles.length;
            var first = res.items && res.items[0];
            var last = res.items && res.items[res.items.length - 1];
            var range = (first && last)
              ? TC.caseDisplayId(eng.code, cat.code, first.number) + (first.number !== last.number ? ' – ' + TC.caseDisplayId(eng.code, cat.code, last.number) : '')
              : '';
            toast('Added ' + added + ' test case' + (added === 1 ? '' : 's') + (range ? ' (' + range + ')' : '') + '. Names only — open each case to fill in the details.', 'ok', 8000);
            route();
          });
        }
      });
    });

    $('saveBtn').addEventListener('click', function () {
      var d = collectDraft();
      if (!d.name) { toast('Name is required.', 'warn'); nameInput.focus(); return; }
      busy(this, 'Saving…', api('/api/categories/' + cat.id, 'PUT', d).then(function (res) {
        applyMutation(res);
        route();
      }));
    });

    $('delBtn').addEventListener('click', function () {
      if (!confirmBox('Delete category "' + cat.name + '" and its ' + cat.cases.length + ' test case(s)?')) return;
      busy(this, 'Deleting…', api('/api/categories/' + cat.id, 'DELETE').then(function (res) {
        applyMutation(res);
        location.hash = '#/e/' + eng.id;
      }));
    });

    $('aiBtn').addEventListener('click', function () {
      runAiReview(this, {
        type: 'category',
        slot: $('aiSlot'),
        context: { engagement: eng.name, code: eng.code + '-' + cat.code },
        getDraft: collectDraft,
        applyChanges: function (changes) {
          if ('name' in changes) nameInput.value = changes.name;
          if ('description' in changes) descEditor.setValue(changes.description);
        }
      });
    });
  }

  /* ---------- Test case editor ---------- */

  function renderCaseEditor(id) {
    var hit = findCase(id);
    if (!hit) return renderMissing('Test case not found');
    var eng = hit.eng;
    var cat = hit.cat;
    var tc = hit.tc;
    renderNav('case:' + tc.id);

    var displayId = TC.caseDisplayId(eng.code, cat.code, tc.number);

    els.main.innerHTML =
      '<div class="page-head"><div>' +
        '<nav class="crumbs"><a href="#/">Engagements</a><span>/</span>' +
        '<a href="#/e/' + esc(eng.id) + '">' + esc(eng.name) + '</a><span>/</span>' +
        '<a href="#/c/' + esc(cat.id) + '">' + esc(cat.name) + '</a></nav>' +
        '<h1>Edit test case</h1>' +
      '</div><div class="head-actions">' +
        '<button class="btn ai" id="aiBtn" type="button">✨ AI Check &amp; Review</button>' +
        '<button class="btn primary" id="saveBtn" type="button">Save</button>' +
        '<button class="btn danger-ghost" id="delBtn" type="button">Delete</button>' +
      '</div></div>' +
      '<div id="aiSlot"></div>' +
      '<div class="case-editor">' +
        '<div class="case-editor-form">' +
          '<div class="field"><div class="field-head"><label>Test case ID</label><span class="hint">auto-generated — XXXX-YYYY-1234</span></div>' +
          '<div><span class="id-badge" id="tcIdBadge">' + esc(displayId) + '</span></div></div>' +
          '<div class="field"><label for="tcTitle">Title</label><input id="tcTitle" type="text"></div>' +
          '<div id="objHost"></div>' +
          '<div id="howHost"></div>' +
          '<div class="field">' +
            '<div class="field-head"><label>Example Findings</label><span class="hint">Severity, finding name, summary — sample findings this test case can produce</span></div>' +
            '<div id="efRows"></div>' +
            '<button class="btn small" id="addEfBtn" type="button">+ Add example finding</button>' +
          '</div>' +
          '<div class="field">' +
            '<div class="field-head"><label>References</label><span class="hint">Title, URL, Author, Date — add or remove rows</span></div>' +
            '<div id="refRows"></div>' +
            '<button class="btn small" id="addRefBtn" type="button">+ Add reference</button>' +
          '</div>' +
        '</div>' +
        '<aside class="case-editor-preview">' +
          '<div class="preview-head"><span>GitHub page preview</span><span class="hint">mirrors the published page</span></div>' +
          '<div class="page-preview"><div class="doc-page" id="pagePreview"></div></div>' +
        '</aside>' +
      '</div>';

    var titleInput = $('tcTitle');
    titleInput.value = tc.title || '';

    var objEditor = createMdEditor({
      label: 'Test Objectives',
      hint: 'Markdown — what the tester should determine or confirm',
      value: tc.testObjectives || '',
      placeholder: 'What should this test establish?'
    });
    $('objHost').appendChild(objEditor.el);

    var howEditor = createMdEditor({
      label: 'How to Test',
      hint: 'Markdown — numbered steps, commands, expected signals',
      value: tc.howToTest || '',
      placeholder: '1. Prepare…\n2. Send…\n3. Observe…'
    });
    $('howHost').appendChild(howEditor.el);

    /* ----- Example Findings rows ----- */
    var FINDING_SEVERITIES = ['Critical', 'High', 'Medium', 'Low', 'Information'];
    var efRows = $('efRows');

    function addEfRow(f) {
      f = f || {};
      var row = document.createElement('div');
      row.className = 'ef-row';
      var options = '<option value="">Severity…</option>' + FINDING_SEVERITIES.map(function (s) {
        return '<option value="' + s + '"' + (f.severity === s ? ' selected' : '') + '>' + s + '</option>';
      }).join('');
      row.innerHTML =
        '<div class="ef-line">' +
          '<select class="ef-sev" aria-label="Severity">' + options + '</select>' +
          '<input class="ef-name" type="text" placeholder="Finding name" value="' + esc(f.name || '') + '">' +
          '<button class="icon-btn ef-remove" type="button" title="Remove example finding">✕</button>' +
        '</div>' +
        '<textarea class="ef-summary" rows="2" placeholder="Summary — what the finding states, impact, evidence" spellcheck="false">' + esc(f.summary || '') + '</textarea>';
      row.querySelector('.ef-remove').addEventListener('click', function () { row.remove(); schedulePreview(); });
      row.querySelectorAll('select, input, textarea').forEach(function (inp) {
        inp.addEventListener('input', schedulePreview);
        inp.addEventListener('change', schedulePreview);
      });
      efRows.appendChild(row);
    }

    function setEfRows(findings) {
      efRows.innerHTML = '';
      (findings || []).forEach(addEfRow);
      if (!findings || !findings.length) addEfRow();
    }
    setEfRows(tc.exampleFindings || []);

    function collectFindings() {
      var out = [];
      efRows.querySelectorAll('.ef-row').forEach(function (row) {
        var f = {
          severity: row.querySelector('.ef-sev').value,
          name: row.querySelector('.ef-name').value.trim(),
          summary: row.querySelector('.ef-summary').value.trim()
        };
        if (f.severity || f.name || f.summary) out.push(f);
      });
      return out;
    }

    $('addEfBtn').addEventListener('click', function () { addEfRow(); schedulePreview(); });

    var refRows = $('refRows');

    function addRefRow(r) {
      r = r || {};
      var row = document.createElement('div');
      row.className = 'ref-row';
      row.innerHTML =
        '<input class="ref-title" type="text" placeholder="Title" value="' + esc(r.title || '') + '">' +
        '<input class="ref-url" type="text" placeholder="https://…" value="' + esc(r.url || '') + '">' +
        '<input class="ref-author" type="text" placeholder="Author" value="' + esc(r.author || '') + '">' +
        '<input class="ref-date" type="text" placeholder="Date" value="' + esc(r.date || '') + '">' +
        '<button class="icon-btn ref-remove" type="button" title="Remove reference">✕</button>';
      row.querySelector('.ref-remove').addEventListener('click', function () { row.remove(); schedulePreview(); });
      row.querySelectorAll('input').forEach(function (inp) { inp.addEventListener('input', schedulePreview); });
      refRows.appendChild(row);
    }

    function setRefRows(refs) {
      refRows.innerHTML = '';
      (refs || []).forEach(addRefRow);
      if (!refs || !refs.length) addRefRow();
    }
    setRefRows(tc.references || []);

    function collectRefs() {
      var out = [];
      refRows.querySelectorAll('.ref-row').forEach(function (row) {
        var r = {
          title: row.querySelector('.ref-title').value.trim(),
          url: row.querySelector('.ref-url').value.trim(),
          author: row.querySelector('.ref-author').value.trim(),
          date: row.querySelector('.ref-date').value.trim()
        };
        if (r.title || r.url || r.author || r.date) out.push(r);
      });
      return out;
    }

    function collectDraft() {
      return {
        title: titleInput.value.trim(),
        testObjectives: objEditor.getValue(),
        howToTest: howEditor.getValue(),
        exampleFindings: collectFindings(),
        references: collectRefs()
      };
    }

    var previewTimer = null;
    function previewNow() {
      var d = collectDraft();
      $('pagePreview').innerHTML = TC.casePageHtml({
        caseId: displayId,
        title: d.title || 'Untitled test case',
        testObjectives: d.testObjectives,
        howToTest: d.howToTest,
        exampleFindings: d.exampleFindings,
        references: d.references
      });
    }
    function schedulePreview() {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(previewNow, 140);
    }
    previewNow();

    titleInput.addEventListener('input', schedulePreview);
    objEditor.textarea.addEventListener('input', schedulePreview);
    howEditor.textarea.addEventListener('input', schedulePreview);

    $('addRefBtn').addEventListener('click', function () { addRefRow(); schedulePreview(); });

    $('saveBtn').addEventListener('click', function () {
      var d = collectDraft();
      if (!d.title) { toast('Title is required.', 'warn'); titleInput.focus(); return; }
      var bad = d.exampleFindings.filter(function (f) { return !f.severity || !f.name; })[0];
      if (bad) { toast('Each example finding needs a severity and a finding name.', 'warn', 6000); return; }
      busy(this, 'Saving…', api('/api/cases/' + tc.id, 'PUT', d).then(function (res) {
        applyMutation(res);
        route();
      }));
    });

    $('delBtn').addEventListener('click', function () {
      if (!confirmBox('Delete test case ' + displayId + ' "' + (tc.title || '') + '"?\n\nThe number ' + displayId + ' will not be reused.')) return;
      busy(this, 'Deleting…', api('/api/cases/' + tc.id, 'DELETE').then(function (res) {
        applyMutation(res);
        location.hash = '#/c/' + cat.id;
      }));
    });

    $('aiBtn').addEventListener('click', function () {
      runAiReview(this, {
        type: 'case',
        slot: $('aiSlot'),
        context: { engagement: eng.name, category: cat.name, caseId: displayId },
        getDraft: collectDraft,
        applyChanges: function (changes) {
          if ('title' in changes) titleInput.value = changes.title;
          if ('testObjectives' in changes) objEditor.setValue(changes.testObjectives);
          if ('howToTest' in changes) howEditor.setValue(changes.howToTest);
          if ('exampleFindings' in changes) setEfRows(changes.exampleFindings);
          if ('references' in changes) setRefRows(changes.references);
          previewNow();
        }
      });
    });
  }

  /* ---------- Top bar / config UI ---------- */

  function renderConfigUi() {
    els.cfgAi.textContent = 'DeepSeek: ' + (CFG.deepseek.hasKey ? CFG.deepseek.model : 'no API key');
    els.cfgAi.className = 'cfg-chip ' + (CFG.deepseek.hasKey ? 'ok' : 'off');

    var g = CFG.github || {};
    var gitOk = g.isGitRepo && g.owner && !/your-github-username/i.test(g.owner) && g.repo;
    els.cfgGit.textContent = 'GitHub: ' + (gitOk ? (g.owner + '/' + g.repo) : (g.isGitRepo ? 'repo not set' : 'not configured'));
    els.cfgGit.className = 'cfg-chip ' + (gitOk ? 'ok' : 'off');

    var warnings = [];
    if (!CFG.deepseek.hasKey) warnings.push('DeepSeek API key is missing — the AI Check & Review button is disabled. Add deepseek.apiKey to config.json and restart the admin server.');
    if (!g.isGitRepo) warnings.push('GitHub sync is not configured — set github.repoPath in config.json to the local git clone of your repository and restart.');
    else if (!g.owner || !g.repo || /your-github-username/i.test(g.owner)) warnings.push('Set github.owner and github.repo in config.json (or configure the git remote) so saves can push to GitHub.');

    if (warnings.length) {
      els.banner.hidden = false;
      els.banner.textContent = '⚠ ' + warnings.join(' ');
    } else {
      els.banner.hidden = true;
      els.banner.textContent = '';
    }
  }

  /* ---------- Init ---------- */

  function init() {
    els.nav = $('adminNav');
    els.main = $('adminMain');
    els.toast = $('toast');
    els.cfgAi = $('cfgAi');
    els.cfgGit = $('cfgGit');
    els.banner = $('configBanner');
    els.pushBtn = $('pushBtn');
    els.syncChip = $('syncChip');
    els.brandTitle = $('adminBrandTitle');

    els.pushBtn.addEventListener('click', function () {
      var btn = this;
      btn.disabled = true;
      btn.textContent = 'Pushing…';
      api('/api/sync', 'POST', { message: 'manual sync' })
        .then(function (r) {
          pushResultToast(r.sync);
          if (r.status) renderSyncStatus(r.status);
        })
        .catch(function (e) { toast('Push failed: ' + e.message, 'error', 10000); })
        .then(function () { btn.disabled = false; return refreshStatus(true); });
    });

    Promise.all([api('/api/library'), api('/api/config')])
      .then(function (results) {
        LIB = results[0];
        CFG = results[1];
        document.title = (LIB.meta.title || 'Test Case Library') + ' — Management';
        els.brandTitle.textContent = LIB.meta.title || 'Test Case Library';
        renderConfigUi();
        window.addEventListener('hashchange', route);
        route();
        refreshStatus(true);
        setInterval(function () { if (!document.hidden) refreshStatus(false); }, 15000);
        window.addEventListener('focus', function () { refreshStatus(true); });
      })
      .catch(function (err) {
        els.main.innerHTML = '<div class="empty-state"><h3>Could not load the management app</h3><p>' + esc(err.message) + '</p></div>';
      });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
