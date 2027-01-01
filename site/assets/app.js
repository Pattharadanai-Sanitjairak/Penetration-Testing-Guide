/* GitHub Pages static site: hash-routed docs SPA with lazily loaded data.
 *
 * Data files (split for page-load performance):
 *   ./data/library.json                     index — meta + engagements/categories metadata (no cases)
 *   ./data/engagements/<ENG>/<CAT>.json     test cases of one category (fetched on demand, cached)
 *   ./data/search.json                      compact search index (fetched on first search)
 */
(function () {
  'use strict';

  var TC = window.TC;
  var lib = null;                 // library index (meta + engagement/category metadata)
  var catCache = new Map();       // "ENG/CAT" -> sorted cases array
  var catPending = new Map();     // "ENG/CAT" -> in-flight promise
  var searchIndex = null;         // parsed search entries (lazy)
  var searchPromise = null;       // in-flight search index fetch
  var els = {};
  var routeSeq = 0;               // guards async route renders
  var lastCtx = null;             // last sidebar context (for re-render after data loads)

  function $(id) { return document.getElementById(id); }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' while loading ' + url);
      return r.json();
    });
  }

  /* ---------- Boot ---------- */

  function init() {
    els.sidebar = $('sidebar');
    els.main = $('main');
    els.footer = $('footer');
    els.engSelect = $('engSelect');
    els.searchInput = $('searchInput');
    els.searchDropdown = $('searchDropdown');
    els.sidebarToggle = $('sidebarToggle');
    els.brandText = $('brandText');

    els.sidebarToggle.addEventListener('click', function () {
      document.body.classList.toggle('sidebar-open');
    });

    els.engSelect.addEventListener('change', function () {
      if (this.value) location.hash = '#/e/' + encodeURIComponent(this.value);
      else location.hash = '#/';
    });

    var tocTick = false;
    window.addEventListener('scroll', function () {
      if (tocTick) return;
      tocTick = true;
      requestAnimationFrame(function () { tocTick = false; updateTocActive(); });
    }, { passive: true });

    bindSearch();

    fetchJson('./data/library.json')
      .then(function (data) {
        lib = data || {};
        lib.meta = lib.meta || {};
        lib.engagements = Array.isArray(lib.engagements) ? lib.engagements : [];
        lib.engagements.forEach(function (eng) {
          eng.categories = Array.isArray(eng.categories) ? eng.categories : [];
        });
        var title = lib.meta.title || 'Test Case Library';
        els.brandText.textContent = title;
        document.title = title;
        buildEngSelect();
        renderFooter();
        window.addEventListener('hashchange', route);
        route();
      })
      .catch(function (err) {
        els.main.innerHTML = '<div class="error-box"><h1>Failed to load library</h1><p>' +
          TC.escapeHtml(err && err.message ? err.message : String(err)) + '</p></div>';
      });
  }

  function buildEngSelect() {
    var html = '<option value="">All engagements</option>';
    lib.engagements.forEach(function (eng) {
      html += '<option value="' + TC.escapeHtml(eng.code) + '">' +
        TC.escapeHtml(eng.name) + ' (' + TC.escapeHtml(eng.code) + ')</option>';
    });
    els.engSelect.innerHTML = html;
  }

  function renderFooter() {
    var year = new Date().getFullYear();
    els.footer.innerHTML = '<span>&copy; ' + year + ' ' + TC.escapeHtml(lib.meta.author || '') +
      '. All rights reserved.</span><span class="footer-right">' + TC.escapeHtml(lib.meta.title || 'Test Case Library') + '</span>';
  }

  function setTitle(title) {
    document.title = (title ? title + ' · ' : '') + (lib.meta.title || 'Test Case Library');
  }

  /* ---------- Lazy category data ---------- */

  function catKey(engCode, catCode) {
    return String(engCode || '').toUpperCase() + '/' + String(catCode || '').toUpperCase();
  }

  function cachedCases(engCode, catCode) {
    return catCache.get(catKey(engCode, catCode)) || null;
  }

  function loadCategory(engCode, catCode) {
    var key = catKey(engCode, catCode);
    if (catCache.has(key)) return Promise.resolve(catCache.get(key));
    if (catPending.has(key)) return catPending.get(key);
    var parts = key.split('/');
    var url = './data/engagements/' + encodeURIComponent(parts[0]) + '/' + encodeURIComponent(parts[1]) + '.json';
    var p = fetchJson(url).then(function (data) {
      var cases = Array.isArray(data && data.cases) ? data.cases : [];
      cases.sort(function (a, b) { return (a.number || 0) - (b.number || 0); });
      catCache.set(key, cases);
      catPending.delete(key);
      return cases;
    }, function (err) {
      catPending.delete(key);
      throw err;
    });
    catPending.set(key, p);
    return p;
  }

  /* ---------- Lookup helpers ---------- */

  function displayId(eng, cat, tc) { return TC.caseDisplayId(eng.code, cat.code, tc.number); }

  function catCount(cat) {
    return typeof cat.caseCount === 'number' ? cat.caseCount : (cat.cases ? cat.cases.length : 0);
  }

  function engCaseCount(eng) {
    if (typeof eng.caseCount === 'number') return eng.caseCount;
    return eng.categories.reduce(function (n, c) { return n + catCount(c); }, 0);
  }

  function findEng(code) {
    code = String(code || '').toUpperCase();
    for (var i = 0; i < lib.engagements.length; i++) {
      if (String(lib.engagements[i].code).toUpperCase() === code) return lib.engagements[i];
    }
    return null;
  }

  function findCat(eng, code) {
    code = String(code || '').toUpperCase();
    for (var i = 0; i < eng.categories.length; i++) {
      if (String(eng.categories[i].code).toUpperCase() === code) return eng.categories[i];
    }
    return null;
  }

  /* Test case IDs are XXXX-YYYY-NNNN: engagement code - category code - running number. */
  function parseCaseId(id) {
    var m = /^([A-Z0-9]{4})-([A-Z0-9]{4})-(\d{1,4})$/i.exec(String(id || '').trim());
    if (!m) return null;
    return { engCode: m[1].toUpperCase(), catCode: m[2].toUpperCase(), number: parseInt(m[3], 10) };
  }

  function countCases() {
    var total = 0;
    lib.engagements.forEach(function (eng) { total += engCaseCount(eng); });
    return total;
  }

  function countCategories() {
    var total = 0;
    lib.engagements.forEach(function (eng) { total += eng.categories.length; });
    return total;
  }

  /* ---------- Search (lazy index: ./data/search.json) ---------- */

  function ensureSearchIndex() {
    if (searchIndex) return Promise.resolve(searchIndex);
    if (searchPromise) return searchPromise;
    searchPromise = fetchJson('./data/search.json').then(function (data) {
      var list = Array.isArray(data && data.entries) ? data.entries : [];
      searchIndex = list.map(function (e) {
        var plain = String(e.s || '');
        return {
          id: e.i || '',
          title: e.t || 'Untitled test case',
          engCode: e.e || '',
          engName: e.en || '',
          catCode: e.c || '',
          catName: e.cn || '',
          plain: plain,
          plainLower: plain.toLowerCase(),
          hay: ((e.i || '') + ' ' + (e.t || '') + ' ' + plain).toLowerCase()
        };
      });
      return searchIndex;
    }, function (err) {
      searchPromise = null;
      throw err;
    });
    return searchPromise;
  }

  function searchCases(query) {
    var terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length || !searchIndex) return [];
    var results = [];
    searchIndex.forEach(function (entry) {
      var ok = true, score = 0;
      for (var i = 0; i < terms.length; i++) {
        var t = terms[i];
        if (entry.hay.indexOf(t) === -1) { ok = false; break; }
        score += 1;
        if (entry.title.toLowerCase().indexOf(t) !== -1) score += 3;
        if (entry.id.toLowerCase().indexOf(t) !== -1) score += 3;
      }
      if (ok) results.push({ entry: entry, score: score });
    });
    results.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.entry.id < b.entry.id ? -1 : 1;
    });
    return results.map(function (r) { return r.entry; });
  }

  function applyMarks(escaped, terms) {
    // escaped: HTML-escaped text; terms: lower-case raw terms.
    // Highlight on the escaped string by escaping each term the same way.
    var out = escaped;
    terms.forEach(function (t) {
      var e = TC.escapeHtml(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!e) return;
      try {
        out = out.replace(new RegExp('(' + e + ')', 'gi'), '<mark>$1</mark>');
      } catch (err) { /* ignore bad pattern */ }
    });
    return out;
  }

  function highlightHtml(text, terms) {
    return applyMarks(TC.escapeHtml(text), terms);
  }

  function makeSnippet(entry, terms) {
    var lower = entry.plainLower;
    var idx = -1;
    terms.forEach(function (t) {
      var i = lower.indexOf(t);
      if (i !== -1 && (idx === -1 || i < idx)) idx = i;
    });
    if (idx === -1) idx = 0;
    var start = Math.max(0, idx - 70);
    var end = Math.min(entry.plain.length, idx + 170);
    var text = (start > 0 ? '… ' : '') + entry.plain.slice(start, end) + (end < entry.plain.length ? ' …' : '');
    return highlightHtml(text, terms);
  }

  function bindSearch() {
    var timer = null;

    els.searchInput.addEventListener('input', function () {
      var q = this.value.trim();
      clearTimeout(timer);
      timer = setTimeout(function () { showSearchDropdown(q); }, 110);
    });

    els.searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var q = this.value.trim();
        if (q) {
          hideSearchDropdown();
          location.hash = '#/search?q=' + encodeURIComponent(q);
        }
      } else if (e.key === 'Escape') {
        hideSearchDropdown();
        this.blur();
      }
    });

    document.addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('.search-wrap')) hideSearchDropdown();
    });
  }

  function hideSearchDropdown() {
    els.searchDropdown.hidden = true;
    els.searchDropdown.innerHTML = '';
  }

  function showSearchDropdown(q) {
    if (!q) { hideSearchDropdown(); return; }
    ensureSearchIndex().then(function () {
      if (els.searchInput.value.trim() !== q) return; // query changed while loading
      var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      var results = searchCases(q);
      var html = '';
      if (!results.length) {
        html = '<div class="sd-empty">No test cases match “' + TC.escapeHtml(q) + '”.</div>';
      } else {
        results.slice(0, 8).forEach(function (entry) {
          html += '<a class="sd-item" href="#/t/' + encodeURIComponent(entry.id) + '">' +
            '<span class="id-badge sm">' + highlightHtml(entry.id, terms) + '</span>' +
            '<span class="sd-title">' + highlightHtml(entry.title, terms) + '</span>' +
            '<span class="sd-meta">' + TC.escapeHtml(entry.engCode) + ' · ' + TC.escapeHtml(entry.catCode) + '</span>' +
            '</a>';
        });
        if (results.length > 8) {
          html += '<a class="sd-all" href="#/search?q=' + encodeURIComponent(q) + '">See all ' + results.length + ' results →</a>';
        }
      }
      els.searchDropdown.innerHTML = html;
      els.searchDropdown.hidden = false;
    }).catch(function () { /* search index unavailable — keep dropdown closed */ });
  }

  /* ---------- Routing ---------- */

  function parseRoute() {
    var raw = location.hash.replace(/^#\/?/, '');
    var qi = raw.indexOf('?');
    var path = qi >= 0 ? raw.slice(0, qi) : raw;
    var params = new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : '');
    var parts = path.split('/').filter(Boolean).map(function (p) {
      try { return decodeURIComponent(p); } catch (e) { return p; }
    });
    if (!parts.length) return { name: 'home' };
    if (parts[0] === 'e' && parts[1]) return { name: 'engagement', engCode: parts[1] };
    if (parts[0] === 'c' && parts[1] && parts[2]) return { name: 'category', engCode: parts[1], catCode: parts[2] };
    if (parts[0] === 't' && parts[1]) return { name: 'case', caseId: parts[1] };
    if (parts[0] === 'search') return { name: 'search', q: params.get('q') || '' };
    return { name: 'home' };
  }

  function loadingHtml(text) {
    return '<div class="loading">' + TC.escapeHtml(text || 'Loading…') + '</div>';
  }

  function renderLoadError(err) {
    els.main.innerHTML = '<div class="error-box"><h1>Could not load this page</h1><p>' +
      TC.escapeHtml(err && err.message ? err.message : String(err)) + '</p>' +
      '<a class="btn" href="#/">Back to home</a></div>';
    setTitle('Load error');
  }

  function route() {
    var seq = ++routeSeq;
    var r = parseRoute();
    document.body.classList.remove('sidebar-open');
    hideSearchDropdown();
    els.searchInput.value = '';
    window.scrollTo(0, 0);

    if (r.name === 'engagement') {
      var eng = findEng(r.engCode);
      if (!eng) return renderNotFound('Engagement type not found');
      renderSidebar({ engCode: eng.code, catId: null, caseId: null });
      renderEngagement(eng);
      els.engSelect.value = eng.code;
    } else if (r.name === 'category') {
      var eng2 = findEng(r.engCode);
      var cat2 = eng2 ? findCat(eng2, r.catCode) : null;
      if (!cat2) return renderNotFound('Category not found');
      var ctx2 = { engCode: eng2.code, catId: cat2.id, caseId: null };
      renderSidebar(ctx2);
      els.engSelect.value = eng2.code;
      setTitle(cat2.name);
      els.main.innerHTML = loadingHtml();
      loadCategory(eng2.code, cat2.code).then(function (cases) {
        if (seq !== routeSeq) return;
        cat2.cases = cases;
        renderSidebar(ctx2);
        renderCategory(eng2, cat2);
      }).catch(function (err) {
        if (seq !== routeSeq) return;
        renderLoadError(err);
      });
    } else if (r.name === 'case') {
      var parsed = parseCaseId(r.caseId);
      var eng3 = parsed ? findEng(parsed.engCode) : null;
      var cat3 = eng3 ? findCat(eng3, parsed.catCode) : null;
      if (!cat3) return renderNotFound('Test case not found');
      var ctx3 = { engCode: eng3.code, catId: cat3.id, caseId: String(r.caseId).toUpperCase() };
      renderSidebar(ctx3);
      els.engSelect.value = eng3.code;
      els.main.innerHTML = loadingHtml();
      loadCategory(eng3.code, cat3.code).then(function (cases) {
        if (seq !== routeSeq) return;
        cat3.cases = cases;
        var tc = null;
        for (var i = 0; i < cases.length; i++) {
          if (Number(cases[i].number) === parsed.number) { tc = cases[i]; break; }
        }
        if (!tc) { renderNotFound('Test case not found'); return; }
        var hitId = displayId(eng3, cat3, tc);
        ctx3.caseId = hitId;
        renderSidebar(ctx3);
        renderCase({ eng: eng3, cat: cat3, tc: tc, id: hitId });
      }).catch(function (err) {
        if (seq !== routeSeq) return;
        renderLoadError(err);
      });
    } else if (r.name === 'search') {
      renderSidebar({ engCode: null, catId: null, caseId: null });
      renderSearch(r.q, seq);
      els.engSelect.value = '';
    } else {
      renderSidebar({ engCode: null, catId: null, caseId: null });
      renderHome();
      els.engSelect.value = '';
    }
  }

  function renderNotFound(msg) {
    renderSidebar({ engCode: null, catId: null, caseId: null });
    els.main.innerHTML = '<div class="notfound"><h1>' + TC.escapeHtml(msg) + '</h1>' +
      '<p>The page you requested does not exist in this library.</p>' +
      '<a class="btn" href="#/">Back to home</a></div>';
    setTitle('Not found');
    els.engSelect.value = '';
  }

  /* ---------- Sidebar ---------- */

  function renderSidebar(ctx) {
    lastCtx = ctx;
    var html = '<nav class="tree" aria-label="Library navigation">';
    if (!lib.engagements.length) {
      html += '<p class="muted pad">No engagement types yet.</p>';
    }
    lib.engagements.forEach(function (eng) {
      var engActive = ctx.engCode === eng.code;
      html += '<details class="tree-group"' + (engActive ? ' open' : '') + '>';
      html += '<summary title="' + TC.escapeHtml(eng.name) + '"><span class="tree-label">' + TC.escapeHtml(eng.name) + '</span></summary>';
      html += '<ul class="tree-list">';
      html += '<li><a class="tree-link tree-about' + (engActive && !ctx.catId && !ctx.caseId ? ' active' : '') +
        '" href="#/e/' + encodeURIComponent(eng.code) + '">About This</a></li>';

      eng.categories.forEach(function (cat) {
        var catActive = ctx.catId === cat.id;
        html += '<li><details class="tree-cat"' + (catActive ? ' open' : '') + '>';
        html += '<summary title="' + TC.escapeHtml(cat.name) + '"><span class="tree-label">' + TC.escapeHtml(cat.name) + '</span></summary>';
        html += '<ul class="tree-list">';
        html += '<li><a class="tree-link' + (catActive && !ctx.caseId ? ' active' : '') +
          '" data-prefetch="' + TC.escapeHtml(eng.code + '/' + cat.code) + '"' +
          ' href="#/c/' + encodeURIComponent(eng.code) + '/' + encodeURIComponent(cat.code) + '">Overview</a></li>';
        var cases = cachedCases(eng.code, cat.code);
        if (cases) {
          cases.forEach(function (tc) {
            var id = displayId(eng, cat, tc);
            html += '<li><a class="tree-link tree-case' + (ctx.caseId === id ? ' active' : '') +
              '" href="#/t/' + encodeURIComponent(id) + '">' +
              '<span class="tree-id">' + TC.escapeHtml(id) + '</span>' +
              '<span class="tree-case-title">' + TC.escapeHtml(tc.title || 'Untitled') + '</span></a></li>';
          });
        }
        html += '</ul></details></li>';
      });

      html += '</ul></details>';
    });
    html += '</nav>';
    els.sidebar.innerHTML = html;
    bindSidebarPrefetch();
  }

  /* Hovering a category in the sidebar warms its JSON so the case list appears. */
  function bindSidebarPrefetch() {
    els.sidebar.querySelectorAll('[data-prefetch]').forEach(function (a) {
      a.addEventListener('mouseenter', function () {
        var parts = String(a.getAttribute('data-prefetch') || '').split('/');
        if (parts.length !== 2 || cachedCases(parts[0], parts[1])) return;
        loadCategory(parts[0], parts[1]).then(function () {
          if (lastCtx) renderSidebar(lastCtx);
        }).catch(function () { /* ignore prefetch errors */ });
      });
    });
  }

  /* ---------- Home ---------- */

  function renderHome() {
    setTitle('Home');
    var engCount = lib.engagements.length;
    var catCount = countCategories();
    var caseCount = countCases();

    /* Index page content is customizable from the admin (Site settings → Home page). */
    var home = (lib.meta && lib.meta.home) || {};
    var eyebrow = String(home.eyebrow || '').trim() || 'Penetration Testing Reference Library';
    var headline = String(home.headline || '').trim() || 'Find the right test case, fast.';
    var subtitle = String(home.subtitle || '').trim() || 'A curated library of reference test cases, organized by engagement type and category. Search by ID, title, or keyword.';
    var showStats = home.showStats !== false;
    var introHtml = home.intro && String(home.intro).trim()
      ? '<section class="home-section home-intro"><div class="markdown-body">' + TC.renderMarkdown(home.intro) + '</div></section>'
      : '';

    var cards = '';
    lib.engagements.forEach(function (eng) {
      var cases = engCaseCount(eng);
      var desc = TC.mdExcerpt(eng.about, 150) || 'No description provided yet.';
      cards += '<a class="eng-card" href="#/e/' + encodeURIComponent(eng.code) + '">' +
        '<div class="eng-card-top"><span class="id-badge">' + TC.escapeHtml(eng.code) + '</span>' +
        '<span class="eng-card-counts">' + eng.categories.length + ' categor' + (eng.categories.length === 1 ? 'y' : 'ies') +
        ' · ' + cases + ' test case' + (cases === 1 ? '' : 's') + '</span></div>' +
        '<h3>' + TC.escapeHtml(eng.name) + '</h3>' +
        '<p class="eng-card-desc">' + TC.escapeHtml(desc) + '</p>' +
        '<span class="eng-card-cta">Browse test cases →</span></a>';
    });
    if (!cards) {
      cards = '<p class="muted">Nothing published yet. Add engagement types from the local management app.</p>';
    }

    els.main.innerHTML =
      '<section class="hero"><div class="hero-inner">' +
      '<p class="eyebrow">' + TC.escapeHtml(eyebrow) + '</p>' +
      '<h1>' + TC.escapeHtml(headline) + '</h1>' +
      '<p class="hero-sub">' + TC.escapeHtml(subtitle) + '</p>' +
      '<form class="hero-search" id="heroSearch" role="search">' +
      '<input id="heroSearchInput" type="search" placeholder="Search by test case ID, title, or keyword…" autocomplete="off" spellcheck="false" aria-label="Search test cases">' +
      '<button type="submit">Search</button></form>' +
      (showStats ? '<div class="stats">' +
        '<div class="stat"><strong>' + engCount + '</strong><span>engagement type' + (engCount === 1 ? '' : 's') + '</span></div>' +
        '<div class="stat"><strong>' + catCount + '</strong><span>categor' + (catCount === 1 ? 'y' : 'ies') + '</span></div>' +
        '<div class="stat"><strong>' + caseCount + '</strong><span>test case' + (caseCount === 1 ? '' : 's') + '</span></div>' +
        '</div>' : '') +
      '</div></section>' +
      introHtml +
      '<section class="home-section"><h2>Engagement types</h2><div class="eng-grid">' + cards + '</div></section>';

    var form = $('heroSearch');
    var input = $('heroSearchInput');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var q = input.value.trim();
        if (q) location.hash = '#/search?q=' + encodeURIComponent(q);
      });
    }
  }

  /* ---------- Document layout with right-hand TOC ---------- */

  function slugifyHeading(text, used) {
    var base = String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim()
      .replace(/\s+/g, '-').replace(/-+/g, '-');
    if (!base) base = 'section';
    var id = base;
    if (Object.prototype.hasOwnProperty.call(used, id)) {
      used[id] += 1;
      id = base + '-' + used[id];
    } else {
      used[id] = 0;
    }
    return id;
  }

  function buildTocHtml(scope) {
    var used = {};
    var items = [];
    var bodyMin = new Map();

    /* Relative depth: section headings (h2 outside markdown) = depth 1.
       Headings inside a markdown body nest below their section regardless of
       whether the author used h2 or h3 for the first sub-heading. */
    scope.querySelectorAll('.doc-page .markdown-body').forEach(function (body) {
      var min = 9;
      body.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(function (h) {
        min = Math.min(min, Number(h.tagName.slice(1)));
      });
      bodyMin.set(body, min);
    });

    scope.querySelectorAll('.doc-page h2, .doc-page h3, .doc-page h4, .doc-page .markdown-body h1').forEach(function (h) {
      var text = (h.textContent || '').trim();
      if (!text) return;
      var depth = 1;
      var body = h.closest ? h.closest('.markdown-body') : null;
      if (body) {
        var raw = Number(h.tagName.slice(1));
        var min = bodyMin.get(body) || raw;
        depth = Math.min(4, 2 + (raw - min));
      }
      if (!h.id) h.id = slugifyHeading(text, used);
      items.push({ depth: depth, id: h.id, text: text });
    });
    if (items.length < 3) return '';
    var html = '<nav class="toc" aria-label="On this page">' +
      '<div class="toc-title">On this page</div><ul class="toc-list">';
    items.forEach(function (it) {
      html += '<li class="toc-item toc-d' + it.depth + '">' +
        '<a class="toc-link" href="#" data-target="' + TC.escapeHtml(it.id) + '">' + TC.escapeHtml(it.text) + '</a></li>';
    });
    html += '</ul></nav>';
    return html;
  }

  function renderDocPage(crumbsHtml, articleHtml, afterHtml) {
    els.main.innerHTML =
      crumbsHtml +
      '<div class="doc-layout">' +
      '<div class="doc-main">' + articleHtml + (afterHtml || '') + '</div>' +
      '<aside class="toc-slot" id="tocSlot" aria-label="On this page"></aside>' +
      '</div>';

    var slot = $('tocSlot');
    var scope = els.main.querySelector('.doc-main');
    slot.innerHTML = buildTocHtml(scope);
    slot.querySelectorAll('.toc-link').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var target = document.getElementById(a.getAttribute('data-target'));
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        slot.classList.remove('open');
      });
    });
    /* Touch devices / narrow layout: tapping the edge strip toggles the drawer. */
    slot.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('.toc-link')) return;
      slot.classList.toggle('open');
    });
    updateTocActive();
  }

  function updateTocActive() {
    var links = document.querySelectorAll('.toc-link');
    if (!links.length) return;
    var activeId = null;
    var atBottom = (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 4);
    if (atBottom) {
      for (var i = links.length - 1; i >= 0; i--) {
        var lastEl = document.getElementById(links[i].getAttribute('data-target'));
        if (lastEl && lastEl.getBoundingClientRect().top <= window.innerHeight - 40) {
          activeId = links[i].getAttribute('data-target');
          break;
        }
      }
    }
    if (!activeId) {
      links.forEach(function (a) {
        var el = document.getElementById(a.getAttribute('data-target'));
        if (el && el.getBoundingClientRect().top <= 110) activeId = a.getAttribute('data-target');
      });
    }
    if (!activeId) activeId = links[0].getAttribute('data-target');
    links.forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-target') === activeId);
    });
  }

  /* ---------- Engagement ---------- */

  function renderEngagement(eng) {
    setTitle(eng.name);
    var caseCount = engCaseCount(eng);

    var catCards = '';
    eng.categories.forEach(function (cat) {
      var desc = TC.mdExcerpt(cat.description, 130) || 'No description provided yet.';
      catCards += '<a class="cat-card" href="#/c/' + encodeURIComponent(eng.code) + '/' + encodeURIComponent(cat.code) + '">' +
        '<div class="cat-card-top"><span class="code-chip">' + TC.escapeHtml(cat.code) + '</span>' +
        '<span class="cat-card-count">' + catCount(cat) + ' test case' + (catCount(cat) === 1 ? '' : 's') + '</span></div>' +
        '<h3>' + TC.escapeHtml(cat.name) + '</h3>' +
        '<p>' + TC.escapeHtml(desc) + '</p></a>';
    });
    if (!catCards) catCards = '<p class="muted">No categories yet.</p>';

    var crumbs = '<nav class="crumbs"><a href="#/">Home</a><span class="crumbs-sep">/</span>' +
      '<span class="crumbs-current">' + TC.escapeHtml(eng.name) + '</span></nav>';
    var article = '<article class="doc-page">' +
      '<header class="doc-head">' +
      '<span class="id-badge">' + TC.escapeHtml(eng.code) + '</span>' +
      '<h1>' + TC.escapeHtml(eng.name) + '</h1>' +
      '<p class="doc-meta">' + eng.categories.length + ' categor' + (eng.categories.length === 1 ? 'y' : 'ies') +
      ' · ' + caseCount + ' test case' + (caseCount === 1 ? '' : 's') + '</p>' +
      '<div class="doc-actions">' +
      '<a class="btn export-btn" href="./exports/' + encodeURIComponent(eng.code) + '.xlsx" download="' + TC.escapeHtml(eng.code) + '-test-cases.xlsx">' +
      '<span class="export-icon" aria-hidden="true">⬇</span> Export Excel checklist (.xlsx)</a>' +
      '</div>' +
      '</header>' +
      '<section class="doc-section" id="about">' +
      '<h2>About This</h2>' +
      '<div class="markdown-body">' + (TC.renderMarkdown(eng.about) || '<p class="muted">No description provided yet.</p>') + '</div>' +
      '</section>' +
      '<section class="doc-section" id="categories">' +
      '<h2>Categories</h2>' +
      '<div class="cat-grid">' + catCards + '</div>' +
      '</section></article>';
    renderDocPage(crumbs, article);
  }

  /* ---------- Category ---------- */

  function renderCategory(eng, cat) {
    setTitle(cat.name);
    var rows = '';
    var first = '';
    var last = '';
    (cat.cases || []).forEach(function (tc, idx) {
      var id = displayId(eng, cat, tc);
      if (idx === 0) first = id;
      last = id;
      rows += '<li><a class="case-row" href="#/t/' + encodeURIComponent(id) + '">' +
        '<span class="id-badge sm">' + TC.escapeHtml(id) + '</span>' +
        '<span class="case-row-title">' + TC.escapeHtml(tc.title || 'Untitled test case') + '</span>' +
        '<span class="case-row-arrow">→</span></a></li>';
    });
    if (!rows) rows = '<p class="muted">No test cases yet.</p>';
    else rows = '<ul class="case-list">' + rows + '</ul>';

    var crumbs = '<nav class="crumbs"><a href="#/">Home</a><span class="crumbs-sep">/</span>' +
      '<a href="#/e/' + encodeURIComponent(eng.code) + '">' + TC.escapeHtml(eng.name) + '</a>' +
      '<span class="crumbs-sep">/</span><span class="crumbs-current">' + TC.escapeHtml(cat.name) + '</span></nav>';
    var article = '<article class="doc-page">' +
      '<header class="doc-head">' +
      '<span class="id-badge">' + TC.escapeHtml(eng.code + '-' + cat.code) + '</span>' +
      '<h1>' + TC.escapeHtml(cat.name) + '</h1>' +
      '<p class="doc-meta">' + (cat.cases || []).length + ' test case' + ((cat.cases || []).length === 1 ? '' : 's') +
      (first ? ' · IDs ' + TC.escapeHtml(first) + (first !== last ? ' – ' + TC.escapeHtml(last) : '') : '') + '</p>' +
      '</header>' +
      '<section class="doc-section" id="description">' +
      '<h2>Description</h2>' +
      '<div class="markdown-body">' + (TC.renderMarkdown(cat.description) || '<p class="muted">No description provided yet.</p>') + '</div>' +
      '</section>' +
      '<section class="doc-section" id="test-cases">' +
      '<h2>Test Cases</h2>' + rows +
      '</section></article>';
    renderDocPage(crumbs, article);
  }

  /* ---------- Case ---------- */

  function renderCase(hit) {
    setTitle(hit.tc.title || hit.id);
    var cases = hit.cat.cases || [];
    var pos = -1;
    for (var i = 0; i < cases.length; i++) { if (cases[i] === hit.tc) { pos = i; break; } }
    var prev = pos > 0 ? cases[pos - 1] : null;
    var next = pos >= 0 && pos < cases.length - 1 ? cases[pos + 1] : null;

    var pager = '';
    if (prev || next) {
      pager = '<nav class="case-pager" aria-label="Test case pagination">';
      if (prev) pager += '<a class="pager-link" href="#/t/' + encodeURIComponent(displayId(hit.eng, hit.cat, prev)) + '">' +
        '<span class="pager-dir">← Previous</span><span class="pager-title">' + TC.escapeHtml(prev.title || 'Untitled') + '</span></a>';
      if (next) pager += '<a class="pager-link next" href="#/t/' + encodeURIComponent(displayId(hit.eng, hit.cat, next)) + '">' +
        '<span class="pager-dir">Next →</span><span class="pager-title">' + TC.escapeHtml(next.title || 'Untitled') + '</span></a>';
      pager += '</nav>';
    }

    var crumbs = '<nav class="crumbs"><a href="#/">Home</a><span class="crumbs-sep">/</span>' +
      '<a href="#/e/' + encodeURIComponent(hit.eng.code) + '">' + TC.escapeHtml(hit.eng.name) + '</a>' +
      '<span class="crumbs-sep">/</span>' +
      '<a href="#/c/' + encodeURIComponent(hit.eng.code) + '/' + encodeURIComponent(hit.cat.code) + '">' + TC.escapeHtml(hit.cat.name) + '</a>' +
      '<span class="crumbs-sep">/</span>' +
      '<span class="crumbs-current">' + TC.escapeHtml(hit.id) + '</span></nav>';
    var article = '<article class="doc-page">' +
      TC.casePageHtml({
        caseId: hit.id,
        title: hit.tc.title,
        testObjectives: hit.tc.testObjectives,
        howToTest: hit.tc.howToTest,
        exampleFindings: hit.tc.exampleFindings,
        references: hit.tc.references
      }) +
      '</article>';
    renderDocPage(crumbs, article, pager);
  }

  /* ---------- Search page ---------- */

  function paintSearchPage(q, results, loading, errorMsg) {
    var terms = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);

    var list = '';
    if (loading) {
      list = '';
    } else {
      results.forEach(function (entry) {
        list += '<li class="search-result">' +
          '<div class="sr-top"><span class="id-badge sm">' + highlightHtml(entry.id, terms) + '</span>' +
          '<a class="sr-title" href="#/t/' + encodeURIComponent(entry.id) + '">' + highlightHtml(entry.title, terms) + '</a></div>' +
          '<div class="sr-path">' + TC.escapeHtml(entry.engName) + ' · ' + TC.escapeHtml(entry.catName) + '</div>' +
          '<p class="sr-snippet">' + makeSnippet(entry, terms) + '</p></li>';
      });
      if (errorMsg) {
        list = '<p class="muted">' + TC.escapeHtml(errorMsg) + '</p>';
      } else if (!list) {
        list = '<p class="muted">' + (q ? 'No test cases match your search.' : 'Type a query to search the library.') + '</p>';
      } else {
        list = '<ul class="search-results">' + list + '</ul>';
      }
    }

    var countText = loading
      ? 'Loading search index…'
      : (errorMsg ? 'Search unavailable'
        : (q ? results.length + ' result' + (results.length === 1 ? '' : 's') + ' for “' + TC.escapeHtml(q) + '”' : 'Enter a query above.'));

    els.main.innerHTML =
      '<nav class="crumbs"><a href="#/">Home</a><span class="crumbs-sep">/</span><span class="crumbs-current">Search</span></nav>' +
      '<header class="search-head">' +
      '<h1>Search the library</h1>' +
      '<form class="search-page-form" id="searchPageForm" role="search">' +
      '<input id="searchPageInput" type="search" placeholder="Search by test case ID, title, or keyword…" autocomplete="off" spellcheck="false" value="' + TC.escapeHtml(q) + '">' +
      '<button type="submit">Search</button></form>' +
      '<p class="search-count">' + countText + '</p>' +
      '</header>' + list;

    var form = $('searchPageForm');
    var input = $('searchPageInput');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var nq = input.value.trim();
        location.hash = nq ? '#/search?q=' + encodeURIComponent(nq) : '#/search';
      });
      if (!loading) input.focus();
    }
  }

  function renderSearch(q, seq) {
    setTitle(q ? 'Search: ' + q : 'Search');
    if (!q) return paintSearchPage('', [], false);
    paintSearchPage(q, [], true);
    ensureSearchIndex().then(function () {
      if (seq !== routeSeq) return;
      paintSearchPage(q, searchCases(q), false);
    }).catch(function (err) {
      if (seq !== routeSeq) return;
      paintSearchPage(q, [], false, 'Failed to load the search index: ' + (err && err.message ? err.message : String(err)));
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
